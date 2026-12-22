import {
  AutoModelForTokenClassification,
  AutoTokenizer,
} from "@huggingface/transformers";
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Socket } from "node:net";
import { join } from "node:path";
import { inspect } from "node:util";
import { expect, it, vi } from "vitest";

import manifest from "../../src/config/bardsAi-model-manifest.json" with { type: "json" };
import { bardsAiAdapterBuilder } from "../../src/services/bardsAi/model.js";
import { detectionServiceBuilder } from "../../src/services/detectionService.js";

it("runs the pinned real model offline on one reused adapter, with no diagnostics", async () => {
  const modelRoot = process.env.BARDSAI_MODEL_ROOT;
  if (!modelRoot)
    throw new Error("BARDSAI_MODEL_ROOT is required for this opt-in smoke");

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
    vi.spyOn(console, "error").mockImplementation(() => {
      // Capture unexpected diagnostics without printing their arguments.
    }),
  ];
  try {
    const adapter = await bardsAiAdapterBuilder({ modelRoot });
    const named = await adapter.analyzeText(
      "Contattare Ada Verdi per informazioni."
    );
    expect(named).toEqual([{ start: 11, end: 20, label: "PERSON_NAME" }]);
    expect(
      await adapter.analyzeText(
        "Servizio digitale per la consultazione dei dati pubblici."
      )
    ).toEqual([]);
    const service = detectionServiceBuilder(adapter);
    await expect(
      service.detect({
        fields: [
          { fieldId: "name", text: "Contattare Ada Verdi per informazioni." },
          {
            fieldId: "neutral",
            text: "Servizio digitale per la consultazione dei dati pubblici.",
          },
          { fieldId: "empty", text: "" },
        ],
      })
    ).resolves.toEqual({
      results: [
        { fieldId: "name", detectedCategories: ["PERSON_NAME"] },
        { fieldId: "neutral", detectedCategories: [] },
        { fieldId: "empty", detectedCategories: [] },
      ],
    });
    const analyzeText = vi.spyOn(adapter, "analyzeText");
    await expect(
      service.detect({
        fields: [
          { fieldId: "long", text: "SYNTHETIC_SECRET ".repeat(600) },
          { fieldId: "email", text: "qa@example.com" },
        ],
      })
    ).resolves.toEqual({
      results: [
        { fieldId: "long", detectedCategories: [] },
        { fieldId: "email", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    expect(analyzeText).not.toHaveBeenCalled();
    expect(tokenizerLoads).toHaveBeenCalledTimes(1);
    expect(modelLoads).toHaveBeenCalledTimes(1);
    const inferenceError = await adapter
      .analyzeText("SYNTHETIC_SECRET ".repeat(600))
      .catch((error: unknown) => error);
    expect(inferenceError).toMatchObject({
      code: "bardsAiInferenceFailed",
      detail: "BardsAI inference failed",
    });
    const model = await modelLoads.mock.results[0]?.value;
    // Fail at session.run, so the real Transformers.js wrapper handles the error.
    const session = model.sessions.model as { run(): Promise<unknown> };
    const run = vi.spyOn(session, "run");
    run.mockRejectedValueOnce(new Error("SYNTHETIC_SECRET runtime failure"));
    const runtimeError = await adapter
      .analyzeText("SYNTHETIC_SECRET")
      .catch((error: unknown) => error);
    expect(run).toHaveBeenCalledTimes(1);
    expect(runtimeError).toMatchObject({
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
    for (const error of [inferenceError, runtimeError, initError]) {
      expect(error).not.toHaveProperty("cause");
      expect(inspect(error)).not.toContain("SYNTHETIC_SECRET");
      expect(inspect(error)).not.toContain(modelRoot);
    }
    expect(fetchGuard).not.toHaveBeenCalled();
    expect(socketGuard).not.toHaveBeenCalled();
    for (const spy of output) expect(spy.mock.calls.length).toBe(0);
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
