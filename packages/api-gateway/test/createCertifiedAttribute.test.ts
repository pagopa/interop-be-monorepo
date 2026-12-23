import { AxiosError, AxiosHeaders } from "axios";
import {
  apiGatewayApi,
  attributeRegistryApi,
} from "pagopa-interop-api-clients";
import { genericLogger, WithLogger } from "pagopa-interop-commons";
import { getMockContext } from "pagopa-interop-commons-test";
import { CorrelationId, generateId, serviceName } from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { makeApiProblem } from "../src/models/errors.js";
import { attributeServiceBuilder } from "../src/services/attributeService.js";
import { ApiGatewayAppContext } from "../src/utilities/context.js";
import { createCertifiedAttributeErrorMapper } from "../src/utilities/errorMappers.js";

const sentinel = "attribute-private-sentinel";
const attributeSeed: apiGatewayApi.AttributeSeed = {
  code: "attribute-code",
  name: `Name ${sentinel}`,
  description: `Description ${sentinel}`,
};

const processError = (
  status: number,
  errors: Array<Record<string, unknown>>
): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Attribute request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status,
        title: "Attribute request failed",
        detail: `Attribute request failed for ${sentinel}`,
        correlationId: "attribute-correlation",
        errors,
      },
      status,
      statusText: "Failure",
      headers: {},
      config,
    }
  );
};

type Problem = ReturnType<typeof makeApiProblem>;

const captureLogs = (): (() => string) => {
  const spies = [
    vi.spyOn(genericLogger, "info").mockReturnThis(),
    vi.spyOn(genericLogger, "warn").mockReturnThis(),
    vi.spyOn(genericLogger, "error").mockReturnThis(),
  ];
  return () => {
    const calls = spies.flatMap((spy) => spy.mock.calls);
    return calls.map(([message]) => String(message)).join("\n");
  };
};

// The service and the router error mapper as used by POST /attributes.
describe("createCertifiedAttribute", () => {
  const createCertifiedAttribute = vi.fn();
  const attributeProcessClient = {
    createCertifiedAttribute,
  } as unknown as attributeRegistryApi.AttributeProcessClient;
  const attributeService = attributeServiceBuilder(attributeProcessClient);
  const ctx: WithLogger<ApiGatewayAppContext> = {
    ...getMockContext({ serviceName: serviceName.API_GATEWAY }),
    headers: {
      "X-Correlation-Id": generateId<CorrelationId>(),
      Authorization: undefined,
      "X-Forwarded-For": undefined,
    },
  };

  const createAttribute = async (): Promise<Problem> => {
    try {
      await attributeService.createCertifiedAttribute(ctx, attributeSeed);
    } catch (error) {
      return makeApiProblem(error, createCertifiedAttributeErrorMapper, ctx);
    }
    throw new Error("Expected the attribute creation to fail");
  };

  beforeEach(() => {
    createCertifiedAttribute.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("returns a 400 without the submitted text when the process rejects personal data", async () => {
    createCertifiedAttribute.mockRejectedValue(
      processError(400, [
        {
          code: "003-0006",
          detail: "The submitted text contains personal data",
          fieldId: "name",
          detectedCategories: ["EMAIL_ADDRESS"],
        },
      ])
    );
    const logs = captureLogs();

    const problem = await createAttribute();

    expect(problem).toEqual({
      type: "about:blank",
      title: "Personal data rejected",
      status: 400,
      detail: "The submitted text contains personal data",
      correlationId: ctx.correlationId,
      errors: [
        {
          code: "009-0020",
          detail:
            'The field "name" contains personal data: EMAIL_ADDRESS. Edit the text and try again.',
        },
      ],
    });
    expect(JSON.stringify(problem)).not.toContain(sentinel);
    expect(logs()).not.toContain(sentinel);
  });

  it("keeps the 409 status and code without the submitted name and code", async () => {
    createCertifiedAttribute.mockRejectedValue(
      processError(409, [
        { code: "003-0002", detail: `Attribute ${sentinel} already exists` },
      ])
    );
    const logs = captureLogs();

    const problem = await createAttribute();

    expect(problem).toEqual({
      type: "about:blank",
      title: "Attribute already exists",
      status: 409,
      detail: "Attribute already exists",
      correlationId: ctx.correlationId,
      errors: [{ code: "009-0011", detail: "Attribute already exists" }],
    });
    expect(logs()).not.toContain(sentinel);
  });

  it("still returns a generic 500 for other process errors", async () => {
    createCertifiedAttribute.mockRejectedValue(
      processError(400, [
        { code: "003-0003", detail: `Origin of ${sentinel} not compliant` },
      ])
    );
    const logs = captureLogs();

    const problem = await createAttribute();

    expect(problem).toMatchObject({
      status: 500,
      errors: [{ code: "009-9991" }],
    });
    expect(JSON.stringify(problem)).not.toContain(sentinel);
    expect(logs()).not.toContain(sentinel);
  });
});
