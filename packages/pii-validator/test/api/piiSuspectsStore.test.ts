import { once } from "node:events";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import {
  authRole,
  genericLogger,
  initFileManager,
  type FileManager,
  type Logger,
} from "pagopa-interop-commons";
import { generateToken } from "pagopa-interop-commons-test";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PiiSuspects } from "../../src/services/piiSuspects.js";
import { createPiiSuspectsStore } from "../../src/services/piiSuspectsStore.js";
import { logCapture } from "../logCapture.js";

const piiSuspects: PiiSuspects = {
  correlationId: "cid-synthetic",
  fields: [
    { text: "qa@example.test", detectedCategories: ["EMAIL_ADDRESS"] },
    { text: "4111111111111111", detectedCategories: ["CREDIT_CARD"] },
  ],
};

async function startServer(
  handler: (request: IncomingMessage, response: ServerResponse) => void
): Promise<{ server: Server; port: number }> {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("No test port");
  return { server, port: address.port };
}

async function closeServer(server: Server): Promise<void> {
  server.closeAllConnections();
  server.close();
  await once(server, "close");
}

function manager(port: number): FileManager {
  return initFileManager({
    s3CustomServer: true,
    s3ServerHost: "http://127.0.0.1",
    s3ServerPort: port,
    logLevel: "info",
  });
}

