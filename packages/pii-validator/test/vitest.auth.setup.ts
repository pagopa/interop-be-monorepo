import { S3Client } from "@aws-sdk/client-s3";
import { NextFunction, Request, Response } from "express";
import { vi } from "vitest";

import "./vitest.logCapture.setup.js";

// Authentication tests must not perform real AWS requests.
vi.spyOn(S3Client.prototype, "send").mockResolvedValue({} as never);

vi.mock("pagopa-interop-application-audit", async () => ({
  applicationAuditBeginMiddleware: vi.fn(
    async () => (_req: Request, _res: Response, next: NextFunction) => next()
  ),
  applicationAuditEndMiddleware: vi.fn(
    async () => (_req: Request, _res: Response, next: NextFunction) => next()
  ),
}));
