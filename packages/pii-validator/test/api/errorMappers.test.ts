import { constants } from "http2";
import { unauthorizedError } from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { detectionErrorMapper } from "../../src/utilities/errorMappers.js";

describe("detectionErrorMapper", () => {
  it("maps unauthorized errors explicitly to 403", () => {
    expect(detectionErrorMapper(unauthorizedError("Forbidden"))).toBe(
      constants.HTTP_STATUS_FORBIDDEN
    );
  });
});
