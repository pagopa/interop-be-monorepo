import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken, getMockDPoPProof } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockProducerKeychainService } from "../../vitest.api.setup.js";

const rejection = (): AxiosError => {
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
            fieldId: "name",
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
describe("createProducerKeychainKey personal data rejection", () => {
  it("returns the rejected name to the client", async () => {
    mockProducerKeychainService.createProducerKeychainKey = vi
      .fn()
      .mockRejectedValue(rejection());

    const res = await request(api)
      .post(`${appBasePath}/producerKeychains/${generateId()}/keys`)
      .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .send({ name: "Billing signing key", use: "SIG", key: "key", alg: "" });

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "006-0041",
        detail:
          'The field "name" contains personal data: EMAIL_ADDRESS. Edit the text and try again.',
      },
    ]);
  });
});
