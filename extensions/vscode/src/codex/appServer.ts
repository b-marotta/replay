import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import type { CodexEvent, CodexRequest } from "core/protocol/ideWebview";

export interface CodexOptions {
  executable: string;
  cwd: string;
  model?: string;
  version: string;
  approve: (command: string, cwd: string, reason?: string) => Promise<boolean>;
}

const INIT = 1,
  THREAD = 2,
  TURN = 3,
  INTERRUPT = 4;

// Each turn owns its transport. Codex persists the thread, so another tab can
// run concurrently and a finished turn leaves no idle CLI or live permissions.
export async function* runCodex(
  request: CodexRequest,
  options: CodexOptions,
  signal: AbortSignal,
): AsyncGenerator<CodexEvent, void> {
  if (signal.aborted) return;
  const agent = request.mode === "agent";
  const askForApproval = agent && !request.autoApprove;
  const child = spawn(
    options.executable,
    ["app-server", "--listen", "stdio://"],
    {
      cwd: options.cwd,
      windowsHide: true,
    },
  );
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  // Diagnostics can include sensitive information. Never pipe them to the chat.
  child.stderr.resume();
  let failure: Error | undefined;
  let threadId: string | undefined;
  let turnId: string | undefined;
  let closed = false;
  function send(message: object) {
    if (!closed && child.stdin.writable)
      child.stdin.write(JSON.stringify(message) + "\n");
  }
  function stop() {
    if (closed) return;
    closed = true;
    lines.close();
    child.stdin.end();
    if (child.pid && child.exitCode === null && !child.signalCode) {
      const kill = setTimeout(() => child.kill("SIGKILL"), 2000);
      kill.unref();
      child.once("exit", () => clearTimeout(kill));
    }
  }
  function interrupt() {
    if (threadId && turnId) {
      send({
        id: INTERRUPT,
        method: "turn/interrupt",
        params: { threadId, turnId },
      });
    }
    stop();
  }
  signal.addEventListener("abort", interrupt, { once: true });
  child.on("error", (e) => {
    failure = new Error(
      `Cannot launch Codex (${e.message}). Install Codex CLI or set replay.codexPath to its executable.`,
    );
    stop();
  });
  child.stdin.on("error", (e) => {
    if (!closed) {
      failure = e;
      stop();
    }
  });
  const startup = setTimeout(() => {
    failure = new Error(
      "Codex App Server did not start a turn within 60 seconds. Check your CLI version, configuration and login.",
    );
    stop();
  }, 60000);

  const streamed = new Set<string>();
  let lastMessage: string | undefined;
  let turnError: string | undefined;
  try {
    send({
      id: INIT,
      method: "initialize",
      params: {
        clientInfo: {
          name: "replay_vscode",
          title: "Replay",
          version: options.version,
        },
      },
    });
    for await (const line of lines) {
      if (closed) break;
      if (!line.trim()) continue;
      const { id, method, params, result, error } = JSON.parse(line);
      // Server request IDs and client request IDs have independent namespaces.
      if (method && id != null) {
        const decline = () => send({ id, result: { decision: "decline" } });
        if (
          method === "item/commandExecution/requestApproval" ||
          method === "item/fileChange/requestApproval"
        ) {
          if (
            !askForApproval ||
            params.threadId !== threadId ||
            params.turnId !== turnId ||
            method !== "item/commandExecution/requestApproval" ||
            !params.command ||
            params.networkApprovalContext
          ) {
            decline();
          } else {
            void options
              .approve(params.command, params.cwd ?? options.cwd, params.reason)
              .then(
                (allowed) =>
                  send({
                    id,
                    result: { decision: allowed ? "accept" : "decline" },
                  }),
                decline,
              );
          }
        } else if (method === "item/permissions/requestApproval") {
          send({ id, result: { permissions: {}, scope: "turn" } });
        } else {
          send({
            id,
            error: { code: -32601, message: "Request not supported by Replay" },
          });
        }
        continue;
      }
      if (error) throw new Error(`Codex: ${error.message}`);
      if (id === INIT) {
        send({ method: "initialized" });
        send({
          id: THREAD,
          method: request.threadId ? "thread/resume" : "thread/start",
          params: {
            threadId: request.threadId,
            cwd: options.cwd,
            model: options.model,
            sandbox: agent ? "workspace-write" : "read-only",
            approvalPolicy: askForApproval ? "on-request" : "never",
            approvalsReviewer: "user",
            developerInstructions: agent
              ? undefined
              : request.mode === "plan"
                ? "Inspect the project and propose a plan. Do not make changes or invoke mutating tools."
                : "Answer the user’s question. Do not make changes or invoke mutating tools.",
          },
        });
      } else if (id === THREAD) {
        threadId = result.thread.id;
        if (
          !threadId ||
          (request.threadId && request.threadId !== threadId) ||
          result.sandbox?.type !== (agent ? "workspaceWrite" : "readOnly") ||
          (agent && result.approvalsReviewer !== "user")
        ) {
          throw new Error(
            "Codex returned an unexpected thread or permission policy. Check the CLI configuration.",
          );
        }
        yield { type: "thread", threadId };
        send({
          id: TURN,
          method: "turn/start",
          params: {
            threadId,
            input: [
              { type: "text", text: request.text, text_elements: [] },
              ...request.images.map((url) => ({ type: "image", url })),
            ],
          },
        });
      } else if (id === TURN) {
        turnId = result.turn.id;
        clearTimeout(startup);
      } else if (threadId && params?.threadId === threadId) {
        if (params.turnId && params.turnId !== turnId) continue;
        if (method === "turn/completed" && params.turn.id === turnId) {
          if (params.turn.status !== "completed") {
            throw new Error(
              `Codex: ${params.turn.error?.message ?? turnError ?? params.turn.status}`,
            );
          }
          return;
        }
        if (method === "error" && !params.willRetry)
          turnError = params.error?.message;
        const delta = method === "item/agentMessage/delta";
        const itemId = delta ? params.itemId : params.item?.id;
        if (
          delta ||
          (method === "item/completed" &&
            params.item?.type === "agentMessage" &&
            !streamed.has(itemId))
        ) {
          const text = delta ? params.delta : params.item.text;
          if (!text) continue;
          const prefix = lastMessage && lastMessage !== itemId ? "\n\n" : "";
          lastMessage = itemId;
          streamed.add(itemId);
          yield { type: "text", text: prefix + text };
        }
      }
    }
    if (!signal.aborted)
      throw (
        failure ??
        new Error(
          "Codex App Server exited before completing the turn. Check your CLI configuration and run codex login if required.",
        )
      );
  } finally {
    signal.removeEventListener("abort", interrupt);
    clearTimeout(startup);
    stop();
  }
}
