import { createAsyncThunk, unwrapResult } from "@reduxjs/toolkit";
import { BaseSessionMetadata, ChatMessage, Session } from "core";
import { NEW_SESSION_TITLE } from "core/util/constants";
import { renderChatMessage } from "core/util/messageContent";
import { IIdeMessenger } from "../../context/IdeMessenger";
import { CODEX_MODEL, selectSelectedChatModel } from "../slices/configSlice";
import { activateSession, startSessionLoad } from "../slices/tabsSlice";
import {
  deleteSessionMetadata,
  newSession,
  setAllSessionMetadata,
  setIsSessionMetadataLoading,
  updateSessionMetadata,
} from "../slices/sessionSlice";
import { ThunkApiType } from "../store";

const MAX_TITLE_LENGTH = 100;

// Async session functions live in thunks (because of IDE messaging mostly)
// see sessionSlice for sync redux session functions

export async function getSession(
  ideMessenger: IIdeMessenger,
  id: string,
): Promise<Session> {
  const result = await ideMessenger.request("history/load", { id });
  if (result.status === "error") {
    throw new Error(result.error);
  }
  return result.content;
}

export const refreshSessionMetadata = createAsyncThunk<
  BaseSessionMetadata[],
  {
    offset?: number;
    limit?: number;
  },
  ThunkApiType
>("session/refreshMetadata", async ({ offset, limit }, { dispatch, extra }) => {
  const result = await extra.ideMessenger.request("history/list", {
    limit,
    offset,
  });
  if (result.status === "error") {
    throw new Error(result.error);
  }
  dispatch(setIsSessionMetadataLoading(false));
  dispatch(setAllSessionMetadata(result.content));
  return result.content;
});

export const deleteSession = createAsyncThunk<void, string, ThunkApiType>(
  "session/delete",
  async (id, { getState, dispatch, extra }) => {
    const state = getState();
    const target =
      id === state.session.id ? state.session : state.tabs.background[id];
    target?.streamAborter.abort();
    if (id === state.session.id) {
      await dispatch(loadLastSession());
    }
    dispatch(deleteSessionMetadata(id));
    const result = await extra.ideMessenger.request("history/delete", { id });
    if (result.status === "error") {
      throw new Error(result.error);
    }
    void dispatch(refreshSessionMetadata({}));
  },
);

export const updateSession = createAsyncThunk<void, Session, ThunkApiType>(
  "session/update",
  async (session, { extra, dispatch }) => {
    dispatch(
      updateSessionMetadata({
        sessionId: session.sessionId,
        title: session.title,
      }),
    ); // optimistic session metadata update
    const result = await extra.ideMessenger.request("history/save", session);
    if (result.status === "error") {
      throw new Error(result.error);
    }
    unwrapResult(await dispatch(refreshSessionMetadata({})));
  },
);

export const loadSession = createAsyncThunk<
  void,
  {
    sessionId: string;
    saveCurrentSession: boolean;
  },
  ThunkApiType
>(
  "session/load",
  async (
    { sessionId, saveCurrentSession: save },
    { extra, dispatch, getState, requestId },
  ) => {
    const state = getState();
    if (state.tabs.background[sessionId]) {
      dispatch(activateSession(sessionId));
      return;
    }
    if (save && !state.session.isStreaming) {
      // save the session in the background
      void dispatch(
        saveCurrentSession({
          openNewSession: false,
          generateTitle: true,
        }),
      );
    }
    dispatch(startSessionLoad(requestId));
    const session = await getSession(extra.ideMessenger, sessionId);
    if (getState().tabs.pendingLoad === requestId)
      dispatch(newSession(session));
  },
);

export const loadLastSession = createAsyncThunk<void, void, ThunkApiType>(
  "session/loadLast",
  async (_, { extra, dispatch, getState }) => {
    const lastSessionId = getState().session.lastSessionId;
    if (!lastSessionId) {
      dispatch(newSession());
      return;
    }

    const load = () =>
      dispatch(
        loadSession({ sessionId: lastSessionId, saveCurrentSession: false }),
      ).unwrap();
    const activeId = getState().session.id;
    try {
      await load();
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      if (getState().session.id === activeId) await load();
    }
  },
);

function getChatTitleFromMessage(message: ChatMessage) {
  const text =
    renderChatMessage(message)
      .split("\n")
      .filter((l) => l.trim() !== "")
      .slice(-1)[0] || "";

  // Truncate
  if (text.length > MAX_TITLE_LENGTH) {
    return text.slice(0, MAX_TITLE_LENGTH - 3) + "...";
  }
  return text;
}

// A slow title request must not overwrite a newer turn from the same chat.
const latestSave = new WeakMap<AbortController, string>();

export const saveCurrentSession = createAsyncThunk<
  void,
  { openNewSession: boolean; generateTitle: boolean },
  ThunkApiType
>(
  "session/saveCurrent",
  async (
    { openNewSession, generateTitle },
    { dispatch, extra, getState, requestId },
  ) => {
    const snapshot = getState();
    const session = snapshot.session;
    const selectedChatModel = selectSelectedChatModel(snapshot);
    if (session.history.length === 0) {
      return;
    }

    if (openNewSession) {
      dispatch(newSession());
    }

    if (session.isStreaming) return;
    latestSave.set(session.streamAborter, requestId);

    // New session has already been dispatched
    // Now save previous session and update chat title if relevant
    let title = session.title;
    if (title === NEW_SESSION_TITLE) {
      if (!snapshot.config.config?.disableSessionTitles && selectedChatModel) {
        let assistantResponse = session.history
          ?.filter((h) => h.message.role === "assistant")[0]
          ?.message?.content?.toString();

        if (
          assistantResponse &&
          generateTitle &&
          selectedChatModel !== CODEX_MODEL
        ) {
          try {
            const result = await extra.ideMessenger.request(
              "chatDescriber/describe",
              {
                text: assistantResponse,
                title: selectedChatModel.title,
              },
            );
            if (result.status === "success" && result.content) {
              title = result.content;
            }
          } catch (e) {
            console.error("Error generating chat title", e);
          }
        }
      }
      // Fallbacks if above doesn't work out or session titles disabled
      if (title === NEW_SESSION_TITLE) {
        title = getChatTitleFromMessage(session.history[0].message);
      }
    }
    // More fallbacks in case of no title
    if (!title.length) {
      const metadata = session.allSessionMetadata.find(
        (m) => m.sessionId === session.id,
      );
      if (metadata?.title) {
        title = metadata.title;
      }
    }
    if (!title.length) {
      title = NEW_SESSION_TITLE;
    }

    if (
      session.streamAborter.signal.aborted ||
      latestSave.get(session.streamAborter) !== requestId
    )
      return;
    const updatedSession: Session = {
      sessionId: session.id,
      title,
      workspaceDirectory: window.workspacePaths?.[0] || "",
      history: session.history,
      mode: session.mode,
      chatModelTitle: selectedChatModel?.title ?? null,
      codexThreadId: session.codexThreadId,
    };

    const result = await dispatch(updateSession(updatedSession));
    unwrapResult(result);
  },
);
