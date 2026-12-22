import { AxiosError, AxiosHeaders } from "axios";
import { m2mGatewayApiV3 } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockDPoPProof,
  getMockedApiEservice,
  getMockValidRiskAnalysis,
} from "pagopa-interop-commons-test";
import { generateId, tenantKind } from "pagopa-interop-models";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { buildRiskAnalysisSeed } from "../../mockUtils.js";
import { addMultipartFileToSupertestRequest } from "../../multipartTestUtils.js";
import { api, mockEserviceService } from "../../vitest.api.setup.js";

const eservice = getMockedApiEservice();
const eserviceId = generateId();
const descriptorPath = `/eservices/${eserviceId}/descriptors/${generateId()}`;
const descriptorSeed = {
  audience: ["audience"],
  voucherLifespan: 1000,
  dailyCallsPerConsumer: 100,
  dailyCallsTotal: 100,
  agreementApprovalPolicy: "AUTOMATIC" as const,
};
const createSeed: m2mGatewayApiV3.EServiceSeed = {
  name: eservice.name,
  description: eservice.description,
  technology: eservice.technology,
  mode: eservice.mode,
  descriptor: { ...descriptorSeed, description: "Version description" },
};

const routes = [
  {
    operation: "createEService",
    method: "post",
    path: "/eservices",
    body: createSeed,
    fieldId: "descriptor.description",
  },
  {
    operation: "createDescriptor",
    method: "post",
    path: `/eservices/${eserviceId}/descriptors`,
    body: { ...descriptorSeed, description: "Version description" },
    fieldId: "description",
  },
  {
    operation: "updateDraftEServiceDescriptor",
    method: "patch",
    path: descriptorPath,
    body: { description: "Version description" },
    fieldId: "description",
  },
  {
    operation: "createEServiceRiskAnalysis",
    method: "post",
    path: `/eservices/${eserviceId}/riskAnalyses`,
    body: buildRiskAnalysisSeed(getMockValidRiskAnalysis(tenantKind.PA)),
    fieldId: "riskAnalysisForm.answers.institutionalPurpose",
  },
  {
    operation: "rejectDelegatedEServiceDescriptor",
    method: "post",
    path: `${descriptorPath}/reject`,
    body: { rejectionReason: "Rejection reason" },
    fieldId: "rejectionReason",
  },
  {
    operation: "scheduleArchiveEService",
    method: "post",
    path: `/eservices/${eserviceId}/scheduleArchive`,
    body: { archivingReason: "Archiving reason", gracePeriodDays: 60 },
    fieldId: "archivingReason",
  },
  {
    operation: "submitDelegatedEServiceArchiving",
    method: "post",
    path: `/eservices/${eserviceId}/submitDelegatedArchiving`,
    body: { archivingReason: "Archiving reason", gracePeriodDays: 60 },
    fieldId: "archivingReason",
  },
  {
    operation: "rejectDelegatedEServiceArchiving",
    method: "post",
    path: `/eservices/${eserviceId}/rejectDelegatedArchiving`,
    body: { rejectionReason: "Rejection reason" },
    fieldId: "rejectionReason",
  },
  {
    operation: "rejectDelegatedDescriptorArchiving",
    method: "post",
    path: `${descriptorPath}/rejectDelegatedArchiving`,
    body: { rejectionReason: "Rejection reason" },
    fieldId: "rejectionReason",
  },
] as const;

const rejection = (fieldId: string): AxiosError => {
  const config = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Catalog request failed",
    undefined,
    config,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "catalog-correlation",
        errors: [
          {
            code: "001-0079",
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

// Real router/auth/parser with a mocked service, not a Catalog transport test.
describe.each(routes)("$operation personal data rejection", (route) => {
  it("returns the rejected field to the client", async () => {
    mockEserviceService[route.operation] = vi
      .fn()
      .mockRejectedValue(rejection(route.fieldId));
    const url = `${appBasePath}${route.path}`;
    const res = await (
      route.method === "post" ? request(api).post(url) : request(api).patch(url)
    )
      .set("Authorization", `DPoP ${generateToken(authRole.M2M_ADMIN_ROLE)}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS)
      .send(route.body);

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "001-0079",
        detail: `The field "${route.fieldId}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
      },
    ]);
  });
});

const uploads = [
  {
    operation: "uploadEServiceDescriptorDocument",
    path: `${descriptorPath}/documents`,
  },
  {
    operation: "uploadEServiceDescriptorInterface",
    path: `${descriptorPath}/interface`,
  },
  {
    operation: "uploadEServiceDescriptorAsyncExchangeCallbackInterface",
    path: `${descriptorPath}/asyncExchangeCallbackInterface`,
  },
] as const;

describe.each(uploads)("$operation personal data rejection", (upload) => {
  it.each([
    { fieldId: "prettyName", publicField: "prettyName" },
    { fieldId: "fileName", publicField: "file" },
  ])("returns the rejected $publicField", async ({ fieldId, publicField }) => {
    mockEserviceService[upload.operation] = vi
      .fn()
      .mockRejectedValue(rejection(fieldId));
    const token = generateToken(authRole.M2M_ADMIN_ROLE);

    const req = request(api)
      .post(`${appBasePath}${upload.path}`)
      .set("Authorization", `DPoP ${token}`)
      .set("DPoP", (await getMockDPoPProof()).dpopProofJWS);
    const res = await addMultipartFileToSupertestRequest(req, {
      fileContent: Buffer.from("content"),
      filename: "service-manual.pdf",
      contentType: "application/pdf",
      prettyName: "Service manual",
    });

    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      {
        code: "001-0079",
        detail: `The field "${publicField}" contains personal data: EMAIL_ADDRESS. Edit the text and try again.`,
      },
    ]);
  });
});
