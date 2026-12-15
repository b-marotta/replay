import {
  combineReducers,
  configureStore,
  ThunkDispatch,
  UnknownAction,
} from "@reduxjs/toolkit";
import { createLogger } from "redux-logger";
import {
  createMigrate,
  MigrationManifest,
  persistReducer,
  persistStore,
} from "redux-persist";
import { createFilter } from "redux-persist-transform-filter";
import autoMergeLevel2 from "redux-persist/lib/stateReconciler/autoMergeLevel2";
import storage from "redux-persist/lib/storage";
import { IdeMessenger, IIdeMessenger } from "../context/IdeMessenger";
import configReducer from "./slices/configSlice";
import editModeStateReducer from "./slices/editState";
import indexingReducer from "./slices/indexingSlice";
import { profilesReducer } from "./slices/profilesSlice";
import sessionReducer, {
  newSession,
  submitEditorAndInitAtIndex,
  updateSessionMetadata,
  deleteSessionMetadata,
  setAllSessionMetadata,
  setIsSessionMetadataLoading,
  addSessionMetadata,
} from "./slices/sessionSlice";
import { getSessionTarget } from "./sessionDispatch";
import tabsReducer, {
  activateSession,
  clearOpenSessions,
  INITIAL_TABS_STATE,
  handleSessionChange,
  removeTab,
} from "./slices/tabsSlice";
import uiReducer, { setDialogMessage, setShowDialog } from "./slices/uiSlice";

const combinedReducer = combineReducers({
  session: sessionReducer,
  ui: uiReducer,
  editModeState: editModeStateReducer,
  config: configReducer,
  indexing: indexingReducer,
  tabs: tabsReducer,
  profiles: profilesReducer,
});

export type RootState = ReturnType<typeof combinedReducer>;

function syncTab(tabs: RootState["tabs"], session: RootState["session"]) {
  return tabsReducer(
    tabs,
    handleSessionChange({
      currentSessionId: session.id,
      currentSessionTitle: session.title,
      newTabId: session.id,
    }),
  );
}

// Only the visible conversation is projected into state.session. Background
// sessions stay in memory, outside the persisted tab descriptors.
function rootReducer(
  state: RootState | undefined,
  action: UnknownAction,
): RootState {
  if (!state) {
    const initial = combinedReducer(undefined, action);
    return {
      ...initial,
      session: { ...initial.session, streamAborter: new AbortController() },
    };
  }
  const { session, tabs } = state;
  const target = getSessionTarget(action);
  const background = tabs.background;
  if (clearOpenSessions.match(action)) {
    const next = sessionReducer(session, newSession());
    return {
      ...state,
      session: { ...next, lastSessionId: undefined, allSessionMetadata: [] },
      tabs: syncTab(INITIAL_TABS_STATE, next),
    };
  }
  if (newSession.match(action) || activateSession.match(action)) {
    const id = activateSession.match(action)
      ? action.payload
      : action.payload?.sessionId;
    if (
      id === session.id &&
      (activateSession.match(action) || session.isStreaming)
    )
      return state;
    const cached = id && background[id];
    if (activateSession.match(action) && !cached) return state;
    const next = cached
      ? {
          ...cached,
          lastSessionId: session.id,
          allSessionMetadata: session.allSessionMetadata,
          isSessionMetadataLoading: session.isSessionMetadataLoading,
        }
      : sessionReducer(session, action);
    const remaining = { ...background };
    if (
      next.id !== session.id &&
      (session.isStreaming ||
        session.queue.length > 0 ||
        state.config.config.ui?.showSessionTabs !== false)
    ) {
      remaining[session.id] = {
        ...session,
        chatModelTitle:
          session.chatModelTitle ??
          state.config.config.selectedModelByRole.chat?.title,
      };
    }
    delete remaining[next.id];
    const previousTabs =
      state.config.config.ui?.showSessionTabs === false
        ? INITIAL_TABS_STATE
        : syncTab(tabs, session);
    const updatedTabs = syncTab(previousTabs, next);
    const ui = next.pendingDialog
      ? { ...state.ui, dialogMessage: next.pendingDialog, showDialog: true }
      : state.ui;
    return {
      ...state,
      ui,
      session: { ...next, pendingDialog: undefined },
      tabs: { ...updatedTabs, background: remaining, pendingLoad: undefined },
    };
  }

  if (removeTab.match(action) || deleteSessionMetadata.match(action)) {
    const tab = tabs.tabs.find((t) =>
      removeTab.match(action)
        ? t.id === action.payload
        : t.sessionId === action.payload,
    );
    if (tab?.sessionId === session.id && removeTab.match(action)) return state;
    if (tab?.sessionId && tab.sessionId !== session.id) {
      const remaining = { ...background };
      delete remaining[tab.sessionId];
      const next = combinedReducer(state, action);
      return {
        ...next,
        tabs: {
          ...tabsReducer(tabs, removeTab(tab.id)),
          background: remaining,
        },
      };
    }
  }

  // The index is shared, but a delayed title belongs to the saved session.
  if (updateSessionMetadata.match(action)) {
    const next = combinedReducer(state, action);
    const { sessionId, title } = action.payload;
    if (!title) return next;
    const cached = background[sessionId];
    return {
      ...next,
      tabs: {
        ...tabs,
        tabs: tabs.tabs.map((tab) =>
          tab.sessionId === sessionId ? { ...tab, title } : tab,
        ),
        background: cached
          ? { ...background, [sessionId]: { ...cached, title } }
          : background,
      },
    };
  }

  if (target && target !== session.id) {
    const cached = background[target];
    if (setShowDialog.match(action)) return state;
    if (setDialogMessage.match(action)) {
      if (!cached) return state;
      return {
        ...state,
        tabs: {
          ...tabs,
          background: {
            ...background,
            [target]: { ...cached, pendingDialog: action.payload },
          },
        },
      };
    }
    if (
      action.type.startsWith("session/") &&
      !setAllSessionMetadata.match(action) &&
      !setIsSessionMetadataLoading.match(action) &&
      !addSessionMetadata.match(action) &&
      !deleteSessionMetadata.match(action)
    ) {
      if (!cached) return state;
      const updated = sessionReducer(cached, action);
      if (updated === cached) return state;
      return {
        ...state,
        tabs: { ...tabs, background: { ...background, [target]: updated } },
      };
    }
  }

  const next = combinedReducer(state, action);
  if (submitEditorAndInitAtIndex.match(action) && !session.chatModelTitle) {
    return {
      ...next,
      session: {
        ...next.session,
        chatModelTitle: state.config.config.selectedModelByRole.chat?.title,
      },
    };
  }
  if (next.session.title !== session.title)
    return { ...next, tabs: syncTab(next.tabs, next.session) };
  return next;
}

