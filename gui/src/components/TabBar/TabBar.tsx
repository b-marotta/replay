import { PlusIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { NEW_SESSION_TITLE } from "core/util/constants";
import { renderChatMessage } from "core/util/messageContent";
import React, { useEffect } from "react";
import { useDispatch, useSelector } from "react-redux";
import styled from "styled-components";
import { defaultBorderRadius } from "..";
import { newSession } from "../../redux/slices/sessionSlice";
import {
  activateSession,
  handleSessionChange,
  removeTab,
} from "../../redux/slices/tabsSlice";
import { AppDispatch, RootState } from "../../redux/store";
import { loadSession } from "../../redux/thunks/session";
import Spinner from "../gui/Spinner";
import { varWithFallback } from "../../styles/theme";

// Haven't set up theme colors for tabs yet
// Will keep it simple and choose from existing ones. Comments show vars we could use
const tabBorderVar = varWithFallback("border"); // --vscode-tab-border
const tabBackgroundVar = varWithFallback("background"); // --vscode-tab-inactiveBackground
const tabForegroundVar = varWithFallback("foreground"); // --vscode-tab-inactiveForeground
const tabHoverBackgroundVar = varWithFallback("list-hover"); // --vscode-tab-hoverBackground
const tabHoverForegroundVar = varWithFallback("foreground"); // --vscode-tab-hoverForeground
const tabSelectedBackgroundVar = varWithFallback("background"); // --vscode-tab-activeBackground
const tabSelectedForegroundVar = varWithFallback("foreground"); // --vscode-tab-activeForeground
const tabAccentVar = varWithFallback("accent"); // --vscode-tab-activeBorderTop

const TabBarContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  flex-shrink: 0;
  flex-grow: 0;
  background-color: ${tabBackgroundVar};
  border-bottom: none;
  position: relative;
  margin-top: 2px;
  max-height: 100px;
  overflow: auto;

  /* Hide scrollbar but keep functionality */
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }
`;

const Tab = styled.div<{ isActive: boolean }>`
  display: flex;
  align-items: center;
  box-sizing: border-box;
  padding: 0 5px 0 12px;
  flex-grow: 1;
  width: 100px;
  max-width: 150px;
  height: 25px;
  background-color: ${(props) =>
    props.isActive ? tabSelectedBackgroundVar : tabBackgroundVar};
  color: ${(props) =>
    props.isActive ? tabSelectedForegroundVar : tabForegroundVar};
  cursor: pointer;
  border: 1px solid ${tabBorderVar};
  border-bottom: ${(props) =>
    props.isActive ? "none" : `1px solid ${tabBorderVar}`};
  user-select: none;
  position: relative;
  transition: background-color 0.2s;
  border-top: ${(props) =>
    props.isActive ? `1px solid ${tabAccentVar}` : `1px solid ${tabBorderVar}`};
  &:first-child {
    border-left: none;
  }
  & + & {
    border-left: none;
  }

  &:hover {
    background-color: ${(props) =>
      props.isActive ? tabSelectedBackgroundVar : tabHoverBackgroundVar};
    color: ${(props) =>
      props.isActive ? tabSelectedForegroundVar : tabHoverForegroundVar};
  }
`;

const TabTitle = styled.span`
  flex: 1;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 13px;
`;

const CloseButton = styled.button`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  margin-left: 4px;
  border: none;
  background: transparent;
  color: inherit;
  opacity: 0.7;
  cursor: pointer;
  border-radius: ${defaultBorderRadius};
  padding: 2px;
  visibility: hidden;

  &:hover {
    opacity: 1;
    background-color: ${tabHoverBackgroundVar};
  }

  ${Tab}:hover &, ${Tab}:focus-within & {
    visibility: visible;
  }

  &[disabled] {
    display: none !important;
  }
`;

const TabBarSpace = styled.div`
  flex: 1;
  display: flex;
  border-bottom: 1px solid ${tabBorderVar};
  background-color: ${tabBackgroundVar};
