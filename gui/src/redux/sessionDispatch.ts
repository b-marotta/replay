import type { UnknownAction } from "@reduxjs/toolkit";

/** Routes asynchronous thunk work back to the conversation that started it.
 * The visible session remains a projection, never the identity of a running job.
 */
export const SESSION_TARGET = "replaySessionId";

export type SessionAction = UnknownAction & { meta?: Record<string, unknown> };

export function targetSessionAction(action: SessionAction, sessionId: string): SessionAction {
  return { ...action, meta: { ...action.meta, [SESSION_TARGET]: sessionId } };
}

export function getSessionTarget(action: SessionAction): string | undefined {
  const target = action.meta?.[SESSION_TARGET];
  return typeof target === "string" ? target : undefined;
}

export type SessionThunk<S, E, R> = (
  dispatch: SessionDispatch<S, E>,
  getState: () => S,
  extra: E,
) => R;

export interface SessionDispatch<S, E> {
  <R>(action: SessionThunk<S, E, R>): R;
  <A extends SessionAction>(action: A): A;
}

/** Nested thunks inherit the same target, including after an await. */
export function bindSessionDispatch<S, E>(
  sessionId: string,
  dispatch: (action: SessionAction) => SessionAction,
  getState: (sessionId: string) => S,
  extra: E,
): SessionDispatch<S, E> {
  const scopedGetState = () => getState(sessionId);
  const scopedDispatch = ((action: SessionAction | SessionThunk<S, E, unknown>) => {
    if (typeof action === "function") {
      return action(scopedDispatch, scopedGetState, extra);
    }
    dispatch(targetSessionAction(action, sessionId));
    return action;
  }) as SessionDispatch<S, E>;
  return scopedDispatch;
}