function syntheticAwsEnvironment(): void {
  vi.stubEnv("AWS_ACCESS_KEY_ID", "synthetic");
  vi.stubEnv("AWS_SECRET_ACCESS_KEY", "synthetic");
  vi.stubEnv("AWS_REGION", "eu-synthetic-1");
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("detection piiSuspects S3 store", () => {
  it("configures the S3 path with the existing prefix as default", async () => {
    const { PiiValidatorConfig } = await import("../../src/config/config.js");
    const env = { ...process.env, PII_DETECTIONS_S3_PATH: undefined };
    expect(PiiValidatorConfig.parse(env).piiDetectionsS3Path).toBe(
      "detection-samples"
    );
    expect(
      PiiValidatorConfig.parse({
        ...env,
        PII_DETECTIONS_S3_PATH: "custom/nested",
      }).piiDetectionsS3Path
    ).toBe("custom/nested");
    for (const path of ["", "  ", " custom/nested "]) {
      expect(
        PiiValidatorConfig.parse({
          ...env,
          PII_DETECTIONS_S3_PATH: path,
        }).piiDetectionsS3Path
      ).toBe(path);
    }
  });
  it("requires a bucket while preserving its configured string value", async () => {
    const { PiiValidatorConfig } = await import("../../src/config/config.js");
    expect(
      PiiValidatorConfig.safeParse({
        ...process.env,
        PII_DETECTIONS_S3_BUCKET: undefined,
      }).success
    ).toBe(false);
    for (const bucket of ["", "  ", "synthetic-bucket", " synthetic-bucket "]) {
      expect(
        PiiValidatorConfig.parse({
          ...process.env,
          PII_DETECTIONS_S3_BUCKET: bucket,
        }).piiDetectionsS3Bucket
      ).toBe(bucket);
    }
  });

  it("uploads exact JSON with checksum under distinct opaque keys and logs only bucket and key", async () => {
    syntheticAwsEnvironment();
    const uploads: Array<{
      url: string;
      headers: Record<string, string | string[] | undefined>;
      body: string;
    }> = [];
    const { server, port } = await startServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        uploads.push({
          url: incoming.url ?? "",
          headers: incoming.headers,
          body: Buffer.concat(chunks).toString(),
        });
        response.writeHead(200).end();
      });
    });
    const info = vi.fn();
    const error = vi.fn();
    const sdk = vi.spyOn(console, "debug");
    try {
      const store = createPiiSuspectsStore(
        "synthetic-bucket",
        "detection-samples",
        manager(port),
        {
          ...genericLogger,
          info,
          error,
        } satisfies Logger
      );
      await store.save(piiSuspects);
      await store.save(piiSuspects);
      expect(uploads).toHaveLength(2);
      expect(uploads[0].url).not.toBe(uploads[1].url);
      for (const upload of uploads) {
        const path = new URL(upload.url, "http://localhost").pathname;
        expect(path).toMatch(
          /^\/synthetic-bucket\/detection-samples\/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.json$/
        );
        expect(upload.body).toBe(JSON.stringify(piiSuspects));
        expect(upload.headers["x-amz-checksum-sha256"]).toBe(
          (await import("node:crypto"))
            .createHash("sha256")
            .update(Buffer.from(upload.body))
            .digest("base64")
        );
        expect(upload.url).not.toContain(piiSuspects.correlationId);
        expect(upload.url).not.toContain(piiSuspects.fields[0].text);
        expect(info).toHaveBeenCalledWith(
          `Storing file ${path.replace("/synthetic-bucket/", "")} in bucket synthetic-bucket`
        );
      }
      expect(info).toHaveBeenCalledTimes(2);
      expect(JSON.stringify(info.mock.calls)).not.toContain(
        piiSuspects.correlationId
      );
      for (const field of piiSuspects.fields) {
        expect(JSON.stringify(info.mock.calls)).not.toContain(field.text);
      }
      expect(error).not.toHaveBeenCalled();
      expect(sdk).not.toHaveBeenCalled();
    } finally {
      sdk.mockRestore();
      await closeServer(server);
    }
  });

  it("retries a transient 503 using ordinary SDK defaults", async () => {
    syntheticAwsEnvironment();
    let attempts = 0;
    const bodies: string[] = [];
    const { server, port } = await startServer((incoming, response) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        bodies.push(Buffer.concat(chunks).toString());
        attempts++;
        response.writeHead(attempts === 1 ? 503 : 200).end();
      });
    });
    const info = vi.fn();
    const error = vi.fn();
    try {
      await createPiiSuspectsStore(
        "synthetic-bucket",
        "detection-samples",
        manager(port),
        {
          ...genericLogger,
          info,
          error,
        } satisfies Logger
      ).save(piiSuspects);
      expect(attempts).toBeGreaterThan(1);
      expect(bodies.every((body) => body === JSON.stringify(piiSuspects))).toBe(
        true
      );
      expect(info).toHaveBeenCalledTimes(1);
      expect(error).not.toHaveBeenCalled();
    } finally {
      await closeServer(server);
    }
  });

  it.each([200, 403])(
    "suppresses SDK diagnostics in the production bootstrap at service debug level (S3 %s)",
    async (status) => {
      syntheticAwsEnvironment();
      let uploadReceived: () => void = () => undefined;
      const received = new Promise<void>((resolve) => {
        uploadReceived = resolve;
      });
      let releaseUpload: () => void = () => undefined;
      const released = new Promise<void>((resolve) => {
        releaseUpload = resolve;
      });
      let uploadPath = "";
      const { server, port } = await startServer((incoming, response) => {
        uploadPath = incoming.url ?? "";
        incoming.resume();
        incoming.on("end", () => {
          uploadReceived();
          void released.then(() => {
            response.writeHead(status).end("sensitive-sdk-body");
          });
        });
      });
      vi.stubEnv("PII_DETECTIONS_S3_PATH", "custom/nested");
      vi.stubEnv("LOG_LEVEL", "debug");
      vi.stubEnv("S3_CUSTOM_SERVER", "true");
      vi.stubEnv("S3_SERVER_HOST", "http://127.0.0.1");
      vi.stubEnv("S3_SERVER_PORT", String(port));
      vi.resetModules();
      const commons = await import("pagopa-interop-commons");
      const stores = await import("../../src/services/piiSuspectsStore.js");
      const applicationServer = createServer();
      const bootstrap = vi
        .spyOn(commons, "startServer")
        .mockReturnValue(applicationServer);
      const factory = vi.spyOn(stores, "createPiiSuspectsStore");
      const sdkDebug = vi.spyOn(console, "debug");
      const sdkInfo = vi.spyOn(console, "info");
      const sdkWarn = vi.spyOn(console, "warn");
      const sdkError = vi.spyOn(console, "error");
      let pendingSave: Promise<void> | undefined;
      let restoreSave = (): void => undefined;
      try {
        const offset = logCapture.entries.length;
        await import("../../src/index.js");
        expect(bootstrap).toHaveBeenCalledTimes(1);
        expect(factory).toHaveBeenCalledTimes(1);
        const [app] = bootstrap.mock.calls[0];
        const { config } = await import("../../src/config/config.js");
        const result = factory.mock.results[0];
        if (result.type !== "return")
          throw new Error("Store was not constructed");
        const save = vi.spyOn(result.value, "save");
        restoreSave = () => {
          save.mockRestore();
        };
        expect(config.logLevel).toBe("debug");
        const response = await request(app)
          .post("/detect")
          .set(
            "Authorization",
            `Bearer ${generateToken(authRole.INTERNAL_ROLE)}`
          )
          .set("X-Correlation-Id", "11111111-1111-4111-8111-111111111111")
          .send({
            fields: [
              { fieldId: "synthetic", text: piiSuspects.fields[0].text },
            ],
          });
        expect(response.status).toBe(200);
        expect(response.body).toEqual({
          results: [
            { fieldId: "synthetic", detectedCategories: ["EMAIL_ADDRESS"] },
          ],
        });
        await received;
        expect(save).toHaveBeenCalledTimes(1);
        const saved = save.mock.results[0];
        if (saved.type !== "return")
          throw new Error("Save did not return a promise");
        pendingSave = saved.value;
        let saveSettled = false;
        const settled = saved.value.then(
          () => {
            saveSettled = true;
          },
          () => {
            saveSettled = true;
          }
        );
        // The real SDK cannot settle until the held S3 response is released.
        await Promise.resolve();
        expect(saveSettled).toBe(false);
        releaseUpload();
        if (status === 403) {
          await expect(saved.value).rejects.toThrow();
        } else {
          await saved.value;
        }
        await settled;
        expect(saveSettled).toBe(true);
        expect(new URL(uploadPath, "http://localhost").pathname).toMatch(
          /^\/synthetic-pii-detections\/custom\/nested\/[0-9a-f-]{36}\.json$/
        );
        if (status === 403) {
          await vi.waitFor(() => {
            const failures = logCapture.entries
              .slice(offset)
              .filter((line) => line.includes("STORAGE_FAILED"));
            expect(failures).toHaveLength(1);
            expect(failures[0]).toContain(
              "CID=11111111-1111-4111-8111-111111111111"
            );
            expect(failures[0]).toContain('{"code":"STORAGE_FAILED"}');
            expect(failures[0]).not.toMatch(
              /custom\/nested|synthetic-pii-detections/
            );
          });
        } else {
          // Drain the router's success continuation only after the actual save settles.
          await Promise.resolve();
          expect(logCapture.entries.slice(offset).join("\n")).not.toContain(
            "STORAGE_FAILED"
          );
        }
        expect(sdkDebug).not.toHaveBeenCalled();
        expect(sdkInfo).not.toHaveBeenCalled();
        expect(sdkWarn).not.toHaveBeenCalled();
        expect(sdkError).not.toHaveBeenCalled();
        const logs = logCapture.entries.slice(offset).join("\n");
        expect(logs).toMatch(
          /Storing file custom\/nested\/[0-9a-f-]{36}\.json in bucket/
        );
        expect(logs).not.toContain(piiSuspects.fields[0].text);
        expect(logs).not.toContain("sensitive-sdk-body");
        expect(logCapture.entries.join("\n")).not.toContain(
          piiSuspects.fields[0].text
        );
      } finally {
        releaseUpload();
        await pendingSave?.catch(() => undefined);
        restoreSave();
        bootstrap.mockRestore();
        factory.mockRestore();
        applicationServer.close();
        sdkDebug.mockRestore();
        sdkInfo.mockRestore();
        sdkWarn.mockRestore();
        sdkError.mockRestore();
        vi.resetModules();
        await closeServer(server);
      }
    }
  );

  it("fails startup before constructing the app when the bucket is missing", async () => {
    vi.stubEnv("PII_DETECTIONS_S3_BUCKET", undefined);
    vi.resetModules();
    try {
      await expect(import("../../src/app.js")).rejects.toThrow();
    } finally {
      vi.resetModules();
    }
  });
});
