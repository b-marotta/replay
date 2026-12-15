# Replay for VS Code

Replay is a fork of Continue with parallel conversations. Use **+** above the chat to open another tab while a reply is streaming. Choose a chat model in each tab, including local models configured through Ollama. A dot marks work in progress. Switch back to a tab to stop that reply or review a tool request.

## Installation

Disable the original Continue extension in this VS Code profile before enabling Replay. They share command IDs and the default `~/.continue` configuration and history directory.

Choose **Extensions → Install from VSIX…** and select the Replay package for your platform. If the tab bar is hidden, enable **Show Session Tabs** in Replay settings.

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
