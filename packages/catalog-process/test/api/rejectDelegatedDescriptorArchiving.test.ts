/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import {
  AuthRole,
  authRole,
  personalDataRejectedApiError,
} from "pagopa-interop-commons";
import {
  generateToken,
  getMockDescriptorArchiving,
  getMockEService,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  Descriptor,
  DescriptorId,
  EService,
  EServiceId,
  generateId,
  operationForbidden,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import {
  eServiceToApiEService,
  descriptorToApiDescriptor,
} from "../../src/model/domain/apiConverter.js";
import {
  delegatedArchiveRequestForIncorrectDelegateProducer,
  delegatedArchivingRequestNotActive,
  eServiceDescriptorNotFound,
  eServiceNotFound,
  noActiveDelegationFound,
  noDelegatedArchivingRequestFound,
} from "../../src/model/domain/errors.js";
import { api, catalogService } from "../vitest.api.setup.js";

describe("API /eservices/${eServiceId}/descriptors/${descriptorId}/rejectDelegatedArchiving authorization test", () => {
  const descriptor: Descriptor = {
    ...getMockDescriptorArchiving(),
    version: "1",
  };

  const mockEService: EService = {
    ...getMockEService(),
    descriptors: [descriptor],
  };

  const apiDescriptor = catalogApi.EServiceDescriptor.parse(
    descriptorToApiDescriptor(descriptor)
  );

  const mockApiEservice = eServiceToApiEService(mockEService);
  mockApiEservice.descriptors = [apiDescriptor];

  const mockEserviceWithMetadata = getMockWithMetadata(mockEService);

  catalogService.rejectDelegatedDescriptorArchiving = vi
    .fn()
    .mockResolvedValue(mockEserviceWithMetadata);

  const makeRequest = async (
    token: string,
    eServiceId: EServiceId,
    descriptorId: DescriptorId,
    body: catalogApi.RejectDelegatedDescriptorArchivingSeed
  ) =>
    request(api)
      .post(
        `/eservices/${eServiceId}/descriptors/${descriptorId}/rejectDelegatedArchiving`
      )
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  const rejectSeed: catalogApi.RejectDelegatedDescriptorArchivingSeed = {
    rejectionReason: "Not now",
  };

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(
        token,
        mockEService.id,
        descriptor.id,
        rejectSeed
      );

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockApiEservice);
      expect(res.headers["x-metadata-version"]).toBe(
        mockEserviceWithMetadata.metadata.version.toString()
      );
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const token = generateToken(role);
    const res = await makeRequest(
      token,
      mockEService.id,
      descriptor.id,
      rejectSeed
    );

    expect(res.status).toBe(403);
  });

  it.each([
    {
      error: eServiceNotFound(mockEService.id),
      expectedStatus: 404,
    },
    {
      error: eServiceDescriptorNotFound(mockEService.id, descriptor.id),
      expectedStatus: 404,
    },
    {
      error: operationForbidden,
      expectedStatus: 403,
    },
    {
      error: noDelegatedArchivingRequestFound(mockEService.id, descriptor.id),
      expectedStatus: 400,
    },
    {
      error: delegatedArchivingRequestNotActive(mockEService.id, descriptor.id),
      expectedStatus: 409,
    },
    {
      error: noActiveDelegationFound(mockEService.id),
      expectedStatus: 404,
    },
    {
      error: delegatedArchiveRequestForIncorrectDelegateProducer(
        mockEService.id,
        descriptor.id
      ),
      expectedStatus: 403,
    },
    {
      error: personalDataRejectedApiError(),
      expectedStatus: 400,
    },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      catalogService.rejectDelegatedDescriptorArchiving = vi
        .fn()
        .mockRejectedValue(error);

      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        mockEService.id,
        descriptor.id,
        rejectSeed
      );

      expect(res.status).toBe(expectedStatus);
    }
  );

  it.each([
    {
      eServiceId: "invalidId",
      descriptorId: descriptor.id,
      body: rejectSeed,
    },
    {
      eServiceId: mockEService.id,
      descriptorId: "invalidId",
      body: rejectSeed,
    },
    { eServiceId: mockEService.id, descriptorId: descriptor.id, body: {} },
    {
      eServiceId: mockEService.id,
      descriptorId: descriptor.id,
      body: { rejectionReason: "" },
    },
  ])(
    "Should return 400 if passed invalid params: %s",
    async ({ eServiceId, descriptorId, body }) => {
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        eServiceId as EServiceId,
        descriptorId as DescriptorId,
        body as catalogApi.RejectDelegatedDescriptorArchivingSeed
      );

      expect(res.status).toBe(400);
    }
  );
});
