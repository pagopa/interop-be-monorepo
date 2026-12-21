import {
  AutoModelForTokenClassification,
  AutoTokenizer,
  type Tensor,
  env,
  LogLevel,
} from "@huggingface/transformers";
import { afterEach, describe, expect, it, vi } from "vitest";

import { bardsAiAdapterBuilder } from "../../src/services/bardsAi/model.js";
import { detectionServiceBuilder } from "../../src/services/detectionService.js";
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

function dependencies(onLoad?: () => void) {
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
    vi.fn<
      (inputs: {
        input_ids: Tensor;
      }) => Promise<{ logits: { data: Float32Array } }>
    >(async () => ({
      logits: {
        data: new Float32Array([-20, -20, 20, -20, 20, -20, -20, -20, 20]),
      },
    })),
    {
      config: { id2label: { 0: "O", 1: "B-PERSON_NAME", 2: "I-PERSON_NAME" } },
      dispose: vi.fn(async () => []),
    }
  );
  // Only the third-party loading boundary is mocked, not the decoder or adapter.
  loadTokenizer.mockImplementation(async () => {
    onLoad?.();
    return tokenizer as unknown as Awaited<
      ReturnType<typeof AutoTokenizer.from_pretrained>
    >;
  });
  loadModel.mockImplementation(async () => {
    onLoad?.();
    return model as unknown as Awaited<
      ReturnType<typeof AutoModelForTokenClassification.from_pretrained>
    >;
  });
  return { tokenizer, model };
}
afterEach(() => {
  expect(logCapture.entries).toEqual([]);
  vi.clearAllMocks();
});

