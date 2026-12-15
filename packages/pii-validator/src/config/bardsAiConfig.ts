// Pinned PoC configuration. These are internal technical limits, not /detect policy.
export const BARDS_AI_CONFIG = {
  modelId: "bardsai/eu-pii-anonimization-multilang-v2",
  revision: "07a9a69b0d75c551f5f9450b290f864bfc7dfb51",
  tokenBudget: 512,
  tokenizerOptions: {
    local_files_only: true,
    revision: "07a9a69b0d75c551f5f9450b290f864bfc7dfb51",
  },
  modelOptions: {
    dtype: "q8",
    device: "cpu",
    local_files_only: true,
    revision: "07a9a69b0d75c551f5f9450b290f864bfc7dfb51",
    session_options: {
      intraOpNumThreads: 1,
      interOpNumThreads: 1,
      logSeverityLevel: 4,
    },
  },
} as const;
