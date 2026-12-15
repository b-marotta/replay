import { ConfigResult, ConfigValidationError } from "@continuedev/config-yaml";
import { createSlice, PayloadAction } from "@reduxjs/toolkit";
import { BrowserSerializedContinueConfig, ModelDescription } from "core";
import { DEFAULT_CONTEXT_LENGTH } from "core/llm/constants";

export type ConfigState = {
  configError: ConfigValidationError[] | undefined;
  config: BrowserSerializedContinueConfig;
  loading: boolean;
};

export const EMPTY_CONFIG: BrowserSerializedContinueConfig = {
  slashCommands: [],
  contextProviders: [],
  tools: [],
  mcpServerStatuses: [],
  modelsByRole: {
    chat: [],
    apply: [],
    edit: [],
    summarize: [],
    autocomplete: [],
    rerank: [],
    embed: [],
    subagent: [],
  },
  selectedModelByRole: {
    chat: null,
    apply: null,
    edit: null,
    summarize: null,
    autocomplete: null,
    rerank: null,
    embed: null,
    subagent: null,
  },
  rules: [],
};

export const INITIAL_CONFIG_SLICE: ConfigState = {
  configError: undefined,
  config: EMPTY_CONFIG,
  loading: false,
};

export const configSlice = createSlice({
  name: "config",
  initialState: INITIAL_CONFIG_SLICE,
  reducers: {
    setConfigResult: (
      state,
      {
        payload: result,
      }: PayloadAction<ConfigResult<BrowserSerializedContinueConfig>>,
    ) => {
      const { config, errors } = result;
      if (!errors || errors.length === 0) {
        state.configError = undefined;
      } else {
        state.configError = errors;
      }

      // If an error is found in config on save,
      // We must invalidate the GUI config too,
      // Since core won't be able to load config
      // Don't invalidate the loaded config
      if (!config) {
        state.config = EMPTY_CONFIG;
      } else {
        state.config = config;
      }
      state.loading = false;
    },
    updateConfig: (
      state,
      { payload: config }: PayloadAction<BrowserSerializedContinueConfig>,
    ) => {
      state.config = config;
    },
    setConfigLoading: (state, { payload: loading }: PayloadAction<boolean>) => {
      state.loading = loading;
    },
  },
  selectors: {
    selectUIConfig: (state) => {
      return state.config?.ui ?? null;
    },
  },
});

export const { updateConfig, setConfigResult, setConfigLoading } =
  configSlice.actions;

export const { selectUIConfig } = configSlice.selectors;

export const CODEX_MODEL: ModelDescription = {
  title: "codex://app-server",
  provider: "codex-app-server",
  underlyingProviderName: "codex-app-server",
  model: "codex-app-server",
  capabilities: { tools: true, uploadImage: true },
};

type ChatModelState = {
  config: ConfigState;
  session: { chatModelTitle?: string };
};

export function selectSelectedChatModel({
  config: { config },
  session,
}: ChatModelState) {
  if (session.chatModelTitle === CODEX_MODEL.title && window.ide === "vscode")
    return CODEX_MODEL;
  const selected = config.selectedModelByRole.chat;
  if (!session.chatModelTitle || selected?.title === session.chatModelTitle)
    return selected;
  return (
    config.modelsByRole.chat.find(
      (model) => model.title === session.chatModelTitle,
    ) ?? null
  );
}

export function selectSelectedChatModelContextLength(state: ChatModelState) {
  return (
    selectSelectedChatModel(state)?.contextLength || DEFAULT_CONTEXT_LENGTH
  );
}

export default configSlice.reducer;
