import {
  createAsyncThunk,
  type AsyncThunkPayloadCreator,
  type ThunkAction,
  type UnknownAction,
} from "@reduxjs/toolkit";
import type {
  AppThunkDispatch,
  RootState,
  ThunkApiType,
  ThunkExtrasType,
} from "./store";

export function targetSessionAction(action: UnknownAction, sessionId: string) {
  return { ...action, replaySessionId: sessionId };
}

export function getSessionTarget(action: UnknownAction) {
  return typeof action.replaySessionId === "string"
    ? action.replaySessionId
    : undefined;
}

// A nested thunk must read and write the same conversation after every await.
// Profile, permissions and the history index remain shared between tabs.
const scopedDispatches = new WeakSet<AppThunkDispatch>();

function bindSessionDispatch(
  sessionId: string,
  dispatch: AppThunkDispatch,
  getState: () => RootState,
  extra: ThunkExtrasType,
) {
  const scopedGetState = (): RootState => {
    const state = getState();
    if (state.session.id === sessionId) return state;
    const session = state.tabs.background[sessionId];
    if (!session) throw new Error("Conversation closed");
    return { ...state, session };
  };
  const scopedDispatch: AppThunkDispatch = (
    action:
      | UnknownAction
      | ThunkAction<any, RootState, ThunkExtrasType, UnknownAction>,
  ) => {
    if (typeof action === "function") {
      return action(scopedDispatch, scopedGetState, extra);
    }
    return dispatch(
      getState().session.id === sessionId
        ? action
        : targetSessionAction(action, sessionId),
    );
  };
  scopedDispatches.add(scopedDispatch);
  return { dispatch: scopedDispatch, getState: scopedGetState };
}

export function createSessionThunk<Returned, Arg>(
  type: string,
  run: AsyncThunkPayloadCreator<Returned, Arg, ThunkApiType>,
) {
  return createAsyncThunk<Returned, Arg, ThunkApiType>(type, (arg, api) =>
    scopedDispatches.has(api.dispatch)
      ? run(arg, api)
      : run(arg, {
          ...api,
          ...bindSessionDispatch(
            api.getState().session.id,
            api.dispatch,
            api.getState,
            api.extra,
          ),
        }),
  );
}

export function inSession<R>(
  sessionId: string,
  thunk: ThunkAction<R, RootState, ThunkExtrasType, UnknownAction>,
): ThunkAction<R | undefined, RootState, ThunkExtrasType, UnknownAction> {
  return (dispatch, getState, extra) => {
    const state = getState();
    if (state.session.id !== sessionId && !state.tabs.background[sessionId])
      return;
    const scoped = bindSessionDispatch(sessionId, dispatch, getState, extra);
    return thunk(scoped.dispatch, scoped.getState, extra);
  };
}
