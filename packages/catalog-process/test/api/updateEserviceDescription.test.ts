/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import {
  AuthRole,
  authRole,
  PersonalDataRejection,
  personalDataRejectedApiError,
} from "pagopa-interop-commons";
import {
  generateToken,
  getMockDescriptor,
  getMockEService,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  Descriptor,
  descriptorState,
  EService,
  EServiceId,
  generateId,
  operationForbidden,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import { eServiceToApiEService } from "../../src/model/domain/apiConverter.js";
import {
  eServiceUpdateSameDescriptionConflict,
  eServiceNotFound,
  eserviceWithoutValidDescriptors,
  templateInstanceNotAllowed,
} from "../../src/model/domain/errors.js";
import { api, catalogService } from "../vitest.api.setup.js";

describe("API /eservices/{eServiceId}/description/update authorization test", () => {
  const descriptor: Descriptor = {
    ...getMockDescriptor(),
    state: descriptorState.draft,
  };

  const mockEService: EService = {
    ...getMockEService(),
    descriptors: [descriptor],
  };

  const serviceResponse = getMockWithMetadata(mockEService);
  const apiEservice = catalogApi.EService.parse(
    eServiceToApiEService(mockEService)
  );

  catalogService.updateEServiceDescription = vi
    .fn()
    .mockResolvedValue(serviceResponse);

  const mockEServiceDescriptionUpdateSeed: catalogApi.EServiceDescriptionUpdateSeed =
    {
      description: "New Description",
    };

  const makeRequest = async (
    token: string,
    eServiceId: EServiceId,
    body: catalogApi.EServiceDescriptionUpdateSeed = mockEServiceDescriptionUpdateSeed
  ) =>
    request(api)
      .post(`/eservices/${eServiceId}/description/update`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  it.each([
    { error: personalDataRejectedApiError(), status: 400, code: "0079" },
  ])(
    "returns sanitized prevention Problem $status",
    async ({ error, status, code }) => {
      vi.mocked(catalogService.updateEServiceDescription).mockRejectedValueOnce(
        error
      );
      const res = await makeRequest(
        generateToken(authRole.ADMIN_ROLE),
        mockEService.id
      );
      expect(res.status).toBe(status);
      expect(res.body).toEqual({
        type: "about:blank",
        status,
        title: error.title,
        detail: error.detail,
        correlationId: res.headers["x-correlation-id"],
        errors: [{ code: `001-${code}`, detail: error.detail }],
      });
      expect(JSON.stringify(res.body)).not.toContain(
        mockEServiceDescriptionUpdateSeed.description
      );
    }
  );

  it("returns generic 500 for an ordinary service failure", async () => {
    vi.mocked(catalogService.updateEServiceDescription).mockRejectedValueOnce(
      new Error("ordinary failure")
    );
    const res = await makeRequest(
      generateToken(authRole.ADMIN_ROLE),
      mockEService.id
    );
    expect(res.status).toBe(500);
    expect(catalogApi.Problem.parse(res.body)).toMatchObject({
      status: 500,
      errors: [{ code: "001-9991", detail: "Unexpected error" }],
    });
    expect(JSON.stringify(res.body)).not.toContain("ordinary failure");
  });

  it("copies every rejection violation without retaining private properties", () => {
    const rejection: {
      violations: Array<
        PersonalDataRejection["violations"][number] & { text?: string }
      >;
    } = {
      violations: [
        {
          fieldId: "description",
          detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
          text: "private-sentinel",
        },
        { fieldId: "anotherField", detectedCategories: ["IT_VAT_CODE"] },
      ],
    };
    const error = personalDataRejectedApiError(rejection);
    expect(error.errors).toEqual(
      rejection.violations.map(({ fieldId, detectedCategories }) => ({
        code: "personalDataRejected",
        detail: "The submitted text contains personal data",
        fieldId,
        detectedCategories,
      }))
    );
    rejection.violations[0].detectedCategories.push("CREDIT_CARD");
    rejection.violations[0].fieldId = "mutated";
    expect(error.errors[0]).toEqual({
      code: "personalDataRejected",
      detail: "The submitted text contains personal data",
      fieldId: "description",
      detectedCategories: ["EMAIL_ADDRESS", "IT_FISCAL_CODE"],
    });
    expect(JSON.stringify(error)).not.toContain("private-sentinel");
  });

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token, mockEService.id);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(apiEservice);
      expect(res.headers["x-metadata-version"]).toEqual(
        serviceResponse.metadata.version.toString()
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(token, mockEService.id);

    expect(res.status).toBe(403);
  });

  it.each([
    {
      error: eserviceWithoutValidDescriptors(mockEService.id),
      expectedStatus: 409,
    },
    {
      error: eServiceNotFound(mockEService.id),
      expectedStatus: 404,
    },
    {
      error: operationForbidden,
      expectedStatus: 403,
    },
    {
      error: templateInstanceNotAllowed(
        mockEService.id,
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        mockEService.templateId!
      ),
      expectedStatus: 400,
    },
    {
      error: eServiceUpdateSameDescriptionConflict(mockEService.id),
      expectedStatus: 409,
    },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      catalogService.updateEServiceDescription = vi
        .fn()
        .mockRejectedValue(error);

      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token, mockEService.id);

      expect(res.status).toBe(expectedStatus);
    }
  );

  it.each([
    [{}, mockEService.id],
    [{ description: 123 }, mockEService.id],
    [{ ...mockEServiceDescriptionUpdateSeed }, "invalidId"],
  ])(
    "Should return 400 if passed invalid params: %s (eserviceId: %s)",
    async (body, eServiceId) => {
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        eServiceId as EServiceId,
        body as catalogApi.EServiceDescriptionUpdateSeed
      );

      expect(res.status).toBe(400);
    }
  );
});
