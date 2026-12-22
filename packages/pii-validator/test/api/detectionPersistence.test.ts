import { once } from "node:events";
import { createServer, request as httpRequest } from "node:http";
import { authRole } from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import { CorrelationId, generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { createApp } from "../../src/app.js";
import {
  DetectionService,
  detectionServiceBuilder,
} from "../../src/services/detectionService.js";

const correlationId = generateId<CorrelationId>();
const token = generateToken(authRole.INTERNAL_ROLE);
const fields = [
  { fieldId: "detected-field", text: "sample@example.com" },
  { fieldId: "clean-field", text: "plain" },
];
const service: DetectionService = {
  detect: async () => ({
    results: [
      { fieldId: fields[0].fieldId, detectedCategories: ["EMAIL_ADDRESS"] },
      { fieldId: fields[1].fieldId, detectedCategories: [] },
    ],
  }),
};
const send = (app: Awaited<ReturnType<typeof createApp>>) =>
  request(app)
    .post("/detect")
    .set("X-Correlation-Id", correlationId)
    .set("Authorization", `Bearer ${token}`)
    .send({ fields });
const settledFinish = async () =>
  new Promise<void>((resolve) => setImmediate(resolve));

describe("post-response detection sample persistence", () => {
  it("preserves the HTTP response while saving only detected field text after finish", async () => {
    const events: string[] = [];
    let release: () => void = () => undefined;
    const pendingSave = new Promise<void>((resolve) => {
      release = resolve;
    });
    let saveCompleted = false;
    const save = vi.fn(async () => {
      events.push("save");
      await pendingSave;
      saveCompleted = true;
    });
    const commons = await import("pagopa-interop-commons");
    const initFileManager = vi.spyOn(commons, "initFileManager");
    const app = await createApp(service, { save });
    const originalEmit = app.response.emit;
    const emit = vi.spyOn(app.response, "emit").mockImplementation(function (
      this: typeof app.response,
      event,
      ...args
    ) {
      // Observe finish before dispatch, independently of listener registration order.
      if (event === "finish") events.push("finish");
      return originalEmit.call(this, event, ...args);
    });
    try {
      const response = await send(app);
      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        results: [
          { fieldId: fields[0].fieldId, detectedCategories: ["EMAIL_ADDRESS"] },
          { fieldId: fields[1].fieldId, detectedCategories: [] },
        ],
      });
      await settledFinish();
      expect(events).toEqual(["finish", "save"]);
      expect(initFileManager).not.toHaveBeenCalled();
      expect(saveCompleted).toBe(false);
      expect(save).toHaveBeenCalledExactlyOnceWith({
        correlationId,
        fields: [
          { text: "sample@example.com", detectedCategories: ["EMAIL_ADDRESS"] },
        ],
      });
    } finally {
      release();
      await settledFinish();
      emit.mockRestore();
      initFileManager.mockRestore();
    }
  });

  it("does not persist a batch when detection fails for the whole batch", async () => {
    const save = vi.fn(async () => undefined);
    const app = await createApp(
      {
        detect: async () => {
          throw new Error("synthetic text secret");
        },
      },
      { save }
    );
    const response = await send(app);
    await settledFinish();
    expect(response.status).toBe(500);
    expect(save).not.toHaveBeenCalled();
  });

  it("does not persist a batch without detected categories", async () => {
    const save = vi.fn(async () => undefined);
    const app = await createApp(
      {
        detect: async () => ({
          results: fields.map(({ fieldId }) => ({
            fieldId,
            detectedCategories: [],
          })),
        }),
      },
      { save }
    );
    const response = await send(app);
    await settledFinish();
    expect(response.status).toBe(200);
    expect(save).not.toHaveBeenCalled();
  });

  it("contains failures from diagnostic logging after a rejected upload", async () => {
    const save = vi.fn(async () => {
      throw new Error("synthetic S3 failure");
    });
    const detectionEventSink = vi.fn(() => {
      throw new Error("synthetic logger failure");
    });
    const app = await createApp(
      service,
      { save },
      {
        detectionEventSink,
      }
    );
    const response = await send(app);
    await settledFinish();
    expect(response.status).toBe(200);
    expect(save).toHaveBeenCalledTimes(1);
    expect(detectionEventSink).toHaveBeenCalledWith(
      correlationId,
      "STORAGE_FAILED"
    );
  });

  it("rejects an oversized synthetic JSON body before detection or storage", async () => {
    const detect = vi.fn(service.detect);
    const save = vi.fn(async () => undefined);
    const app = await createApp({ detect }, { save });
    const response = await request(app)
      .post("/detect")
      .set("X-Correlation-Id", correlationId)
      .set("Authorization", `Bearer ${token}`)
      .send({ fields: [{ fieldId: "large", text: "x".repeat(150_000) }] });
    await settledFinish();
    expect(response.status).toBe(413);
    expect(detect).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it("stops a disconnected NLP batch, retaining its slot until the active field settles", async () => {
    let releaseDetection: () => void = () => undefined;
    let signalDetection: () => void = () => undefined;
    const enteredDetection = new Promise<void>((resolve) => {
      signalDetection = resolve;
    });
    const blockedDetection = new Promise<void>((resolve) => {
      releaseDetection = resolve;
    });
    const save = vi.fn(async () => undefined);
    const nlpFields = [
      { fieldId: "name", text: "Ada" },
      { fieldId: "later", text: "Testo neutro" },
    ];
    const analyzeText = vi.fn(async () => {
      signalDetection();
      await blockedDetection;
      return [{ label: "PERSON_NAME" as const, start: 0, end: 3 }];
    });
    const detectionEventSink = vi.fn();
    const app = await createApp(
      detectionServiceBuilder({ analyzeText }),
      { save },
      { detectionEventSink }
    );
    let signalServerClose: () => void = () => undefined;
    const serverClosed = new Promise<void>((resolve) => {
      signalServerClose = resolve;
    });
    const server = createServer((req, res) => {
      res.once("close", signalServerClose);
      app(req, res);
    });
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("No test port");
    try {
      const body = JSON.stringify({ fields: nlpFields });
      const outgoing = httpRequest({
        host: "127.0.0.1",
        port: address.port,
        method: "POST",
        path: "/detect",
        headers: {
          "X-Correlation-Id": correlationId,
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      });
      outgoing.on("error", () => undefined);
      outgoing.end(body);
      await enteredDetection;
      outgoing.destroy();
      await serverClosed;
      const next = () =>
        request(app)
          .post("/detect")
          .set("X-Correlation-Id", correlationId)
          .set("Authorization", `Bearer ${token}`)
          .send({ fields: [nlpFields[0]] });
      const busy = await next();
      expect(busy.status).toBe(503);
      expect(busy.headers["content-type"]).toMatch(
        /^application\/problem\+json\b/
      );
      expect(busy.body).not.toHaveProperty("results");
      expect(JSON.stringify(busy.body)).not.toContain("Ada");
      expect(detectionEventSink).toHaveBeenCalledWith(
        correlationId,
        "NLP_UNAVAILABLE"
      );
      releaseDetection();
      await settledFinish();
      expect(analyzeText.mock.calls).toEqual([["Ada"]]);
      expect(save).not.toHaveBeenCalled();
      expect((await next()).status).toBe(200);
    } finally {
      releaseDetection();
      server.closeAllConnections();
      server.close();
      await once(server, "close");
    }
  });

  it("starts every upload after finish even when earlier uploads are pending", async () => {
    const completions: Array<() => void> = [];
    const save = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          completions.push(resolve);
        })
    );
    const detectionEventSink = vi.fn();
    const app = await createApp(
      service,
      { save },
      {
        detectionEventSink,
      }
    );
    try {
      const responses = await Promise.all(
        Array.from({ length: 11 }, () => send(app))
      );
      await settledFinish();
      expect(responses.every(({ status }) => status === 200)).toBe(true);
      expect(save).toHaveBeenCalledTimes(11);
      expect(detectionEventSink).not.toHaveBeenCalled();
    } finally {
      completions.forEach((resolve) => resolve());
      await settledFinish();
    }
  });
});
