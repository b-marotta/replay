import { spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { describe, expect, it, vi } from "vitest";
import type { CodexRequest } from "core/protocol/ideWebview";
import { runCodex } from "./appServer";

vi.mock("node:child_process", () => ({ spawn: vi.fn() }));

const threadId = "native-thread";
const turnId = "turn-1";
const command = "example --help";
const approval = {
  id: 1,
  method: "item/commandExecution/requestApproval",
  params: { threadId, turnId, command },
};
const done = {
  method: "turn/completed",
  params: { threadId, turn: { id: turnId, status: "completed" } },
};

function fixture(
  mode: CodexRequest["mode"] = "agent",
  resume = false,
  sandbox?: string,
  autoApprove = false,
) {
  const child = Object.assign(new EventEmitter(), {
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    stdin: new PassThrough(),
  });
  vi.mocked(spawn).mockReturnValueOnce(
    child as unknown as ReturnType<typeof spawn>,
  );
  const sent: { method?: string; params?: unknown; result?: unknown }[] = [];
  const approve = vi.fn(async () => true);
  const controller = new AbortController();
  const reply = (msg: object) => child.stdout.write(JSON.stringify(msg) + "\n");
  child.stdin.on("data", (data) => {
    const msg = JSON.parse(data.toString());
    sent.push(msg);
    if (msg.method === "initialize")
      queueMicrotask(() => reply({ id: msg.id, result: {} }));
    if (["thread/start", "thread/resume"].includes(msg.method))
      reply({
        id: msg.id,
        result: {
          thread: { id: threadId },
          sandbox: {
            type: sandbox ?? (mode === "agent" ? "workspaceWrite" : "readOnly"),
          },
          approvalsReviewer: "user",
        },
      });
    if (msg.method === "turn/start")
      reply({ id: msg.id, result: { turn: { id: turnId } } });
  });
  const stream = runCodex(
    {
      sessionTitle: "test",
      autoApprove,
      mode,
      threadId: resume ? threadId : undefined,
      text: "prompt",
      images: ["data:image/png;base64,abc"],
    },
    { cwd: "/test", executable: "codex", version: "1", approve },
    controller.signal,
  );
  return { stream, sent, reply, approve, controller, child };
}

describe("Codex App Server transport", () => {
  it("initializes, resumes, streams each item once and ignores unrelated messages", async () => {
    const { stream, sent, reply, child } = fixture("chat", true);
    expect((await stream.next()).value).toEqual({ type: "thread", threadId });
    const first = stream.next();
    expect(sent.map((m) => m.method)).toEqual([
      "initialize",
      "initialized",
      "thread/resume",
      "turn/start",
    ]);
    expect(sent[2].params).toMatchObject({
      threadId,
      sandbox: "read-only",
      approvalPolicy: "never",
    });
    expect(sent[3].params).toMatchObject({
      input: [
        { type: "text", text: "prompt" },
        { type: "image", url: "data:image/png;base64,abc" },
      ],
    });
    for (const id of ["unrelated", turnId])
      reply({
        method: "item/agentMessage/delta",
        params: {
          threadId,
          turnId: id,
          itemId: "a",
          delta: id === turnId ? "first" : "wrong",
        },
      });
    for (const id of ["a", "b"])
      reply({
        method: "item/completed",
        params: {
          threadId,
          turnId,
          item: {
            type: "agentMessage",
            id,
            text: id === "a" ? "first" : "second",
          },
        },
      });
    reply(done);
    expect((await first).value).toEqual({ type: "text", text: "first" });
    expect((await stream.next()).value).toEqual({
      type: "text",
      text: "\n\nsecond",
    });
    expect((await stream.next()).done).toBe(true);
    expect(child.stdin.writableEnded).toBe(true);
  });

  it.each(["chat", "plan", "agent"] as const)(
    "limits command approvals in %s",
    async (mode) => {
      const { stream, sent, reply, approve } = fixture(mode);
      await stream.next();
      const finished = stream.next();
      reply(approval);
      reply({
        ...approval,
        id: 2,
        params: { ...approval.params, threadId: "other" },
      });
      reply({ ...approval, id: 3, method: "item/fileChange/requestApproval" });
      await vi.waitFor(() =>
        expect(sent.filter((m) => m.result)).toHaveLength(3),
      );
      expect(approve).toHaveBeenCalledTimes(mode === "agent" ? 1 : 0);
      expect(sent).toContainEqual({
        id: 1,
        result: { decision: mode === "agent" ? "accept" : "decline" },
      });
      expect(sent).toContainEqual({ id: 2, result: { decision: "decline" } });
      expect(sent).toContainEqual({ id: 3, result: { decision: "decline" } });
      reply(done);
      expect((await finished).done).toBe(true);
    },
  );

  it("keeps automatic mode inside the sandbox and never prompts for escalation", async () => {
    const { stream, sent, reply, approve } = fixture(
      "agent",
      false,
      undefined,
      true,
    );
    await stream.next();
    const finished = stream.next();
    expect(sent[2].params).toMatchObject({
      sandbox: "workspace-write",
      approvalPolicy: "never",
    });
    reply(approval);
    reply(done);
    await finished;
    expect(approve).not.toHaveBeenCalled();
    expect(sent).toContainEqual({ id: 1, result: { decision: "decline" } });
  });

  it("refuses an unsafe sandbox before sending a prompt", async () => {
    const { stream, sent } = fixture("chat", false, "dangerFullAccess");
    await expect(stream.next()).rejects.toThrow("permission policy");
    expect(sent.some((m) => m.method === "turn/start")).toBe(false);
  });

  it("interrupts just the active turn and closes stdin", async () => {
    const { stream, sent, reply, controller, child } = fixture();
    await stream.next();
    const running = stream.next();
    reply({
      method: "item/agentMessage/delta",
      params: { threadId, turnId, itemId: "a", delta: "partial" },
    });
    await running;
    const finished = stream.next();
    controller.abort();
    expect((await finished).done).toBe(true);
    expect(sent.at(-1)).toMatchObject({
      method: "turn/interrupt",
      params: { threadId, turnId },
    });
    expect(child.stdin.writableEnded).toBe(true);
  });

  it("propagates a failed turn instead of saving it as completed", async () => {
    const { stream, reply } = fixture();
    await stream.next();
    const running = stream.next();
    reply({
      method: "turn/completed",
      params: {
        threadId,
        turn: {
          id: turnId,
          status: "failed",
          error: { message: "login required" },
        },
      },
    });
    await expect(running).rejects.toThrow("login required");
  });
});
