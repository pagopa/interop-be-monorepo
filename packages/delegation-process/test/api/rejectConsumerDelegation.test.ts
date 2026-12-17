/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { delegationApi } from "pagopa-interop-api-clients";
import {
  AuthRole,
  authRole,
  personalDataRejectedApiError,
} from "pagopa-interop-commons";
import {
  generateToken,
  getMockDelegation,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  Delegation,
  DelegationId,
  delegationKind,
  generateId,
  TenantId,
} from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { delegationToApiDelegation } from "../../src/model/domain/apiConverter.js";
import {
  delegationNotFound,
  incorrectState,
  operationRestrictedToDelegate,
} from "../../src/model/domain/errors.js";
import { api, delegationService } from "../vitest.api.setup.js";

describe("API POST /consumer/delegations/:delegationId/reject test", () => {
  const mockDelegation: Delegation = getMockDelegation({
    kind: delegationKind.delegatedConsumer,
  });
  const defaultBody: delegationApi.RejectDelegationPayload = {
    rejectionReason: "reason",
  };

  const serviceResponse = getMockWithMetadata(mockDelegation);
  const apiDelegation = delegationApi.Delegation.parse(
    delegationToApiDelegation(mockDelegation)
  );
  beforeEach(() => {
    delegationService.rejectConsumerDelegation = vi
      .fn()
      .mockResolvedValue(serviceResponse);
  });

  const makeRequest = async (
    token: string,
    delegationId: DelegationId = mockDelegation.id,
    body: delegationApi.RejectDelegationPayload = defaultBody
  ) =>
    request(api)
      .post(`/consumer/delegations/${delegationId}/reject`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .send(body);

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.M2M_ADMIN_ROLE,
  ];

  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(apiDelegation);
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

  it.each([
    {
      error: operationRestrictedToDelegate(
        generateId<TenantId>(),
        mockDelegation.id
      ),
      expectedStatus: 403,
    },
    {
      error: delegationNotFound(mockDelegation.id),
      expectedStatus: 404,
    },
    {
      error: incorrectState(
        mockDelegation.id,
        "Rejected",
        "WaitingForApproval"
      ),
      expectedStatus: 409,
    },
    {
      error: personalDataRejectedApiError(),
      expectedStatus: 400,
    },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      delegationService.rejectConsumerDelegation = vi
        .fn()
        .mockRejectedValue(error);
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token);
      expect(res.status).toBe(expectedStatus);
    }
  );

  it.each([
    { delegationId: "invalid" as DelegationId },
    { body: {} },
    { body: { rejectionReason: 1 } },
    { body: { rejectionReason: "a".repeat(251) } },
    { body: { ...defaultBody, extraField: 1 } },
    { body: { ...defaultBody, rejectionReason: "" } },
  ])(
    "Should return 400 if passed invalid data: %s",
    async ({ delegationId, body }) => {
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(
        token,
        delegationId,
        body as delegationApi.RejectDelegationPayload
      );
      expect(res.status).toBe(400);
    }
  );
});
