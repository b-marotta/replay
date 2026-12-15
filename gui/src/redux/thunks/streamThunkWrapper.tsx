import { createAsyncThunk } from "@reduxjs/toolkit";

import StreamErrorDialog from "../../pages/gui/StreamError";
import { analyzeError } from "../../util/errorAnalysis";

const OVERLOADED_RETRIES = 3;
const OVERLOADED_DELAY_MS = 2000;

function isOverloadedErrorMessage(message?: string): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return lower.includes("overloaded") || lower.includes("529");
}
import { CODEX_MODEL, selectSelectedChatModel } from "../slices/configSlice";
import { setDialogMessage, setShowDialog } from "../slices/uiSlice";
import { ThunkApiType } from "../store";
import { cancelStream } from "./cancelStream";
import { drainMessageQueue } from "./messageQueue";
import { saveCurrentSession } from "./session";

export const streamThunkWrapper = createAsyncThunk<
  void,
  () => Promise<void>,
  ThunkApiType
>("chat/streamWrapper", async (runStream, { dispatch, getState }) => {
  for (let attempt = 0; attempt <= OVERLOADED_RETRIES; attempt++) {
    const controller = getState().session.streamAborter;
    try {
      await runStream();
      const state = getState();
      if (!state.session.isInEdit) {
        const saved = await dispatch(
          saveCurrentSession({
            openNewSession: false,
            generateTitle: true,
          }),
        );
        if (saveCurrentSession.rejected.match(saved)) {
          dispatch(setDialogMessage(<StreamErrorDialog error={saved.error} />));
          dispatch(setShowDialog(true));
        } else if (
          !controller.signal.aborted &&
          getState().session.queue.length
        ) {
          void dispatch(drainMessageQueue());
        }
      }
      return;
    } catch (e) {
      if (controller.signal.aborted) return;
      // Get the selected model from the state for error analysis
      const state = getState();
      const selectedModel = selectSelectedChatModel(state);
      const { message } = analyzeError(e, selectedModel);

      const shouldRetry =
        selectedModel !== CODEX_MODEL &&
        isOverloadedErrorMessage(message) &&
        attempt < OVERLOADED_RETRIES;

      if (shouldRetry) {
        await dispatch(cancelStream());
        const retryController = getState().session.streamAborter;
        const delayMs = OVERLOADED_DELAY_MS * 2 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (
          retryController.signal.aborted ||
          getState().session.isStreaming ||
          getState().session.streamAborter !== retryController
        )
          return;
      } else {
        await dispatch(cancelStream());
        dispatch(setDialogMessage(<StreamErrorDialog error={e} />));
        dispatch(setShowDialog(true));

        return;
      }
    }
  }
});
