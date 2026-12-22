import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken, getMockDPoPProof } from "pagopa-interop-commons-test";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockAttributeService } from "../../vitest.api.setup.js";

const seed = {
  name: "Registered provider",
  description: "The party is a registered provider",
};

const routes = [
  {
    operation: "createCertifiedAttribute",
    path: "certifiedAttributes",
    body: { ...seed, code: "registered-provider" },
  },
  {
    operation: "createCertifiedDiscreteAttribute",
    path: "certifiedDiscreteAttributes",
    body: { ...seed, code: "registered-provider" },
  },
  {
    operation: "createVerifiedAttribute",
    path: "verifiedAttributes",
    body: seed,
  },
  {
    operation: "createDeclaredAttribute",
    path: "declaredAttributes",
    body: seed,
  },
] as const;

const rejection = (fieldId: string): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Attribute request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "attribute-correlation",
        errors: [
          {
            code: "003-0006",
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
      mockAttributeService[route.operation] = vi
        .fn()
        .mockRejectedValue(rejection(fieldId));

      const res = await request(api)
        .post(`${appBasePath}/${route.path}`)
        .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
        .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
        .send(route.body);

      expect(res.status).toBe(400);
      expect(res.body.errors).toEqual([
        {
          code: "003-0006",
          detail: `The field "${fieldId}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
        },
      ]);
    }
  );
});
