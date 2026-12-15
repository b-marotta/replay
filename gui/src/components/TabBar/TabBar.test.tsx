import { act, screen } from "@testing-library/react";
import { Chat } from "../../pages/gui/Chat";
import { updateApplyState, setActive } from "../../redux/slices/sessionSlice";
import { renderWithProviders } from "../../util/test/render";
import { getMainEditor } from "../../util/test/utils";

it("switches during generation and restores each tab's draft and apply events", async () => {
  const { store, user, ideMessenger } = await renderWithProviders(<Chat />);
  const first = store.getState().session.id;
  const editor = await getMainEditor();
  act(() => {
    editor.commands.setContent("unsent first");
    store.dispatch(setActive());
    store.dispatch(
      updateApplyState({ streamId: "first-edit", status: "not-started" }),
    );
  });
  await user.click(screen.getByRole("button", { name: "New chat tab" }));
  const second = store.getState().session.id;
  expect(second).not.toBe(first);
  expect(editor.getText()).toBe("");
  expect(screen.getByRole("tab", { name: "Chat 1" })).toHaveAttribute(
    "aria-busy",
    "true",
  );
  act(() => {
    editor.commands.setContent("unsent second");
    ideMessenger.mockMessageToWebview("updateApplyState", {
      streamId: "first-edit",
      status: "streaming",
    });
  });
  expect(store.getState().session.codeBlockApplyStates.states).toHaveLength(0);
  await user.click(screen.getByRole("tab", { name: "Chat 1" }));
  expect(store.getState().session.id).toBe(first);
  expect(store.getState().session.isStreaming).toBe(true);
  expect(store.getState().session.codeBlockApplyStates.states[0].status).toBe(
    "streaming",
  );
  expect(editor.getText()).toBe("unsent first");
  await user.click(screen.getByRole("tab", { name: "Chat 2" }));
  expect(editor.getText()).toBe("unsent second");
  expect(store.getState().session.id).toBe(second);
});
