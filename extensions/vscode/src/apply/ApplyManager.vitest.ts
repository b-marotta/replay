import { describe, expect, it, vi } from "vitest";
import * as vscode from "vscode";
import { ApplyManager } from "./ApplyManager";

vi.mock("vscode", () => ({
  window: { activeTextEditor: undefined },
  Uri: { parse: (path: string) => ({ toString: () => path }) },
}));
vi.mock("core/llm/streamChat", () => ({ resolveChatModel: vi.fn() }));
vi.mock("core/edit/lazy/applyCodeBlock", () => ({ applyCodeBlock: vi.fn() }));
vi.mock("core/edit/streamDiffLines", () => ({ streamDiffLines: vi.fn() }));
vi.mock("core/llm/countTokens", () => ({}));

const file = "file:///test/sample.ts";
const payload = {
  filepath: file,
  streamId: "a",
  text: "new text",
  isSearchAndReplace: true,
};
function editor(uri: string) {
  return {
    document: { uri: { toString: () => uri }, getText: () => "previous text" },
  };
}

describe("parallel apply", () => {
  it("keeps the original editor across awaits and rejects competing edits to that file", async () => {
    const target = editor(file);
    const other = editor("file:///test/other.ts");
    Object.assign(vscode.window, { activeTextEditor: target });
    const ide = { fileExists: vi.fn(async () => true), openFile: vi.fn() };
    const protocol = {
      request: vi.fn(async () => {
        Object.assign(vscode.window, { activeTextEditor: other });
      }),
    };
    const diff = { getHandlerForFile: vi.fn(), instantApplyDiff: vi.fn() };
    const createManager = () =>
      new ApplyManager(
        ...([ide, protocol, diff, {}] as unknown as ConstructorParameters<
          typeof ApplyManager
        >),
      );
    const first = createManager().applyToFile(payload);
    await expect(
      createManager().applyToFile({ ...payload, streamId: "b" }),
    ).rejects.toThrow("pending changes");
    await first;
    expect(diff.instantApplyDiff).toHaveBeenCalledWith(
      "previous text",
      "new text",
      "a",
      undefined,
      target,
    );
    await expect(createManager().applyToFile(payload)).rejects.toThrow(
      "no longer active",
    );
    expect(diff.instantApplyDiff).toHaveBeenCalledTimes(1);
  });
});
