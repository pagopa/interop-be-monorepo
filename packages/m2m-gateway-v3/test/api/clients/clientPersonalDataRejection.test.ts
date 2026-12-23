import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken, getMockDPoPProof } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockClientService } from "../../vitest.api.setup.js";

const seed = {
  name: "Billing integration",
  description: "Client used by the billing service",
};

const routes = [
  {
    operation: "createClient",
    send: () => request(api).post(`${appBasePath}/clients`),
    body: { ...seed, members: [] },
  },
  {
    operation: "updateClient",
    send: () => request(api).patch(`${appBasePath}/clients/${generateId()}`),
    body: seed,
  },
] as const;

const rejection = (fieldId: string): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Authorization request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "authorization-correlation",
        errors: [
          {
            code: "006-0041",
            detail: "The submitted text contains personal data",
            fieldId,
            detectedCategories: ["EMAIL_ADDRESS"],
          },
        ],
      },
      status: 400,
      statusText: "Failure",
      headers: {},
      config,
    }
  );
};

// Real router/auth/parser with a mocked service, not a transport test.
describe.each(routes)("$operation personal data rejection", (route) => {
  it.each(["name", "description"])(
    "returns the rejected %s to the client",
    async (fieldId) => {
      mockClientService[route.operation] = vi
        .fn()
        .mockRejectedValue(rejection(fieldId));

      const res = await route
        .send()
        .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
        .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
        .send(route.body);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([
        {
          code: "006-0041",
          detail: `The field "${fieldId}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
        },
      ]);
    }
  );
});
