import { type env, LogLevel } from "@huggingface/transformers";
import { z } from "zod";

import modelManifest from "./bardsAi-model-manifest.json" with { type: "json" };

const sessionThreads = z
  .object({
    BARDSAI_INTRA_OP_NUM_THREADS: z.coerce.number().int().positive().default(1),
    BARDSAI_INTER_OP_NUM_THREADS: z.coerce.number().int().positive().default(1),
  })
  .transform((config) => ({
    intraOpNumThreads: config.BARDSAI_INTRA_OP_NUM_THREADS,
    interOpNumThreads: config.BARDSAI_INTER_OP_NUM_THREADS,
  }))
  .parse(process.env);

export const BARDS_AI_RUNTIME_ENV = {
  allowRemoteModels: false,
  allowLocalModels: true,
  useBrowserCache: false,
  useFSCache: false,
  useCustomCache: false,
  logLevel: LogLevel.NONE,
} as const satisfies Partial<typeof env>;

const localAssetOptions = { local_files_only: true } as const;

// Pinned model configuration. These are internal technical limits, not /detect policy.
export const BARDS_AI_CONFIG = {
  modelId: modelManifest.model,
  tokenBudget: 512,
  tokenizerOptions: localAssetOptions,
  modelOptions: {
    dtype: "q8",
    device: "cpu",
    ...localAssetOptions,
    session_options: {
      ...sessionThreads,
      logSeverityLevel: 4,
    },
  },
} as const;
