import type { ChatHistoryItem, ToolCallState } from "core";
import { BuiltInToolNames as Tools } from "core/tools/builtIn";
import { renderChatMessage } from "core/util/messageContent";

const operations = new Set<string>([
  Tools.ReadFile,
  Tools.ReadFileRange,
  Tools.ReadCurrentlyOpenFile,
  Tools.ReadSkill,
  Tools.GrepSearch,
  Tools.LSTool,
  Tools.FileGlobSearch,
  Tools.CodebaseTool,
  Tools.SearchWeb,
  Tools.FetchUrlContent,
  Tools.ViewDiff,
  Tools.ViewRepoMap,
  Tools.ViewSubdirectory,
  Tools.RunTerminalCommand,
]);

export type Activity = { call: ToolCallState; index: number };

// Logical history is untouched. Keep the original index for truncation and
// file links, even when several model/tool round trips share one disclosure.
export function groupActivity(history: ChatHistoryItem[]) {
  const groups = new Map<number, Activity[]>();
  let current: Activity[] | undefined;
  history.forEach((item, index) => {
    if (item.message.role === "tool") return;
    const calls = item.toolCallStates;
    if (
      item.message.role !== "assistant" ||
      !calls?.length ||
      !calls.every(
        (call) =>
          !call.mcpUiState && operations.has(call.toolCall.function.name),
      )
    ) {
      current = undefined;
      return;
    }
    if (
      !current ||
      renderChatMessage(item.message).trim() ||
      item.reasoning ||
      item.conversationSummary
    ) {
      current = [];
      groups.set(index, current);
    } else {
      groups.set(index, []);
    }
    for (const call of calls) current.push({ call, index });
  });
  return groups;
}