const saveSubsetFilters = [
  createFilter("session", [
    "id",
    "lastSessionId",
    "chatModelTitle",
    "codexThreadId",
    "title",

    // Persist edit mode in case closes in middle
    "mode",

    // higher risk to persist
    // codeBlockApplyStates
    // symbols
  ]),
  createFilter("editModeState", [
    "returnToMode",
    "lastNonEditSessionWasEmpty",
    "codeToEdit",
  ]),
  createFilter("config", []),
  createFilter("ui", [
    "autoApproveByWorkspace",
    "toolSettings",
    "toolGroupSettings",
    "ruleSettings",
    "reasoningSettings",
  ]),
  createFilter("indexing", []),
  createFilter("tabs", ["tabs"]),
  createFilter("profiles", ["preferencesByProfileId", "selectedProfileId"]),
];

const migrations: MigrationManifest = {
  "0": (state) => {
    const oldState = state as any;

    return {
      config: {
        defaultModelTitle: oldState?.state?.defaultModelTitle ?? undefined,
      },
      session: {
        id: oldState?.state?.sessionId ?? "",
      },
      tabs: {
        tabs: [
          {
            id:
              Date.now().toString(36) + Math.random().toString(36).substring(2),
            title: "Chat 1",
            isActive: true,
          },
        ],
      },
      _persist: oldState?._persist,
    };
  },
};

const persistConfig = {
  version: 1,
  key: "root",
  storage,
  transforms: [...saveSubsetFilters],
  stateReconciler: autoMergeLevel2,
  migrate: createMigrate(migrations, { debug: false }),
};

const persistedReducer = persistReducer<ReturnType<typeof rootReducer>>(
  persistConfig,
  rootReducer,
);

export function setupStore(options: { ideMessenger?: IIdeMessenger }) {
  const ideMessenger = options.ideMessenger ?? new IdeMessenger();

  const logger = createLogger({
    // Customize logger options if needed
    collapsed: true, // Collapse console groups by default
    timestamp: false, // Remove timestamps from log
    diff: true, // Show diff between states
  });

  return configureStore({
    // persistedReducer causes type errors with async thunks
    reducer: persistedReducer as unknown as typeof rootReducer,
    // reducer: rootReducer,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        serializableCheck: false,
        thunk: {
          extraArgument: {
            ideMessenger,
          },
        },
      }),
    // This can be uncommented to get detailed Redux logs
    // .concat(logger),
  });
}

export type ThunkExtrasType = { ideMessenger: IIdeMessenger };

export type ThunkApiType = {
  state: RootState;
  extra: ThunkExtrasType;
};

export type AppThunkDispatch = ThunkDispatch<
  RootState,
  ThunkExtrasType,
  UnknownAction
>;

export const store = setupStore({});

export type AppDispatch = typeof store.dispatch;

export const persistor = persistStore(store);
