import { ChevronRightIcon } from "@heroicons/react/24/outline";
import { useState } from "react";
import { ToolCallDiv } from "./index";
import type { Activity } from "./activity";
import { getGroupActionVerb } from "./utils";

export function ActivityGroup({ items }: { items: Activity[] }) {
  const [open, setOpen] = useState(false);
  if (!items.length) return null;
  const calls = items.map((item) => item.call);
  if (items.length === 1)
    return <ToolCallDiv toolCallStates={calls} historyIndex={items[0].index} />;
  const failures = calls.filter((call) => call.status === "errored").length;
  return (
    <div className="px-4 py-1 text-xs">
      <button
        type="button"
        aria-expanded={open}
        data-testid="performing-actions"
        onClick={() => setOpen(!open)}
        className="text-description flex cursor-pointer items-center gap-1.5 bg-transparent p-0 text-xs hover:brightness-125"
      >
        <ChevronRightIcon
          className={`h-3.5 w-3.5 ${open ? "rotate-90" : ""}`}
        />
        {getGroupActionVerb(calls)} {calls.length} actions
        {failures > 0 && (
          <span className="text-error">· {failures} failed</span>
        )}
      </button>
      {open && (
        <div className="border-border ml-1.5 mt-1 max-h-[50vh] overflow-y-auto border-l">
          {items.map(({ call, index }) => (
            <ToolCallDiv
              key={call.toolCallId}
              historyIndex={index}
              toolCallStates={[call]}
            />
          ))}
        </div>
      )}
    </div>
  );
}
