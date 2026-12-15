import type { ChatMessage, ModelDescription, Session } from "core";
import { serializeTool } from "core/tools";
import { grepSearchTool } from "core/tools/definitions";
import { describe, expect, it, vi } from "vitest";
import { MockIdeMessenger } from "../context/MockIdeMessenger";
import { selectSelectedChatModel, updateConfig } from "./slices/configSlice";
import { newSession, setMode, setChatModelTitle } from "./slices/sessionSlice";
import { activateSession } from "./slices/tabsSlice";
import { setToolPolicy } from "./slices/uiSlice";
import { setupStore } from "./store";
import { loadSession } from "./thunks/session";
import { cancelStream } from "./thunks/cancelStream";
import { streamResponseThunk } from "./thunks/streamResponse";

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

const local: ModelDescription = {
  title: "Local",
  provider: "ollama",
  model: "qwen",
  underlyingProviderName: "ollama",
};
const cloud: ModelDescription = {
  title: "Cloud",
  provider: "anthropic",
  model: "claude-3-5-sonnet-20241022",
  underlyingProviderName: "anthropic",
};
const grep = serializeTool(grepSearchTool);

function setup() {
  const ideMessenger = new MockIdeMessenger();
  const store = setupStore({ ideMessenger });
  const config = store.getState().config.config;
  store.dispatch(
    updateConfig({
      ...config,
      tools: [grep],
      modelsByRole: { ...config.modelsByRole, chat: [local, cloud] },
      selectedModelByRole: { ...config.selectedModelByRole, chat: local },
    }),
  );
  const saved = new Map<string, Session>();
  ideMessenger.responseHandlers["history/save"] = async (session) => {
    saved.set(session.sessionId, session);
  };
  ideMessenger.responseHandlers["chatDescriber/describe"] = async ({ title }) =>
    title + " title";
  const send = (text: string) =>
    store
      .dispatch(
        streamResponseThunk({
          editorState: {
            type: "doc",
            content: [{ type: "paragraph", content: [{ type: "text", text }] }],
          },
          modifiers: { noContext: true, useCodebase: false },
        }),
      )
      .unwrap();
  return { store, ideMessenger, saved, send };
}

