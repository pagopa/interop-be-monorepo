/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { tenantApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockTenant,
  getMockTenantMail,
  mockTokenOrganizationId,
  getMockWithMetadata,
} from "pagopa-interop-commons-test";
import {
  generateId,
  ParentTenants,
  Tenant,
  TenantId,
  tenantUnitType,
} from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { toApiTenant } from "../../src/model/domain/apiConverter.js";
import { tenantNotFound } from "../../src/model/domain/errors.js";
import { api, tenantService } from "../vitest.api.setup.js";

describe("API GET /tenants/{id} test", () => {
  const remoteIdAssignmentTimestamp = new Date();
  const parentTenantId = generateId<TenantId>();
  const rootTenantId = generateId<TenantId>();
  const parentTenants: ParentTenants = [
    { id: parentTenantId, name: "Tenant AOO", subUnitType: tenantUnitType.AOO },
    { id: rootTenantId, name: "Tenant root" },
  ];
  const tenant: Tenant = {
    ...getMockTenant(),
    remoteIds: [
      {
        origin: "IPA",
        value: "remote-id",
        assignmentTimestamp: remoteIdAssignmentTimestamp,
      },
    ],
  };

  const tenantWithHierarchy = { ...tenant, parentTenants };
  const serviceResponse = getMockWithMetadata(tenantWithHierarchy);
  const apiResponse = tenantApi.Tenant.parse(toApiTenant(tenantWithHierarchy));

  beforeEach(() => {
    tenantService.getTenantById = vi.fn().mockResolvedValue(serviceResponse);
  });

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.SECURITY_ROLE,
    authRole.SUPPORT_ROLE,
    authRole.INTERNAL_ROLE,
    authRole.M2M_ROLE,
    authRole.M2M_ADMIN_ROLE,
    authRole.VIEWER_ROLE,
    authRole.REVIEWER_ROLE,
  ];

  const makeRequest = async (token: string, tenantId: TenantId = tenant.id) =>
    request(api)
      .get(`/tenants/${tenantId}`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId());

  it("includes the legacy contact only in the owning tenant's response", async () => {
    const mail = getMockTenantMail();
    const token = generateToken(authRole.ADMIN_ROLE);
    for (const id of [tenant.id, mockTokenOrganizationId]) {
      tenantService.getTenantById = vi
        .fn()
        .mockResolvedValue(
          getMockWithMetadata({ ...tenant, id, mails: [mail] })
        );
      const res = await makeRequest(token, id);
      expect(res.status).toBe(200);
      expect(res.body.mails.map((m: { address: string }) => m.address)).toEqual(
        id === mockTokenOrganizationId ? [mail.address] : []
      );
    }
  });

  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token);
      expect(res.status).toBe(200);
      expect(res.body).toEqual(apiResponse);
      expect(res.body.parentTenants).toEqual([
        {
          id: parentTenantId,
          name: "Tenant AOO",
          subUnitType: tenantUnitType.AOO,
        },
        { id: rootTenantId, name: "Tenant root" },
      ]);
      expect(res.body.remoteIds).toEqual([
        {
          origin: "IPA",
          value: "remote-id",
          assignmentTimestamp: remoteIdAssignmentTimestamp.toJSON(),
        },
      ]);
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

  it("Should return 404 for tenantNotFound", async () => {
    tenantService.getTenantById = vi
      .fn()
      .mockRejectedValue(tenantNotFound(tenant.id));
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token);
    expect(res.status).toBe(404);
  });

  it("Should return 400 if passed an invalid tenant id", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, "invalid" as TenantId);
    expect(res.status).toBe(400);
  });

  it("Should include selfcareInstitutionType in the response when the tenant has it", async () => {
    const tenantWithInstitutionType: Tenant = {
      ...getMockTenant(),
      selfcareInstitutionType: "SCP",
    };
    tenantService.getTenantById = vi
      .fn()
      .mockResolvedValue(getMockWithMetadata(tenantWithInstitutionType));

    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(token, tenantWithInstitutionType.id);
    expect(res.status).toBe(200);
    expect(res.body.selfcareInstitutionType).toBe("SCP");
  });
});
