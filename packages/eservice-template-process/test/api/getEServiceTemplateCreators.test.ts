/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { eserviceTemplateApi } from "pagopa-interop-api-clients";
import { AuthRole, authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockTenant,
  getMockTenantHierarchy,
} from "pagopa-interop-commons-test";
import { CompactOrganization, generateId } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, beforeEach } from "vitest";

import { api, eserviceTemplateService } from "../vitest.api.setup.js";

describe("API GET /creators", () => {
  const { subUnitType, parentTenants } = getMockTenantHierarchy({
    populateHierarchy: true,
  });
  const tenant = getMockTenant();
  const mockEserviceTemplate: CompactOrganization[] = [
    CompactOrganization.parse({
      id: tenant.id,
      name: tenant.name,
      ...(subUnitType !== undefined ? { subUnitType } : {}),
      ...(parentTenants !== undefined ? { parentTenants } : {}),
    }),
  ];

  const mockEserviceTemplateCreatorsResult = {
    results: mockEserviceTemplate,
    totalCount: 1,
  };

  const queryParams = {
    limit: 10,
    offset: 0,
  };

  const makeRequest = async (
    token: string,
    query: typeof queryParams = queryParams
  ) =>
    request(api)
      .get("/creators")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId())
      .query(query)
      .send();

  beforeEach(() => {
    eserviceTemplateService.getEServiceTemplateCreators = vi
      .fn()
      .mockResolvedValue(mockEserviceTemplateCreatorsResult);
  });

  const authorizedRoles: AuthRole[] = [
    authRole.ADMIN_ROLE,
    authRole.API_ROLE,
    authRole.SECURITY_ROLE,
    authRole.SUPPORT_ROLE,
    authRole.VIEWER_ROLE,
  ];
  it.each(authorizedRoles)(
    "Should return 200 for user with role %s",
    async (role) => {
      const token = generateToken(role);
      const res = await makeRequest(token);
      const expected = {
        results: mockEserviceTemplate.map((creator) =>
          eserviceTemplateApi.CompactOrganization.parse(creator)
        ),
        totalCount: mockEserviceTemplateCreatorsResult.totalCount,
      };

      expect(res.body).toEqual(expected);
      expect(res.status).toBe(200);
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
    { limit: -1 },
    { offset: -1 },
    { limit: "invalid" },
    { offset: "invalid" },
    { limit: 51 },
  ])("Should return 400 if passed invalid params: %s", async (query) => {
    const token = generateToken(authRole.ADMIN_ROLE);
    const res = await makeRequest(
      token,
      query as unknown as typeof queryParams
    );
    expect(res.status).toBe(400);
  });
});
