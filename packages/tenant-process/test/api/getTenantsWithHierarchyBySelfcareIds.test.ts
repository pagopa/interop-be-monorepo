import { tenantApi } from "pagopa-interop-api-clients";
import { authRole, AuthRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockTenant,
  getMockTenantHierarchy,
} from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { api, tenantService } from "../vitest.api.setup.js";

describe("API POST /tenants/selfcare/hierarchies test", () => {
  const mockTenant = getMockTenant();
  const selfcareId = tenantApi.SelfcareTenantHierarchy.shape.selfcareId.parse(
    mockTenant.selfcareId
  );
  const mockTenantsWithHierarchy: tenantApi.SelfcareTenantHierarchy[] = [
    { selfcareId, ...getMockTenantHierarchy({ populateHierarchy: true }) },
  ];

  beforeEach(() => {
    tenantService.getTenantsWithHierarchyBySelfcareIds = vi
      .fn()
      .mockResolvedValue(mockTenantsWithHierarchy);
  });

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.SECURITY_ROLE,
    authRole.SUPPORT_ROLE,
    authRole.INTERNAL_ROLE,
    authRole.VIEWER_ROLE,
  ];

  function makeRequest(role: AuthRole, body: object) {
    return request(api)
      .post("/tenants/selfcare/hierarchies")
      .set("Authorization", `Bearer ${generateToken(role)}`)
      .set("X-Correlation-Id", generateId())
      .send(body);
  }

  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const response = await makeRequest(role, { selfcareIds: [selfcareId] });
      expect(response.status).toBe(200);
      expect(response.body).toEqual({ results: mockTenantsWithHierarchy });
      expect(
        tenantService.getTenantsWithHierarchyBySelfcareIds
      ).toHaveBeenCalledWith([selfcareId], expect.anything());
    }
  );

  it.each(
    Object.values(authRole).filter((role) => !authorizedRoles.includes(role))
  )("Should return 403 for user with role %s", async (role) => {
    const response = await makeRequest(role, { selfcareIds: [selfcareId] });
    expect(response.status).toBe(403);
  });

  it("Should return 200 if passed 100 selfcare IDs", async () => {
    const response = await makeRequest(authRole.ADMIN_ROLE, {
      selfcareIds: Array.from({ length: 100 }, () => generateId()),
    });
    expect(response.status).toBe(200);
  });

  it.each([
    { selfcareIds: [] },
    { selfcareIds: ["invalid"] },
    { selfcareIds: Array.from({ length: 101 }, () => generateId()) },
    {},
  ])("Should return 400 if passed invalid data: %s", async (body) => {
    const response = await makeRequest(authRole.ADMIN_ROLE, body);
    expect(response.status).toBe(400);
    expect(
      tenantService.getTenantsWithHierarchyBySelfcareIds
    ).not.toHaveBeenCalled();
  });

  it("Should return 500 if an error occurs in the service", async () => {
    vi.mocked(
      tenantService.getTenantsWithHierarchyBySelfcareIds
    ).mockRejectedValue(new Error("Database unavailable"));
    const response = await makeRequest(authRole.ADMIN_ROLE, {
      selfcareIds: [selfcareId],
    });
    expect(response.status).toBe(500);
  });
});
