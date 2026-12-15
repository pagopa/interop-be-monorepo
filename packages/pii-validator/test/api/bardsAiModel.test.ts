import {
  AutoModelForTokenClassification,
  AutoTokenizer,
  env,
} from "@huggingface/transformers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bardsAiAdapterBuilder } from "../../src/services/bardsAi/model.js";
import { logCapture } from "../logCapture.js";

vi.mock("@huggingface/transformers", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("@huggingface/transformers")>();
  return {
    ...actual,
    AutoTokenizer: { from_pretrained: vi.fn() },
    AutoModelForTokenClassification: { from_pretrained: vi.fn() },
  };
});
const loadTokenizer = vi.mocked(AutoTokenizer.from_pretrained);
const loadModel = vi.mocked(AutoModelForTokenClassification.from_pretrained);

function dependencies() {
  const tokenizer = {
    encode: vi.fn(() => [10]),
    get_vocab: () =>
      new Map([
        ["<bos>", 1],
        ["<eos>", 2],
        ["Ada", 10],
      ]),
  };
  const model = Object.assign(
    vi.fn(async () => ({
      logits: {
        data: new Float32Array([-20, -20, 20, -20, 20, -20, -20, -20, 20]),
      },
    })),
    {
      config: { id2label: { 0: "O", 1: "B-PERSON_NAME", 2: "I-PERSON_NAME" } },
    }
  );
  // Only the third-party loading boundary is mocked, not the decoder or adapter.
  loadTokenizer.mockResolvedValue(
    tokenizer as unknown as Awaited<
      ReturnType<typeof AutoTokenizer.from_pretrained>
    >
  );
  loadModel.mockResolvedValue(
    model as unknown as Awaited<
      ReturnType<typeof AutoModelForTokenClassification.from_pretrained>
    >
  );
  return { tokenizer, model };
}
afterEach(() => {
  expect(logCapture.entries).toEqual([]);
  vi.clearAllMocks();
});

describe("isolated BardsAI adapter", () => {
  it.each(["tokenizer", "model", "decoder"])(
    "sanitizes %s initialization failure",
    async (boundary) => {
      const { tokenizer } = dependencies();
      const raw = new Error("SYNTHETIC_SECRET raw initialization diagnostics");
      if (boundary === "tokenizer") loadTokenizer.mockRejectedValueOnce(raw);
      if (boundary === "model") loadModel.mockRejectedValueOnce(raw);
      if (boundary === "decoder")
        tokenizer.get_vocab = () => {
          throw raw;
        };
      const error = await bardsAiAdapterBuilder({
        modelRoot: "/synthetic/models",
      }).catch((error: unknown) => error);
      expect(error).toMatchObject({
        code: "bardsAiInitializationFailed",
        detail: "BardsAI initialization failed",
      });
      expect(error).not.toHaveProperty("cause");
      expect(String(error)).not.toContain("SYNTHETIC_SECRET");
      expect(JSON.stringify(error)).not.toContain("SYNTHETIC_SECRET");
    }
  );
  it.each(["tokenizer", "model"])(
    "sanitizes %s inference failure without a raw cause or output",
    async (boundary) => {
      const { tokenizer, model } = dependencies();
      const adapter = await bardsAiAdapterBuilder({
        modelRoot: "/synthetic/models",
      });
      const raw = new Error("SYNTHETIC_SECRET raw inference diagnostics");
      if (boundary === "tokenizer")
        tokenizer.encode.mockImplementationOnce(() => {
          throw raw;
        });
      else model.mockRejectedValueOnce(raw);
      const error = await adapter
        .analyzeText("SYNTHETIC_SECRET")
        .catch((error: unknown) => error);
      expect(error).toMatchObject({
        code: "bardsAiInferenceFailed",
        detail: "BardsAI inference failed",
      });
      expect(error).not.toHaveProperty("cause");
      expect(String(error)).not.toContain("SYNTHETIC_SECRET");
      expect(JSON.stringify(error)).not.toContain("SYNTHETIC_SECRET");
    }
  );
  it("keeps the fixed internal 512-token guard before model inference", async () => {
    const { tokenizer, model } = dependencies();
    const adapter = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    });
    tokenizer.encode.mockReturnValueOnce(Array.from({ length: 513 }, () => 10));
    await expect(adapter.analyzeText("Ada")).rejects.toMatchObject({
      code: "bardsAiInferenceFailed",
    });
    expect(model).not.toHaveBeenCalled();
    tokenizer.encode.mockReturnValueOnce(Array.from({ length: 512 }, () => 10));
    await expect(adapter.analyzeText("Ada")).resolves.toBeDefined();
    expect(model).toHaveBeenCalled();
  });
  it("passes pinned local-only CPU/q8 options without a writable cache", async () => {
    dependencies();
    await bardsAiAdapterBuilder({ modelRoot: "/synthetic/models" });
    const path = "/synthetic/models/bardsai/eu-pii-anonimization-multilang-v2";
    const common = {
      local_files_only: true,
      revision: "07a9a69b0d75c551f5f9450b290f864bfc7dfb51",
    };
    expect(loadTokenizer).toHaveBeenCalledWith(path, common);
    expect(loadModel).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ ...common, dtype: "q8", device: "cpu" })
    );
    expect(env.allowRemoteModels).toBe(false);
    expect(env.allowLocalModels).toBe(true);
    expect(env.useFSCache).toBe(false);
    expect(env.useBrowserCache).toBe(false);
  });
  it("loads explicitly once and reuses the loaded decoder for native spans", async () => {
    const { model } = dependencies();
    expect(loadTokenizer).not.toHaveBeenCalled();
    expect(loadModel).not.toHaveBeenCalled();
    const adapter = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    });
    for (let i = 0; i < 2; i++) {
      expect(await adapter.analyzeText("Ada")).toEqual([
        { start: 0, end: 3, label: "PERSON_NAME" },
      ]);
    }
    expect(loadTokenizer).toHaveBeenCalledTimes(1);
    expect(loadModel).toHaveBeenCalledTimes(1);
    expect(model).toHaveBeenCalledTimes(2);
    expect(env.allowRemoteModels).toBe(false);
  });
});
