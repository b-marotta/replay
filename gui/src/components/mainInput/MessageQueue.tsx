import {
  ArrowUpIcon,
  PencilSquareIcon,
  TrashIcon,
  XMarkIcon,
} from "@heroicons/react/24/outline";
import type { JSONContent } from "@tiptap/core";
import { useAppDispatch, useAppSelector } from "../../redux/hooks";
import {
  beginQueueEdit,
  finishQueueEdit,
  removeQueuedMessage,
} from "../../redux/slices/sessionSlice";
import {
  drainMessageQueue,
  hasRunningAction,
  sendQueuedNow,
} from "../../redux/thunks/messageQueue";
import { useMainEditor } from "./TipTapEditor";

function preview(node: JSONContent): string {
  if (node.text) return node.text;
  if (node.type === "image") return "[Image]";
  if (node.attrs?.label) return node.attrs.label;
  if (node.attrs?.item?.name) return node.attrs.item.name;
  return node.content?.map(preview).join(node.type === "doc" ? " " : "") ?? "";
}

export function MessageQueue() {
  const dispatch = useAppDispatch();
  const { mainEditor } = useMainEditor();
  const queue = useAppSelector((state) => state.session.queue);
  const editing = useAppSelector((state) => state.session.queueEdit);
  const blocked = useAppSelector(hasRunningAction);
  if (!queue.length) return null;
  const iconClass =
    "text-description hover:bg-list-hover flex shrink-0 cursor-pointer items-center justify-center rounded bg-transparent p-1 disabled:cursor-default disabled:opacity-40";
  return (
    <section
      aria-label="Message queue"
      className="border-border mx-2 mb-1 max-h-[25vh] overflow-y-auto rounded-md border px-2 py-1 text-xs"
    >
      <div className="text-description-muted py-1">{queue.length} queued</div>
      {queue.map((item) => {
        const text = preview(item.editorState).trim() || "Attached context";
        return (
          <div key={item.id} className="flex min-w-0 items-center gap-1">
            <span className="min-w-0 flex-1 truncate" title={text}>
              {text}
            </span>
            {editing?.id === item.id ? (
              <>
                <span className="text-description">
                  Editing · Enter to save
                </span>
                <button
                  type="button"
                  className={iconClass}
                  title="Cancel edit"
                  aria-label="Cancel edit"
                  onClick={() => {
                    mainEditor?.commands.setContent(editing.draft);
                    dispatch(finishQueueEdit(undefined));
                    void dispatch(drainMessageQueue());
                  }}
                >
                  <XMarkIcon className="h-4 w-4" />
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className={iconClass}
                  disabled={!!editing || blocked}
                  aria-label="Send now"
                  title={
                    blocked
                      ? "Finish the current tool or file review first"
                      : "Send now and interrupt the current response"
                  }
                  onClick={() => void dispatch(sendQueuedNow(item.id))}
                >
                  <ArrowUpIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className={iconClass}
                  disabled={!!editing || !mainEditor}
                  aria-label="Edit queued message"
                  title="Edit queued message"
                  onClick={() => {
                    if (!mainEditor) return;
                    dispatch(
                      beginQueueEdit({
                        id: item.id,
                        draft: mainEditor.getJSON(),
                      }),
                    );
                    mainEditor
                      .chain()
                      .setContent(item.editorState)
                      .focus("end")
                      .run();
                  }}
                >
                  <PencilSquareIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  className={iconClass}
                  aria-label="Delete queued message"
                  title="Delete queued message"
                  onClick={() => {
                    dispatch(removeQueuedMessage(item.id));
                    void dispatch(drainMessageQueue());
                  }}
                >
                  <TrashIcon className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}