describe("parallel sessions with the production store", () => {
  it("isolates overlapping streams, model choices, titles and persisted histories", async () => {
    const { store, ideMessenger, saved, send } = setup();
    const a = gate(),
      b = gate();
    const requests: string[] = [];
    ideMessenger.llmStreamChat = async function* ({ title }) {
      requests.push(title);
      yield [{ role: "assistant", content: title }];
      await (title === local.title ? a : b).wait;
      yield [{ role: "assistant", content: " complete" }];
      return undefined;
    };
    store.dispatch(setMode("chat"));
    const first = store.getState().session.id;
    const runA = send("alpha");
    store.dispatch(newSession());
    store.dispatch(setChatModelTitle(cloud.title));
    store.dispatch(setMode("plan"));
    const second = store.getState().session.id;
    const runB = send("beta");
    await send("duplicate");
    await vi.waitFor(() => expect(requests).toHaveLength(2));
    expect(store.getState().tabs.background[first].isStreaming).toBe(true);
    a.release();
    await runA;
    expect(store.getState().session.id).toBe(second);
    expect(store.getState().session.isStreaming).toBe(true);
    expect(saved.get(first)).toMatchObject({
      title: "Local title",
      mode: "chat",
      chatModelTitle: "Local",
    });
    expect(saved.get(first)?.history.at(-1)?.message.content).toBe(
      "Local complete",
    );
    store.dispatch(activateSession(first));
    expect(selectSelectedChatModel(store.getState())).toEqual(local);
    b.release();
    await runB;
    expect(saved.get(second)).toMatchObject({
      title: "Cloud title",
      mode: "plan",
      chatModelTitle: "Cloud",
    });
    expect(saved.get(second)?.history.at(-1)?.message.content).toBe(
      "Cloud complete",
    );
    expect(store.getState().session.history).toHaveLength(2);
    expect(store.getState().tabs.tabs.map((t) => t.title)).toEqual([
      "Local title",
      "Cloud title",
    ]);
  });

  it("ignores late chunks after stop and leaves the other tab running", async () => {
    const { store, ideMessenger, send } = setup();
    const late = gate();
    const signals: AbortSignal[] = [];
    ideMessenger.llmStreamChat = async function* (_, signal) {
      signals.push(signal);
      yield [{ role: "assistant", content: "partial" }];
      await late.wait;
      yield [{ role: "assistant", content: " late" }];
      return undefined;
    };
    const first = store.getState().session.id;
    const runA = send("one");
    await vi.waitFor(() => expect(signals).toHaveLength(1));
    store.dispatch(newSession());
    const second = store.getState().session.id;
    const runB = send("two");
    await vi.waitFor(() => expect(signals).toHaveLength(2));
    store.dispatch(activateSession(first));
    await store.dispatch(cancelStream());
    expect(signals.map((s) => s.aborted)).toEqual([true, false]);
    late.release();
    await Promise.all([runA, runB]);
    expect(store.getState().session.history.at(-1)?.message.content).toBe(
      "partial",
    );
    expect(
      store.getState().tabs.background[second].history.at(-1)?.message.content,
    ).toBe("partial late");
  });

  it("continues an approved agent tool on the originating model after switching tabs", async () => {
    const { store, ideMessenger, send } = setup();
    store.dispatch(setChatModelTitle(cloud.title));
    store.dispatch(
      setToolPolicy({
        toolName: grep.function.name,
        policy: "allowedWithoutPermission",
      }),
    );
    const first = store.getState().session.id;
    const tool = gate();
    const titles: string[] = [];
    const toolMessage: ChatMessage = {
      role: "assistant",
      content: "Searching",
      toolCalls: [
        {
          id: "search",
          type: "function",
          function: { name: grep.function.name, arguments: '{"query":"foo"}' },
        },
      ],
    };
    ideMessenger.llmStreamChat = async function* ({ title }) {
      titles.push(title);
      yield titles.length === 1
        ? [toolMessage]
        : [{ role: "assistant", content: "Finished" }];
      return undefined;
    };
    const call = vi.fn(async () => {
      await tool.wait;
      return { contextItems: [] };
    });
    ideMessenger.responseHandlers["tools/call"] = call;
    const run = send("search");
    await vi.waitFor(() =>
      expect(call).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId: first, title: cloud.title }),
      ),
    );
    store.dispatch(newSession());
    store.dispatch(setChatModelTitle(local.title));
    tool.release();
    await run;
    expect(titles).toEqual(["Cloud", "Cloud"]);
    expect(store.getState().session.history).toHaveLength(0);
    expect(
      store.getState().tabs.background[first].history.at(-1)?.message.content,
    ).toBe("Finished");
  });

  it("does not switch back to an older disk load when it finishes last", async () => {
    const { store, ideMessenger } = setup();
    const slow = gate();
    ideMessenger.responseHandlers["history/load"] = async ({ id }) => {
      if (id === "slow") await slow.wait;
      return {
        sessionId: id,
        history: [],
        title: id,
        workspaceDirectory: "",
        chatModelTitle: cloud.title,
      };
    };
    const load = (sessionId: string) =>
      store
        .dispatch(loadSession({ sessionId, saveCurrentSession: false }))
        .unwrap();
    const old = load("slow");
    await load("recent");
    slow.release();
    await old;
    expect(store.getState().session.id).toBe("recent");
    expect(selectSelectedChatModel(store.getState())).toEqual(cloud);
  });

  it("keeps a background error out of the visible chat", async () => {
    const { store, ideMessenger, send } = setup();
    const first = store.getState().session.id;
    const failure = gate();
    ideMessenger.llmStreamChat = async function* () {
      await failure.wait;
      throw new Error("Local server offline");
    };
    const run = send("first");
    store.dispatch(newSession());
    failure.release();
    await run;
    expect(store.getState().ui.showDialog).toBe(false);
    expect(store.getState().tabs.background[first].isStreaming).toBe(false);
    store.dispatch(activateSession(first));
    expect(store.getState().ui.showDialog).toBe(true);
    expect(store.getState().ui.dialogMessage).toBeDefined();
  });

  it("keeps the latest saved turn when an earlier title is delayed", async () => {
    const { store, ideMessenger, saved, send } = setup();
    const slow = gate();
    const titleRequested = gate();
    let first = true;
    ideMessenger.responseHandlers["chatDescriber/describe"] = async () => {
      if (first) {
        first = false;
        titleRequested.release();
        await slow.wait;
        return "Older";
      }
      return "Latest";
    };
    const old = send("one");
    await titleRequested.wait;
    await send("two");
    slow.release();
    await old;
    const session = saved.get(store.getState().session.id);
    expect(session?.title).toBe("Latest");
    expect(session?.history).toHaveLength(4);
  });
});
