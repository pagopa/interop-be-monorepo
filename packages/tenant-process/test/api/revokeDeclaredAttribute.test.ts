/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { tenantApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockTenant,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  AttributeId,
  generateId,
  operationForbidden,
  Tenant,
  TenantId,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi } from "vitest";

import { toApiTenant } from "../../src/model/domain/apiConverter.js";
import {
  attributeNotFound,
  tenantNotFound,
  tenantContactRequiresEventsV3,
  tenantLegacyMailsNotMigrated,
} from "../../src/model/domain/errors.js";
import { api, tenantService } from "../vitest.api.setup.js";

describe("API DELETE /tenants/{tenantId}/attributes/declared/{attributeId} test", () => {
  const tenant: Tenant = getMockTenant();

  const apiResponse = tenantApi.Tenant.parse(toApiTenant(tenant));

  const serviceResponse = getMockWithMetadata(tenant);
  tenantService.revokeDeclaredAttribute = vi
    .fn()
    .mockResolvedValue(serviceResponse);

  const makeRequest = async (
    token: string,
    attributeId: AttributeId = generateId(),
    tenantId: TenantId = tenant.id
  ) =>
    request(api)
      .delete(`/tenants/${tenantId}/attributes/declared/${attributeId}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId());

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
      expect(res.body).toEqual(apiResponse);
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
    { error: tenantNotFound(tenant.id), expectedStatus: 404 },
    { error: attributeNotFound(generateId()), expectedStatus: 400 },
    { error: operationForbidden, expectedStatus: 403 },
    { error: tenantContactRequiresEventsV3(generateId()), expectedStatus: 409 },
    { error: tenantLegacyMailsNotMigrated(generateId()), expectedStatus: 409 },
  ])(
    "Should return $expectedStatus for $error.code",
    async ({ error, expectedStatus }) => {
      tenantService.revokeDeclaredAttribute = vi.fn().mockRejectedValue(error);
      const token = generateToken(authRole.ADMIN_ROLE);
      const res = await makeRequest(token);
      expect(res.status).toBe(expectedStatus);
    }
  );

  it("Should return 400 if passed an invalid attribute id", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, "invalid" as AttributeId);
    expect(res.status).toBe(400);
  });

  it("Should return 400 if passed an invalid tenant id", async () => {
    const token: string = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(
      token,
      generateId<AttributeId>(),
      "invalid" as TenantId
    );
    expect(res.status).toBe(400);
  });
});
