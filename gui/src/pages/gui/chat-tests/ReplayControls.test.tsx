import { act, screen } from "@testing-library/react";
import type { ChatHistoryItem, ToolCallState } from "core";
import { runTerminalCommandTool } from "core/tools/definitions";
import { BuiltInToolNames as Tools } from "core/tools/builtIn";
import { renderWithProviders } from "../../../util/test/render";
import { getMainEditor } from "../../../util/test/utils";
import { setActive } from "../../../redux/slices/sessionSlice";
import { evaluateToolPolicies } from "../../../redux/thunks/evaluateToolPolicies";
import {
  approvalWorkspace,
  selectAutoApprove,
  setAutoApprove,
} from "../../../redux/slices/uiSlice";
import { groupActivity } from "../ToolCallDiv/activity";
import { ActivityGroup } from "../ToolCallDiv/ActivityGroup";
import { Chat } from "../Chat";

function call(name: string): ToolCallState {
  return {
    toolCallId: name,
    status: "done",
    parsedArgs: { command: "npm test" },
    toolCall: {
      id: name,
      type: "function",
      function: { name, arguments: "{}" },
    },
  };
}

it("groups sequential tool results, keeps messages separate and starts terminal output collapsed", async () => {
  const read = call(Tools.ReadFile),
    terminal = call(Tools.RunTerminalCommand);
  const items: ChatHistoryItem[] = [
    {
      message: { role: "assistant", content: "" },
      contextItems: [],
      toolCallStates: [read],
    },
    {
      message: { role: "tool", toolCallId: "result", content: "contents" },
      contextItems: [],
    },
    {
      message: { role: "assistant", content: "" },
      contextItems: [],
      toolCallStates: [terminal],
    },
    {
      message: { role: "assistant", content: "Here is the result" },
      contextItems: [],
      toolCallStates: [read],
    },
  ];
  const groups = groupActivity(items);
  expect(groups.get(0)?.map((item) => item.index)).toEqual([0, 2]);
  expect(groups.get(2)).toEqual([]);
  expect(groups.get(3)).toHaveLength(1);
  const { user } = await renderWithProviders(
    <ActivityGroup items={groups.get(0)!} />,
  );
  const group = screen.getByRole("button", { name: "Performed 2 actions" });
  expect(group).toHaveAttribute("aria-expanded", "false");
  await user.click(group);
  const command = screen.getByRole("button", { name: /Ran npm test/ });
  expect(screen.queryByTestId("terminal-container")).toBeNull();
  await user.click(command);
  expect(screen.getByTestId("terminal-container")).toBeInTheDocument();
});

it("queues while streaming, edits the original in place, restores drafts and removes messages", async () => {
  const { store, user } = await renderWithProviders(<Chat />);
  const editor = await getMainEditor();
  act(() => {
    store.dispatch(setActive());
    editor.commands.insertContent("next prompt");
  });
  const submit = screen.getByTestId("submit-input-button");
  expect(submit).toBeEnabled();
  await user.click(submit);
  expect(store.getState().session.queue).toHaveLength(1);
  act(() => {
    editor.commands.insertContent("draft");
  });
  await user.click(screen.getByRole("button", { name: "Edit queued message" }));
  expect(editor.getText()).toBe("next prompt");
  act(() => {
    editor.commands.setContent("revised");
  });
  await user.click(submit);
  expect(editor.getText()).toBe("draft");
  expect(screen.getByText("revised")).toBeInTheDocument();
  await user.click(
    screen.getByRole("button", { name: "Delete queued message" }),
  );
  expect(store.getState().session.queue).toEqual([]);
});

it("limits auto-approval to the opted-in workspace and respects disabled policies", async () => {
  const { store, ideMessenger } = await renderWithProviders(<div />);
  const previous = window.workspacePaths;
  try {
    window.workspacePaths = ["file:///first"];
    expect(selectAutoApprove(store.getState())).toBe(false);
    store.dispatch(
      setAutoApprove({ workspace: approvalWorkspace()!, enabled: true }),
    );
    expect(selectAutoApprove(store.getState())).toBe(true);
    window.workspacePaths = ["file:///second"];
    expect(selectAutoApprove(store.getState())).toBe(false);
    const command = call(Tools.RunTerminalCommand);
    const policy = async (auto: boolean) =>
      (
        await evaluateToolPolicies(
          store.dispatch,
          ideMessenger,
          [runTerminalCommandTool],
          [command],
          {},
          auto,
        )
      )[0].policy;
    expect(await policy(false)).toBe("allowedWithPermission");
    expect(await policy(true)).toBe("allowedWithoutPermission");
    const inactive = await evaluateToolPolicies(
      store.dispatch,
      ideMessenger,
      [],
      [command],
      {},
      true,
    );
    expect(inactive[0].policy).toBe("disabled");
    ideMessenger.responseHandlers["tools/evaluatePolicy"] = async () => ({
      policy: "disabled",
    });
    expect(await policy(true)).toBe("disabled");
  } finally {
    window.workspacePaths = previous;
  }
});
