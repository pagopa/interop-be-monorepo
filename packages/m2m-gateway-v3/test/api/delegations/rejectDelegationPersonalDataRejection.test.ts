import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken, getMockDPoPProof } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { api, mockDelegationService } from "../../vitest.api.setup.js";

const routes = [
  {
    operation: "rejectConsumerDelegation",
    path: "/consumerDelegations",
  },
  {
    operation: "rejectProducerDelegation",
    path: "/producerDelegations",
  },
] as const;

const rejection = (): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Delegation request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "delegation-correlation",
        errors: [
          {
            code: "010-0017",
            detail: "The submitted text contains personal data",
            fieldId: "rejectionReason",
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
  it("returns the rejected field to the client", async () => {
    mockDelegationService[route.operation] = vi
      .fn()
      .mockRejectedValue(rejection());

    const res = await request(api)
      .post(`${appBasePath}${route.path}/${generateId()}/reject`)
      .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .send({ rejectionReason: "Rejection reason" });

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "010-0017",
        detail: `The field "rejectionReason" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
      },
    ]);
  });
});
