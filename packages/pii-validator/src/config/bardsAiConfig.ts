import { z } from "zod";

const sessionConfig = z
  .object({
    BARDSAI_INTRA_OP_NUM_THREADS: z.coerce.number().int().positive().default(1),
    BARDSAI_INTER_OP_NUM_THREADS: z.coerce.number().int().positive().default(1),
  })
  .parse(process.env);

// Pinned model configuration. These are internal technical limits, not /detect policy.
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
      intraOpNumThreads: sessionConfig.BARDSAI_INTRA_OP_NUM_THREADS,
      interOpNumThreads: sessionConfig.BARDSAI_INTER_OP_NUM_THREADS,
      logSeverityLevel: 4,
    },
  },
} as const;
