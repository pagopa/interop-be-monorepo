import { bffApi, tenantApi } from "pagopa-interop-api-clients";
import { authRole } from "pagopa-interop-commons";
import {
  generateToken,
  getMockTenantHierarchy,
} from "pagopa-interop-commons-test";
import { generateId, tenantUnitType } from "pagopa-interop-models";
import request from "supertest";
import { describe, it, expect, vi, beforeEach } from "vitest";

import type { PagoPAInteropBeClients } from "../../../src/clients/clientsProvider.js";

import { appBasePath } from "../../../src/config/appBasePath.js";
import { selfcareEntityNotFilled } from "../../../src/model/errors.js";
import { selfcareServiceBuilder } from "../../../src/services/selfcareService.js";
import { api, services } from "../../vitest.api.setup.js";

describe("API GET /selfcare/institutions", () => {
  const mockInstitutions: bffApi.SelfcareInstitution[] = [
    {
      id: generateId(),
      description: "Mock Institution A",
      userProductRoles: ["ADMIN"],
      parent: "Mock Parent A",
      subUnitType: tenantUnitType.AOO,
      parentTenants: [{ id: generateId(), name: "Root" }],
    },
    {
      id: generateId(),
      description: "Mock Institution B",
      userProductRoles: ["LIMITED"],
      parent: "Mock Parent B",
      subUnitType: tenantUnitType.UO,
      parentTenants: [
        { id: generateId(), name: "AOO", subUnitType: tenantUnitType.AOO },
        { id: generateId(), name: "Root" },
      ],
    },
  ];

  beforeEach(() => {
    services.selfcareService.getSelfcareInstitutions = vi
      .fn()
      .mockResolvedValue(mockInstitutions);
  });

  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
  const makeRequest = async (token: string) =>
    request(api)
      .get(`${appBasePath}/selfcare/institutions`)
      .set("Authorization", `Bearer ${token}`)
      .set("X-Correlation-Id", generateId());

  it("Should return 200 with institutions list for ADMIN_ROLE", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);

    const res = await makeRequest(token);

    expect(res.status).toBe(200);
    expect(res.body).toEqual(mockInstitutions);
  });

  it("Should return hierarchy from the tenant service for Selfcare institutions", async () => {
    const selfcareId = generateId();
    const [parentTenant, rootTenant] = tenantApi.ParentTenant.array()
      .length(2)
      .parse(getMockTenantHierarchy({ populateHierarchy: true }).parentTenants);
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([
          {
            institutionId: selfcareId,
            institutionDescription: "UO",
            products: [{ productRole: "ADMIN" }],
          },
        ]),
      },
      tenantProcessClient: {
        selfcare: {
          getTenantsWithHierarchyBySelfcareIds: vi.fn().mockResolvedValue({
            results: [
              {
                selfcareId,
                subUnitType: tenantUnitType.UO,
                parentTenants: [parentTenant, rootTenant],
              },
            ],
          }),
        },
      },
    } as unknown as PagoPAInteropBeClients;
    services.selfcareService.getSelfcareInstitutions =
      selfcareServiceBuilder(clients).getSelfcareInstitutions;

    const res = await makeRequest(generateToken(authRole.ADMIN_ROLE));

    expect(res.status).toBe(200);
    expect(res.body).toEqual([
      {
        id: selfcareId,
        description: "UO",
        userProductRoles: ["ADMIN"],
        subUnitType: tenantUnitType.UO,
        parentTenants: [parentTenant, rootTenant],
      },
    ]);
  });

  it("should return 500 if an error occurs in the service", async () => {
    const token = generateToken(authRole.ADMIN_ROLE);
    services.selfcareService.getSelfcareInstitutions = vi
      .fn()
      .mockRejectedValue(
        selfcareEntityNotFilled("UserInstitutionResource", "unknown")
      );
    const res = await makeRequest(token);
    expect(res.status).toBe(500);
  });
});
