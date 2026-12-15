import { CommandLineIcon } from "@heroicons/react/24/outline";
import type { ToolCallState, ToolStatus } from "core";
import { useState } from "react";
import { RunTerminalCommand } from "./RunTerminalCommand";
import { ToggleWithIcon } from "./ToggleWithIcon";

const labels: Record<ToolStatus, string> = {
  generating: "Preparing",
  generated: "Wants to run",
  calling: "Running",
  done: "Ran",
  canceled: "Skipped",
  errored: "Failed",
};

export function TerminalActivity({ call }: { call: ToolCallState }) {
  const [open, setOpen] = useState(false);
  const command =
    typeof call.parsedArgs?.command === "string" ? call.parsedArgs.command : "";
  return (
    <div className="min-w-0 px-4">
      <button
        type="button"
        className="text-description flex w-full min-w-0 cursor-pointer items-center gap-1.5 bg-transparent p-0 text-left text-xs hover:brightness-125"
        aria-expanded={open}
        title={command}
        onClick={() => setOpen(!open)}
      >
        <ToggleWithIcon icon={CommandLineIcon} isToggleable open={open} />
        <span
          className={
            call.status === "errored" ? "text-error shrink-0" : "shrink-0"
          }
        >
          {labels[call.status]}
        </span>
        <code className="min-w-0 truncate">
          {command || "terminal command"}
        </code>
      </button>
      {open && (
        <RunTerminalCommand
          command={command}
          toolCallState={call}
          toolCallId={call.toolCallId}
        />
      )}
    </div>
  );
}
