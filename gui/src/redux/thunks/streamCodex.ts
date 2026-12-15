import {
  normalizeToMessageParts,
  renderChatMessage,
} from "core/util/messageContent";
import { createSessionThunk } from "../sessionDispatch";
import {
  setAppliedRulesAtIndex,
  setCodexThreadId,
  setInactive,
  streamUpdate,
} from "../slices/sessionSlice";
import { selectAutoApprove } from "../slices/uiSlice";
import { constructMessages } from "../util/constructMessages";

export const streamCodex = createSessionThunk<void, void>(
  "chat/streamCodex",
  async (_, { dispatch, extra, getState }) => {
    const { session, config, ui } = getState();
    const { signal } = session.streamAborter;
    // A resumed thread already contains previous turns. Rebuild the visible
    // conversation only on a fresh thread (including edits and model switches).
    const history = session.history.slice(session.codexThreadId ? -2 : 0, -1);
    const { messages, appliedRules } = constructMessages(
      history,
      undefined,
      config.config.rules,
      ui.ruleSettings,
    );
    const current = messages.pop();
    if (current?.role !== "user") throw new Error("Missing Codex prompt");
    dispatch(
      setAppliedRulesAtIndex({
        index: session.history.length - 2,
        appliedRules,
      }),
    );
    const prior = messages
      .filter((message) => message.role !== "thinking")
      .map((message) => `${message.role}: ${renderChatMessage(message)}`);
    const text = [
      ...prior,
      (prior.length ? "user: " : "") + renderChatMessage(current),
    ].join("\n\n");
    const images = normalizeToMessageParts(current).flatMap((part) =>
      part.type === "imageUrl" ? [part.imageUrl.url] : [],
    );
    // An interrupted turn may have advanced the CLI's history. Only bind the
    // conversation to the thread after receiving a successful completion.
    dispatch(setCodexThreadId(undefined));
    let threadId: string | undefined;
    const stream = extra.ideMessenger.streamRequest(
      "codex/stream",
      {
        threadId: session.codexThreadId,
        mode: session.mode,
        text,
        images,
        sessionTitle: session.title,
        autoApprove: selectAutoApprove({ ui }),
      },
      signal,
    );
    for await (const events of stream) {
      if (signal.aborted) return;
      for (const event of events) {
        if (event.type === "thread") threadId = event.threadId;
        else
          dispatch(streamUpdate([{ role: "assistant", content: event.text }]));
      }
    }
    if (signal.aborted) return;
    if (!threadId) throw new Error("Codex did not return a thread ID");
    dispatch(setCodexThreadId(threadId));
    dispatch(setInactive());
  },
);
