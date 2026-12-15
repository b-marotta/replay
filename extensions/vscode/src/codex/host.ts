import * as vscode from "vscode";
import type { Message } from "core/protocol/messenger";
import type { CodexRequest } from "core/protocol/ideWebview";
import { runCodex } from "./appServer";

export class CodexHost implements vscode.Disposable {
  private readonly active = new Map<string, AbortController>();

  constructor(private readonly version: string) {}

  async *stream({ messageId, data }: Message<CodexRequest>) {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (
      !folder ||
      folder.uri.scheme !== "file" ||
      !vscode.workspace.isTrusted
    ) {
      throw new Error("Open a trusted local folder to use Codex in Replay.");
    }
    const settings = vscode.workspace.getConfiguration("replay");
    const controller = new AbortController();
    this.active.set(messageId, controller);
    try {
      yield* runCodex(
        data,
        {
          version: this.version,
          cwd: folder.uri.fsPath,
          executable: settings.get<string>("codexPath")?.trim() || "codex",
          model: settings.get<string>("codexModel")?.trim() || undefined,
          approve: async (command, cwd, reason) => {
            const decision = await vscode.window.showWarningMessage(
              "Allow Codex to run this command outside the sandbox once?",
              {
                modal: true,
                detail: [data.sessionTitle, cwd, reason, command]
                  .filter(Boolean)
                  .join("\n\n"),
              },
              "Allow once",
            );
            return decision === "Allow once";
          },
        },
        controller.signal,
      );
    } finally {
      this.active.delete(messageId);
    }
  }

  abort(messageId: string) {
    const controller = this.active.get(messageId);
    controller?.abort();
    return !!controller;
  }

  dispose() {
    for (const controller of this.active.values()) controller.abort();
    this.active.clear();
  }
}
