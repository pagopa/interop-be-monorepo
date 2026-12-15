import {
  bffApi,
  selfcareV2ClientApi,
  SelfcareV2InstitutionClient,
  SelfcareV2UsersClient,
  tenantApi,
} from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import {
  getMockAuthData,
  getMockContext,
  getMockTenantHierarchy,
} from "pagopa-interop-commons-test";
import { generateId, tenantUnitType } from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import type { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";

import { config } from "../src/config/config.js";
import { selfcareServiceBuilder } from "../src/services/selfcareService.js";
import { getBffMockContext } from "./utils.js";

describe("selfcareService", () => {
  it("should skip incomplete institutions instead of failing the whole response", async () => {
    const v2getUserInstitution =
      vi.fn<SelfcareV2UsersClient["v2getUserInstitution"]>();
    const getTenantsWithHierarchyBySelfcareIds = vi
      .fn()
      .mockResolvedValue({ results: [] });
    const warn = vi.fn();

    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution,
      } as unknown as SelfcareV2UsersClient,
      selfcareV2InstitutionClient: {} as unknown as SelfcareV2InstitutionClient,
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;

    const service = selfcareServiceBuilder(clients);
    const authData = getMockAuthData();
    const ctx = {
      ...getBffMockContext(getMockContext({ authData })),
      logger: {
        ...genericLogger,
        warn,
      },
    };

    const validInstitution: selfcareV2ClientApi.UserInstitutionResource = {
      userId: authData.userId,
      institutionId: authData.organizationId,
      institutionDescription: "Valid institution",
      products: [{ productRole: "ADMIN" }],
    };
    const invalidInstitution: selfcareV2ClientApi.UserInstitutionResource = {
      userId: authData.userId,
      institutionId: authData.organizationId,
      products: [{ productRole: "LIMITED" }],
    };

    const expectedInstitution: bffApi.SelfcareInstitution = {
      id: authData.organizationId,
      description: "Valid institution",
      userProductRoles: ["ADMIN"],
    };

    v2getUserInstitution.mockResolvedValue([
      validInstitution,
      invalidInstitution,
    ]);

    const result = await service.getSelfcareInstitutions(ctx);

    expect(result).toEqual([expectedInstitution]);
    expect(v2getUserInstitution).toHaveBeenCalledWith({
      queries: {
        userId: authData.userId,
        states: "ACTIVE",
        products: config.selfcareProductName,
      },
      headers: {
        "X-Correlation-Id": ctx.correlationId,
      },
    });
    expect(warn).toHaveBeenCalledOnce();
    const [[warningMessage]] = warn.mock.calls;
    expect(warningMessage).toContain(
      "Skipping incomplete selfcare institution"
    );
    expect(warningMessage).toContain("institutionDescription");
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
  });

  it("should enrich institutions with tenant hierarchy and keep missing tenants", async () => {
    const ids: string[] = Array.from({ length: 4 }, () => generateId());
    const [aoo, root] = tenantApi.ParentTenant.array()
      .length(2)
      .parse(getMockTenantHierarchy({ populateHierarchy: true }).parentTenants);
    const v2getUserInstitution = vi.fn().mockResolvedValue(
      ids.map((id) => ({
        userId: generateId(),
        institutionId: id,
        institutionDescription: `Institution ${id}`,
        products: [{ productRole: "ADMIN" }],
      }))
    );
    const getTenantsWithHierarchyBySelfcareIds = vi.fn().mockResolvedValue({
      results: [
        {
          selfcareId: ids[2],
          subUnitType: tenantUnitType.UO,
          parentTenants: [aoo, root],
        },
        { selfcareId: ids[0] },
        {
          selfcareId: ids[1],
          subUnitType: tenantUnitType.AOO,
          parentTenants: [root],
        },
      ],
    });
    const clients = {
      selfcareV2UserClient: { v2getUserInstitution },
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = getBffMockContext(
      getMockContext({ authData: getMockAuthData() })
    );

    const result =
      await selfcareServiceBuilder(clients).getSelfcareInstitutions(ctx);

    expect(
      result.map(({ id, subUnitType, parentTenants }) => ({
        id,
        subUnitType,
        parentTenants,
      }))
    ).toEqual([
      { id: ids[0], subUnitType: undefined, parentTenants: undefined },
      { id: ids[1], subUnitType: tenantUnitType.AOO, parentTenants: [root] },
      {
        id: ids[2],
        subUnitType: tenantUnitType.UO,
        parentTenants: [aoo, root],
      },
      { id: ids[3], subUnitType: undefined, parentTenants: undefined },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledWith(
      { selfcareIds: ids },
      { headers: ctx.headers }
    );
  });

  it("should return the institution without hierarchy when tenant lookup fails", async () => {
    const error = new Error("Tenant service unavailable");
    const id = generateId();
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([
          {
            institutionId: id,
            institutionDescription: "Institution",
            products: [],
          },
        ]),
      },
      tenantProcessClient: {
        selfcare: {
          getTenantsWithHierarchyBySelfcareIds: vi
            .fn()
            .mockRejectedValue(error),
        },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = {
      ...getBffMockContext(getMockContext({ authData: getMockAuthData() })),
      logger: { ...genericLogger, warn },
    };

    await expect(
      selfcareServiceBuilder(clients).getSelfcareInstitutions(ctx)
    ).resolves.toEqual([
      { id, description: "Institution", userProductRoles: [] },
    ]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`Tenant service unavailable`)
    );
  });

  it("should retrieve each tenant once when institutions have duplicate Selfcare IDs", async () => {
    const id = generateId();
    const root = { id: generateId(), name: "Root" };
    const getTenantsWithHierarchyBySelfcareIds = vi.fn().mockResolvedValue({
      results: [
        {
          selfcareId: id,
          subUnitType: tenantUnitType.AOO,
          parentTenants: [root],
        },
      ],
    });
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([
          {
            institutionId: id,
            institutionDescription: "First",
            products: [{ productRole: "ADMIN" }],
          },
          {
            institutionId: id,
            institutionDescription: "Second",
            products: [{ productRole: "LIMITED" }],
          },
        ]),
      },
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = getBffMockContext(
      getMockContext({ authData: getMockAuthData() })
    );

    await expect(
      selfcareServiceBuilder(clients).getSelfcareInstitutions(ctx)
    ).resolves.toEqual([
      {
        id,
        description: "First",
        userProductRoles: ["ADMIN"],
        subUnitType: tenantUnitType.AOO,
        parentTenants: [root],
      },
      {
        id,
        description: "Second",
        userProductRoles: ["LIMITED"],
        subUnitType: tenantUnitType.AOO,
        parentTenants: [root],
      },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledWith(
      { selfcareIds: [id] },
      { headers: ctx.headers }
    );
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
  });

  it("should share a failed lookup between institutions with the same Selfcare ID", async () => {
    const id = generateId();
    const getTenantsWithHierarchyBySelfcareIds = vi
      .fn()
      .mockRejectedValue(new Error("Tenant service unavailable"));
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue(
          ["First", "Second"].map((description) => ({
            institutionId: id,
            institutionDescription: description,
            products: [],
          }))
        ),
      },
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = {
      ...getBffMockContext(getMockContext({ authData: getMockAuthData() })),
      logger: { ...genericLogger, warn },
    };

    await expect(
      selfcareServiceBuilder(clients).getSelfcareInstitutions(ctx)
    ).resolves.toEqual([
      { id, description: "First", userProductRoles: [] },
      { id, description: "Second", userProductRoles: [] },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("should request at most 100 unique IDs per batch sequentially and continue after a failed batch", async () => {
    const ids = Array.from({ length: 201 }, () => generateId());
    const root = { id: generateId(), name: "Root" };
    let resolveFirst: (value: { results: never[] }) => void = () => {
      throw new Error("First batch was not started");
    };
    const firstBatch = new Promise<{ results: never[] }>((resolve) => {
      resolveFirst = resolve;
    });
    const getTenantsWithHierarchyBySelfcareIds = vi
      .fn()
      .mockReturnValueOnce(firstBatch)
      .mockRejectedValueOnce(new Error("Batch unavailable"))
      .mockResolvedValueOnce({
        results: [
          {
            selfcareId: ids[200],
            subUnitType: tenantUnitType.AOO,
            parentTenants: [root],
          },
        ],
      });
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue(
          [...ids, ids[0]].map((id) => ({
            institutionId: id,
            institutionDescription: id,
            products: [],
          }))
        ),
      },
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = {
      ...getBffMockContext(getMockContext({ authData: getMockAuthData() })),
      logger: { ...genericLogger, warn },
    };

    const resultPromise =
      selfcareServiceBuilder(clients).getSelfcareInstitutions(ctx);
    await vi.waitFor(() =>
      expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce()
    );
    resolveFirst({ results: [] });
    const result = await resultPromise;

    expect(getTenantsWithHierarchyBySelfcareIds.mock.calls).toEqual([
      [{ selfcareIds: ids.slice(0, 100) }, { headers: ctx.headers }],
      [{ selfcareIds: ids.slice(100, 200) }, { headers: ctx.headers }],
      [{ selfcareIds: ids.slice(200) }, { headers: ctx.headers }],
    ]);
    expect(result).toHaveLength(202);
    expect(result[100]).toEqual({
      id: ids[100],
      description: ids[100],
      userProductRoles: [],
    });
    expect(result[200]).toEqual({
      id: ids[200],
      description: ids[200],
      userProductRoles: [],
      subUnitType: tenantUnitType.AOO,
      parentTenants: [root],
    });
    expect(warn).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Batch unavailable")
    );
  });

  it("should not send an empty batch when there are no institutions", async () => {
    const getTenantsWithHierarchyBySelfcareIds = vi.fn().mockResolvedValue({
      results: [],
    });
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([]),
      },
      tenantProcessClient: {
        selfcare: { getTenantsWithHierarchyBySelfcareIds },
      },
    } as unknown as PagoPAInteropBeClients;
    const ctx = getBffMockContext(
      getMockContext({ authData: getMockAuthData() })
    );
    const service = selfcareServiceBuilder(clients);

    expect(await service.getSelfcareInstitutions(ctx)).toEqual([]);
    expect(getTenantsWithHierarchyBySelfcareIds).not.toHaveBeenCalled();
  });
});
