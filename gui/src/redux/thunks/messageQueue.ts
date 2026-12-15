import { v4 as uuid } from "uuid";
import { createSessionThunk } from "../sessionDispatch";
import { selectCurrentToolCalls } from "../selectors/selectToolCalls";
import { selectSelectedChatModel } from "../slices/configSlice";
import {
  cancelToolCall,
  enqueueMessage,
  QueuedMessage,
  removeQueuedMessage,
} from "../slices/sessionSlice";
import type { RootState } from "../store";
import { cancelStream } from "./cancelStream";
import { streamResponseThunk } from "./streamResponse";

export function hasRunningAction(state: RootState) {
  return (
    state.session.codeBlockApplyStates.states.some(
      (s) => s.status !== "closed",
    ) || selectCurrentToolCalls(state).some((tool) => tool.status === "calling")
  );
}

export function selectQueueBusy(state: RootState) {
  return (
    state.session.isStreaming ||
    hasRunningAction(state) ||
    selectCurrentToolCalls(state).some(
      (tool) => tool.status === "generated" || tool.status === "generating",
    )
  );
}

// Only a completed turn can advance the FIFO. Tool approvals and file reviews
// may suspend a turn even when the model is no longer streaming.
export const drainMessageQueue = createSessionThunk<void, void>(
  "chat/drainQueue",
  (_, { dispatch, getState }) => {
    const state = getState();
    const next = state.session.queue[0];
    if (
      !next ||
      state.session.queueEdit?.id === next.id ||
      state.session.isInEdit ||
      state.session.inlineErrorMessage ||
      selectQueueBusy(state) ||
      !selectSelectedChatModel(state)
    )
      return;
    dispatch(removeQueuedMessage(next.id));
    void dispatch(streamResponseThunk(next));
  },
);

export const queueMessage = createSessionThunk<void, Omit<QueuedMessage, "id">>(
  "chat/queue",
  (message, { dispatch }) => {
    dispatch(enqueueMessage({ ...message, id: uuid() }));
    void dispatch(drainMessageQueue());
  },
);

export const sendQueuedNow = createSessionThunk<void, string>(
  "chat/sendQueuedNow",
  (id, { dispatch, getState }) => {
    const state = getState();
    const item = state.session.queue.find((message) => message.id === id);
    if (
      !item ||
      state.session.queueEdit ||
      state.session.isInEdit ||
      hasRunningAction(state) ||
      !selectSelectedChatModel(state)
    )
      return;
    // Do not let an old tool or model response resume after an interruption.
    for (const call of selectCurrentToolCalls(state)) {
      if (call.status === "generated")
        dispatch(cancelToolCall({ toolCallId: call.toolCallId }));
    }
    if (state.session.isStreaming) void dispatch(cancelStream());
    dispatch(removeQueuedMessage(id));
    void dispatch(streamResponseThunk(item));
  },
);