describe("isolated BardsAI adapter", () => {
  const nonCanonicalLabelMap: unknown = JSON.parse(
    '{"0":"O","__proto__":"B-PERSON_NAME"}'
  );
  it.each([
    {},
    { 0: "" },
    { "01": "O" },
    { 0: "O", 2: "B-PERSON_NAME" },
    nonCanonicalLabelMap,
  ])(
    "rejects malformed model labels with a sanitized initialization error (%#)",
    async (id2label) => {
      const { model } = dependencies();
      Object.assign(model, {
        config: { id2label },
      });
      await expect(
        bardsAiAdapterBuilder({ modelRoot: "/synthetic/models" })
      ).rejects.toMatchObject({
        code: "bardsAiInitializationFailed",
        detail: "BardsAI initialization failed",
      });
      expect(model.dispose).toHaveBeenCalledTimes(1);
    }
  );

  it.each(["tokenizer", "model", "decoder"])(
    "sanitizes %s initialization failure",
    async (boundary) => {
      const { tokenizer, model } = dependencies();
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
      if (boundary === "tokenizer") expect(loadModel).not.toHaveBeenCalled();
      expect(model.dispose).toHaveBeenCalledTimes(
        boundary === "decoder" ? 1 : 0
      );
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
      expect(model.dispose).not.toHaveBeenCalled();
    }
  );
  it("preserves the sanitized initialization error when disposal fails", async () => {
    const { model } = dependencies();
    Object.assign(model, { config: { id2label: {} } });
    model.dispose.mockRejectedValueOnce(new Error("SYNTHETIC_SECRET disposal"));

    const error = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    }).catch((error: unknown) => error);
    expect(model.dispose).toHaveBeenCalledTimes(1);
    expect(error).toMatchObject({
      code: "bardsAiInitializationFailed",
      detail: "BardsAI initialization failed",
    });
    expect(error).not.toHaveProperty("cause");
    expect(String(error)).not.toContain("SYNTHETIC_SECRET");
  });

  it("skips tokenization for the whole deterministic-positive batch, even with a long first field", async () => {
    const { tokenizer, model } = dependencies();
    const adapter = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    });
    tokenizer.encode.mockReturnValue(Array.from({ length: 513 }, () => 10));
    await expect(
      detectionServiceBuilder(adapter).detect({
        fields: [
          { fieldId: "long", text: "neutro ".repeat(600) },
          { fieldId: "email", text: "qa@example.com" },
        ],
      })
    ).resolves.toEqual({
      results: [
        { fieldId: "long", detectedCategories: [] },
        { fieldId: "email", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    expect(tokenizer.encode).not.toHaveBeenCalled();
    expect(model).not.toHaveBeenCalled();
  });

  it("fails the all-negative service batch on overflow without any inference", async () => {
    const { tokenizer, model } = dependencies();
    const adapter = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    });
    tokenizer.encode.mockReturnValue(Array.from({ length: 513 }, () => 10));
    await expect(
      detectionServiceBuilder(adapter).detect({
        fields: [
          { fieldId: "empty", text: "" },
          { fieldId: "long", text: "Ada" },
        ],
      })
    ).rejects.toMatchObject({
      code: "bardsAiInferenceFailed",
      detail: "BardsAI inference failed",
    });
    expect(tokenizer.encode).toHaveBeenCalledExactlyOnceWith("Ada", {
      add_special_tokens: false,
    });
    expect(model).not.toHaveBeenCalled();
  });

  it("maps real adapter decoding to a category through the service", async () => {
    const { model } = dependencies();
    const adapter = await bardsAiAdapterBuilder({
      modelRoot: "/synthetic/models",
    });
    await expect(
      detectionServiceBuilder(adapter).detect({
        fields: [{ fieldId: "name", text: "Ada" }],
      })
    ).resolves.toEqual({
      results: [{ fieldId: "name", detectedCategories: ["PERSON_NAME"] }],
    });
    expect(model).toHaveBeenCalledTimes(1);
  });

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
    model.mockImplementation(async ({ input_ids }) => ({
      logits: { data: new Float32Array(input_ids.dims[1] * 3) },
    }));
    tokenizer.encode.mockClear();
    tokenizer.encode.mockReturnValue(Array.from({ length: 512 }, () => 10));
    await expect(adapter.analyzeText("Ada")).resolves.toBeDefined();
    expect(tokenizer.encode).toHaveBeenCalledTimes(1);
    expect(model.mock.calls.map(([{ input_ids }]) => input_ids.dims)).toEqual([
      [1, 512],
      [1, 132],
    ]);
  });
  it("applies the runtime policy before both local loaders, without mutating it on import", async () => {
    const conflictingPolicy = {
      allowRemoteModels: true,
      allowLocalModels: false,
      useFSCache: true,
      useBrowserCache: true,
      useCustomCache: true,
      logLevel: LogLevel.WARNING,
    };
    const runtimePolicy = {
      allowRemoteModels: false,
      allowLocalModels: true,
      useFSCache: false,
      useBrowserCache: false,
      useCustomCache: false,
      logLevel: LogLevel.NONE,
    };
    const readPolicy = () => ({
      allowRemoteModels: env.allowRemoteModels,
      allowLocalModels: env.allowLocalModels,
      useFSCache: env.useFSCache,
      useBrowserCache: env.useBrowserCache,
      useCustomCache: env.useCustomCache,
      logLevel: env.logLevel,
    });
    const originalPolicy = readPolicy();
    const observePolicy = vi.fn(readPolicy);
    dependencies(observePolicy);
    try {
      Object.assign(env, conflictingPolicy);
      vi.resetModules();
      const { bardsAiAdapterBuilder: build } =
        await import("../../src/services/bardsAi/model.js");
      expect(env).toMatchObject(conflictingPolicy);
      await build({ modelRoot: "/synthetic/models" });
      expect(observePolicy.mock.results.map(({ value }) => value)).toEqual([
        runtimePolicy,
        runtimePolicy,
      ]);
    } finally {
      Object.assign(env, originalPolicy);
    }
    const path = "/synthetic/models/bardsai/eu-pii-anonimization-multilang-v2";
    const common = { local_files_only: true };
    expect(loadTokenizer).toHaveBeenCalledWith(path, common);
    expect(loadModel).toHaveBeenCalledWith(
      path,
      expect.objectContaining({ ...common, dtype: "q8", device: "cpu" })
    );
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
    expect(model.dispose).not.toHaveBeenCalled();
    expect(env.allowRemoteModels).toBe(false);
  });
});
