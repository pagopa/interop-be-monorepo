import {
  AutoModelForTokenClassification,
  AutoTokenizer,
} from "@huggingface/transformers";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { inspect } from "node:util";
import { expect, it, vi } from "vitest";

import { BARDS_AI_CONFIG } from "../../src/config/bardsAiConfig.js";
import { bardsAiAdapterBuilder } from "../../src/services/bardsAi/model.js";

it("runs the pinned real model offline on one reused adapter, with no diagnostics", async () => {
  const modelRoot = process.env.BARDSAI_MODEL_ROOT;
  if (!modelRoot)
    throw new Error("BARDSAI_MODEL_ROOT is required for this opt-in smoke");
  const manifest = JSON.parse(
    await readFile(
      new URL("../../src/config/bardsAi-model-manifest.json", import.meta.url),
      "utf8"
    )
  ) as {
    model: string;
    revision: string;
    files: { path: string; size: number; sha256?: string }[];
  };
  expect(manifest.model).toBe(BARDS_AI_CONFIG.modelId);
  expect(manifest.revision).toBe(BARDS_AI_CONFIG.revision);
  // Verify precisely the manifest's claims: four sizes, but only two digests.
  for (const file of manifest.files) {
    const path = join(modelRoot, manifest.model, file.path);
    expect((await stat(path)).size).toBe(file.size);
    if (file.sha256) {
      const hash = createHash("sha256");
      for await (const chunk of createReadStream(path)) hash.update(chunk);
      expect(hash.digest("hex")).toBe(file.sha256);
    }
  }
  const fetchGuard = vi.fn(() => {
    throw new Error("Network forbidden in offline smoke");
  });
  vi.stubGlobal("fetch", fetchGuard);
  const socketGuard = vi
    .spyOn(Socket.prototype, "connect")
    .mockImplementation(() => {
      throw new Error("Network forbidden in offline smoke");
    });
  const tokenizerLoads = vi.spyOn(AutoTokenizer, "from_pretrained");
  const modelLoads = vi.spyOn(
    AutoModelForTokenClassification,
    "from_pretrained"
  );
  const output = [
    vi.spyOn(console, "log"),
    vi.spyOn(console, "warn"),
    vi.spyOn(console, "error"),
  ];
  try {
    const adapter = await bardsAiAdapterBuilder({ modelRoot });
    const named = await adapter.analyzeText(
      "Contattare Ada Verdi per informazioni."
    );
    expect(named.filter((entity) => entity.label === "PERSON_NAME")).toEqual([
      { start: 11, end: 20, label: "PERSON_NAME" },
    ]);
    expect(
      await adapter.analyzeText(
        "Servizio digitale per la consultazione dei dati pubblici."
      )
    ).toEqual([]);
    expect(tokenizerLoads).toHaveBeenCalledTimes(1);
    expect(modelLoads).toHaveBeenCalledTimes(1);
    const inferenceError = await adapter
      .analyzeText("SYNTHETIC_SECRET ".repeat(600))
      .catch((error: unknown) => error);
    expect(inferenceError).toMatchObject({
      code: "bardsAiInferenceFailed",
      detail: "BardsAI inference failed",
    });
    const initError = await bardsAiAdapterBuilder({
      modelRoot: join(modelRoot, "missing-synthetic-root"),
    }).catch((error: unknown) => error);
    expect(initError).toMatchObject({
      code: "bardsAiInitializationFailed",
      detail: "BardsAI initialization failed",
    });
    for (const error of [inferenceError, initError]) {
      expect(error).not.toHaveProperty("cause");
      expect(inspect(error)).not.toContain("SYNTHETIC_SECRET");
      expect(inspect(error)).not.toContain(modelRoot);
    }
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(socketGuard).not.toHaveBeenCalled();
    for (const spy of output) expect(spy).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
