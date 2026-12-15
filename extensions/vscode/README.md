# Replay for VS Code

Replay is a fork of Continue with parallel conversations. Use **+** above the chat to open another tab while a reply is streaming. Choose a chat model in each tab, including local models configured through Ollama. A segmented spinner marks work in progress. Switch back to a tab to stop that reply or review a tool request.

## Installation

Disable the original Continue extension in this VS Code profile before enabling Replay. They share command IDs and the default `~/.continue` configuration and history directory.

Choose **Extensions → Install from VSIX…** and select the Replay package for your platform. If the tab bar is hidden, enable **Show Session Tabs** in Replay settings.

## Codex App Server

1. Install [Codex CLI](https://developers.openai.com/codex/cli/) and run `codex login` if your provider requires it. Open a trusted local folder in VS Code.
2. Select **Codex (App Server)** from the chat model menu. Its gear opens the VS Code settings for `replay.codexPath` (an executable, without arguments) and `replay.codexModel` (optional model ID). By default Replay runs `codex` on PATH with the CLI's configured model and credentials.
3. Choose **Chat** or **Plan** for a read-only shell sandbox. **Agent** can run commands and modify files directly within the workspace sandbox, without a Replay diff prompt. Review each request to run a command outside the sandbox in VS Code. Replay declines extra file, network and permission grants.

Codex uses the first workspace folder and its own tools, MCP configuration and approval policy. Replay tool settings do not govern Codex tools. Check your Codex integrations before using them. Prompts, attached context and images go to the provider configured in Codex. Switching an existing chat to Codex includes the visible conversation as context.

Each tab resumes its own persisted Codex thread. Editing an earlier turn, switching providers or stopping a response starts a fresh thread on the next send. Stop does not undo file changes. Replay stores the thread ID with its local history. Deleting a Replay chat does not delete the CLI's own history.

## Queue and approvals

- Press Enter during a reply to queue another message in the same tab. Edit or delete it above the composer. Editing keeps your draft and attached context. **Send now** interrupts the current model response and sends the selected message first. Finish an active tool or file review before interrupting. Queues live in memory and continue in background tabs. Stop or an error pauses automatic sending.
- Under **Tools**, enable **Auto-approve tools in this workspace** to run commands, apply agent edits and use enabled MCP tools across tabs without individual confirmation. This is off by default. Only enable it for projects and tools you trust. Disabled actions stay blocked. Codex uses its own sandbox and declines escalation requests when this setting is on.
- Expand a group of consecutive actions to see individual searches, reads and commands. Terminal output starts collapsed. Hover over the two-line approval preview or expand the command to review it in full.

## Session behavior

- Chat, Agent and Plan keep separate conversations, drafts and chat model choices within one sidebar.
- The active configuration profile, tool permissions and workspace files are shared. Finish reviewing a pending diff before applying a second edit to the same file.
- Switching tabs keeps replies running. Reloading the VS Code window discards in-flight work and unsent drafts. Completed conversations are saved in history.

## Continue features

### VS Code Agent

[Agent](https://docs.continue.dev/ide-extensions/agent/quick-start) to work on development tasks together with AI

![agent](docs/images/agent.gif)

### VS Code Chat

[Chat](https://docs.continue.dev/ide-extensions/chat/quick-start) to ask general questions and clarify code sections

![chat](docs/images/chat.gif)

### VS Code Edit

[Edit](https://docs.continue.dev/ide-extensions/edit/quick-start) to modify a code section without leaving your current file

![edit](docs/images/edit.gif)

### VS Code Autocomplete

[Autocomplete](https://docs.continue.dev/ide-extensions/autocomplete/quick-start) to receive inline code suggestions as you type

![autocomplete](docs/images/autocomplete.gif)

## License

[Apache 2.0 © 2023-2025 Continue Dev, Inc.](./LICENSE)
