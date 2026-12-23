import { AxiosError, AxiosHeaders } from "axios";
import { authRole } from "pagopa-interop-commons";
import { generateToken, getMockDPoPProof } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { addMultipartFileToSupertestRequest } from "../../multipartTestUtils.js";
import { api, mockAgreementService } from "../../vitest.api.setup.js";

const routes = [
  {
    operation: "submitAgreement",
    action: "submit",
    fieldId: "consumerNotes",
    body: { consumerNotes: "Notes for the producer" },
  },
  {
    operation: "rejectAgreement",
    action: "reject",
    fieldId: "reason",
    body: { reason: "The consumer does not meet the requirements" },
  },
] as const;

const rejection = (fieldId: string): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Agreement request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "agreement-correlation",
        errors: [
          {
            code: "002-0032",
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
  it("returns the rejected field to the client", async () => {
    mockAgreementService[route.operation] = vi
      .fn()
      .mockRejectedValue(rejection(route.fieldId));

    const res = await request(api)
      .post(`${appBasePath}/agreements/${generateId()}/${route.action}`)
      .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .send(route.body);

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "002-0032",
        detail: `The field "${route.fieldId}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
      },
    ]);
  });
});

describe("uploadAgreementConsumerDocument personal data rejection", () => {
  it.each([
    { fieldId: "prettyName", publicField: "prettyName" },
    { fieldId: "name", publicField: "file" },
  ])("returns the rejected $publicField", async ({ fieldId, publicField }) => {
    mockAgreementService.uploadAgreementConsumerDocument = vi
      .fn()
      .mockRejectedValue(rejection(fieldId));
    const token = generateToken(authRole.M2M_ADMIN_ROLE);

    const req = request(api)
      .post(`${appBasePath}/agreements/${generateId()}/consumerDocuments`)
      .set("Authorization", `DPoP ${token}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS);
    const res = await addMultipartFileToSupertestRequest(req, {
      fileContent: Buffer.from("content"),
      filename: "registration-certificate.pdf",
      contentType: "application/pdf",
      prettyName: "Registration certificate",
    });

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "002-0032",
        detail: `The field "${publicField}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
      },
    ]);
  });
});