`;

const NewTabButton = styled.button`
  display: flex;
  align-items: center;
  padding: 0 8px;
  height: 25px;
  border: none;
  background-color: ${tabBackgroundVar};
  color: ${tabForegroundVar};
  cursor: pointer;
  transition: background-color 0.2s;

  &:hover {
    background-color: ${tabHoverBackgroundVar};
    color: ${tabHoverForegroundVar};
  }

  &:disabled {
    opacity: 0.4;
    cursor: default;
  }
`;

export const TabBar = React.forwardRef<HTMLDivElement>((_, ref) => {
  const dispatch = useDispatch<AppDispatch>();
  const current = useSelector((state: RootState) => state.session);
  const { tabs, background } = useSelector((state: RootState) => state.tabs);
  const sessionFor = (id?: string) =>
    id && id !== current.id ? background[id] : current;

  useEffect(() => {
    if (current.id && !tabs.some((tab) => tab.sessionId === current.id)) {
      dispatch(
        handleSessionChange({
          currentSessionId: current.id,
          currentSessionTitle: current.title,
          newTabId: current.id,
        }),
      );
    }
  }, [current.id, current.title, tabs, dispatch]);

  const handleNewTab = () => dispatch(newSession());

  const handleTabClick = async (id: string) => {
    const target = tabs.find((tab) => tab.id === id);
    if (!target?.sessionId || target.isActive) return;
    if (background[target.sessionId]) {
      dispatch(activateSession(target.sessionId));
    } else {
      await dispatch(
        loadSession({ sessionId: target.sessionId, saveCurrentSession: false }),
      );
    }
  };

  const handleTabClose = async (id: string) => {
    const tab = tabs.find((t) => t.id === id);
    if (!tab || busy(tab.sessionId)) return;
    if (tab.isActive) {
      const other = tabs.findLast((t) => t.id !== id);
      if (other) await handleTabClick(other.id);
      else handleNewTab();
    }
    dispatch(removeTab(id));
  };

  function displayTitle(title: string, index: number, id?: string) {
    if (title !== NEW_SESSION_TITLE) return title;
    const first = sessionFor(id)?.history[0]?.message;
    return (
      (first && renderChatMessage(first).trim().slice(0, 100)) ||
      `Chat ${index + 1}`
    );
  }

  function busy(id?: string) {
    const session = sessionFor(id);
    return (
      session?.isStreaming ||
      session?.codeBlockApplyStates.states.some((s) => s.status !== "closed") ||
      session?.history.some((item) =>
        item.toolCallStates?.some((tool) => tool.status === "calling"),
      )
    );
  }

  return (
    <TabBarContainer
      ref={ref}
      role="tablist"
      aria-label="Conversations"
      style={{
        display: "flex",
      }}
    >
      {tabs.map((tab, index) => {
        const title = displayTitle(tab.title, index, tab.sessionId);
        const running = !!busy(tab.sessionId);
        return (
          <Tab
            key={tab.id}
            role="tab"
            aria-selected={tab.isActive}
            aria-label={title}
            aria-busy={running}
            tabIndex={0}
            onKeyDown={(event) => {
              if (
                event.target === event.currentTarget &&
                (event.key === "Enter" || event.key === " ")
              ) {
                event.preventDefault();
                void handleTabClick(tab.id);
              }
            }}
            isActive={tab.isActive}
            onClick={() => handleTabClick(tab.id)}
            onAuxClick={(e) => {
              // Middle mouse button
              if (e.button === 1) {
                e.preventDefault();
                handleTabClose(tab.id);
              }
            }}
          >
            <TabTitle title={title}>
              {running ? (
                <span className="mr-1">
                  <Spinner />
                </span>
              ) : sessionFor(tab.sessionId)?.pendingDialog ? (
                "! "
              ) : (
                ""
              )}
              {title}
            </TabTitle>
            <CloseButton
              aria-label={`Close ${title}`}
              disabled={running}
              onClick={(e) => {
                e.stopPropagation();
                handleTabClose(tab.id);
              }}
            >
              <XMarkIcon width={12} height={12} />
            </CloseButton>
          </Tab>
        );
      })}
      <TabBarSpace>
        <NewTabButton
          type="button"
          aria-label="New chat tab"
          title="New chat tab"
          onClick={handleNewTab}
        >
          <PlusIcon width={16} height={16} />
        </NewTabButton>
      </TabBarSpace>
    </TabBarContainer>
  );
});
