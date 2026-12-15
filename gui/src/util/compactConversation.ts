import { targetSessionAction } from "../redux/sessionDispatch";
import { selectSelectedChatModel } from "../redux/slices/configSlice";
import { useContext } from "react";
import { IdeMessengerContext } from "../context/IdeMessenger";
import { useAppDispatch, useAppSelector } from "../redux/hooks";
import {
  setCompactionLoading,
  updateHistoryItemAtIndex,
  deleteCompaction,
} from "../redux/slices/sessionSlice";
import { getSession, saveCurrentSession } from "../redux/thunks/session";

export const useCompactConversation = () => {
  const dispatch = useAppDispatch();
  const ideMessenger = useContext(IdeMessengerContext);
  const title = useAppSelector(selectSelectedChatModel)?.title;
  const currentSessionId = useAppSelector((state) => state.session.id);

  return async (index: number) => {
    if (!currentSessionId) {
      return;
    }

    try {
      // Set loading state
      dispatch(setCompactionLoading({ index, loading: true }));

      await ideMessenger.request("conversation/compact", {
        index,
        title,
        sessionId: currentSessionId,
      });

      // Update only the summary, even if another tab is now visible.
      const saved = await getSession(ideMessenger, currentSessionId);
      const conversationSummary = saved.history[index]?.conversationSummary;
      if (conversationSummary)
        dispatch(
          targetSessionAction(
            updateHistoryItemAtIndex({
              index,
              updates: { conversationSummary },
            }),
            currentSessionId,
          ),
        );
    } catch (error) {
      console.error("Error compacting conversation:", error);
    } finally {
      // Clear loading state
      dispatch(
        targetSessionAction(
          setCompactionLoading({ index, loading: false }),
          currentSessionId,
        ),
      );
    }
  };
};

export const useDeleteCompaction = () => {
  const dispatch = useAppDispatch();

  return (index: number) => {
    // Update local state and save to persistence
    dispatch(deleteCompaction(index));
    dispatch(
      saveCurrentSession({
        openNewSession: false,
        generateTitle: false,
      }),
    );
  };
};
