/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockDescriptor,
  getMockEService,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import { EService, generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import { eServiceToApiEService } from "../../src/model/domain/apiConverter.js";
import {
  eServiceNameDuplicateForProducer,
  personalDataRejected,
  eserviceTemplateNameConflict,
  inconsistentDailyCalls,
  invalidDelegationFlags,
  originNotCompliant,
} from "../../src/model/domain/errors.js";
import { api, catalogService } from "../vitest.api.setup.js";

describe("API /eservices authorization test", () => {
  const mockEService: EService = {
    ...getMockEService(),
    descriptors: [getMockDescriptor()],
  };

  const serviceResponse = getMockWithMetadata(mockEService);

  const apiEservice: catalogApi.EService = catalogApi.EService.parse(
    eServiceToApiEService(mockEService)
  );

  const eserviceSeed: catalogApi.EServiceSeed = {
    name: apiEservice.name,
    description: apiEservice.description,
    technology: "REST",
    mode: "RECEIVE",
    descriptor: {
      audience: apiEservice.descriptors[0].audience,
      voucherLifespan: apiEservice.descriptors[0].voucherLifespan,
      dailyCallsPerConsumer: apiEservice.descriptors[0].dailyCallsPerConsumer,
      dailyCallsTotal: apiEservice.descriptors[0].dailyCallsTotal,
      agreementApprovalPolicy:
        apiEservice.descriptors[0].agreementApprovalPolicy,
    },
  };

  catalogService.createEService = vi.fn().mockResolvedValue(serviceResponse);

  const makeRequest = async (
    token: string,
    body: catalogApi.EServiceSeed = eserviceSeed
  ) =>
    request(api)
      .post("/eservices")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 201 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token);

      expect(res.status).toBe(201);
      expect(res.body).toEqual(apiEservice);
      expect(res.headers["x-metadata-version"]).toBe(
        serviceResponse.metadata.version.toString()
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(token);

    expect(res.status).toBe(403);
  });

  it("maps personal data rejection to public 400 / 001-0079", async () => {
    catalogService.createEService = vi
      .fn()
      .mockRejectedValueOnce(personalDataRejected());
    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));
    expect(res.status).toBe(400);
    expect(res.body.errors).toEqual([
      expect.objectContaining({
        code: "001-0079",
        detail: "The submitted text contains personal data",
      }),
    ]);
  });

  it.each([
    {
      error: eServiceNameDuplicateForProducer(
        mockEService.name,
        mockEService.producerId
      ),
      expectedStatus: 409,
    },
    {
      error: eserviceTemplateNameConflict(mockEService.id),
      expectedStatus: 409,
    },
    {
      error: originNotCompliant("Not compliant origin"),
      expectedStatus: 403,
    },
    {
      error: invalidDelegationFlags(false, true),
      expectedStatus: 400,
    },
    {
      error: inconsistentDailyCalls(),
      expectedStatus: 400,
    },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      catalogService.createEService = vi.fn().mockRejectedValue(error);

      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token);
      expect(res.status).toBe(expectedStatus);
    }
  );

  it.each([
    {},
    { ...eserviceSeed, invalidParam: "invalidValue" },
    { ...eserviceSeed, name: 1 },
    { ...eserviceSeed, description: 2 },
    { ...eserviceSeed, technology: "INVALID_TECH" },
    { ...eserviceSeed, mode: "INVALID_MODE" },
    { ...eserviceSeed, name: undefined },
    { ...eserviceSeed, descriptor: undefined },
    {
      ...eserviceSeed,
      descriptor: {
        ...eserviceSeed.descriptor,
        audience: undefined,
      },
    },
    {
      ...eserviceSeed,
      descriptor: {
        ...eserviceSeed.descriptor,
        voucherLifespan: "not-a-number",
      },
    },
    {
      ...eserviceSeed,
      descriptor: {
        ...eserviceSeed.descriptor,
        dailyCallsPerConsumer: "not-a-number",
      },
    },
    {
      ...eserviceSeed,
      descriptor: {
        ...eserviceSeed.descriptor,
        dailyCallsTotal: "not-a-number",
      },
    },
    {
      ...eserviceSeed,
      descriptor: {
        ...eserviceSeed.descriptor,
        agreementApprovalPolicy: "INVALID_POLICY",
      },
    },
  ])("Should return 400 if passed invalid params: %s", async (body) => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, body as catalogApi.EServiceSeed);

    expect(res.status).toBe(400);
  });

  // PIN-9436: the trimMiddleware trims string inputs before validation, so a
  // name made only of whitespace becomes empty and fails the minLength check.
  it.each(["     ", "\t\n  ", "                                "])(
    "Should return 400 when name is only whitespace: %j",
    async (name) => {
      catalogService.createEService = vi
        .fn()
        .mockResolvedValue(serviceResponse);

      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token, {
        ...eserviceSeed,
        name,
      } as catalogApi.EServiceSeed);

      expect(res.status).toBe(400);
    }
  );

  it("Should trim leading/trailing whitespace from string inputs before handling the request", async () => {
    const createEServiceMock = vi.fn().mockResolvedValue(serviceResponse);
    catalogService.createEService = createEServiceMock;

    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, {
      ...eserviceSeed,
      name: `  ${eserviceSeed.name}  `,
      description: `  ${eserviceSeed.description}  `,
    });

    expect(res.status).toBe(201);
    expect(createEServiceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        name: eserviceSeed.name,
        description: eserviceSeed.description,
      }),
      expect.anything()
    );
  });
});
