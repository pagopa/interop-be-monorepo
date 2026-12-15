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
    const rootSelfcareId = generateId();
    const aooSelfcareId = generateId();
    const uoSelfcareId = generateId();
    const missingTenantSelfcareId = generateId();
    const institutionSelfcareIds = [
      rootSelfcareId,
      aooSelfcareId,
      uoSelfcareId,
      missingTenantSelfcareId,
    ];
    const [parentTenant, rootTenant] = tenantApi.ParentTenant.array()
      .length(2)
      .parse(getMockTenantHierarchy({ populateHierarchy: true }).parentTenants);
    const v2getUserInstitution = vi.fn().mockResolvedValue(
      institutionSelfcareIds.map((selfcareId) => ({
        userId: generateId(),
        institutionId: selfcareId,
        institutionDescription: `Institution ${selfcareId}`,
        products: [{ productRole: "ADMIN" }],
      }))
    );
    const getTenantsWithHierarchyBySelfcareIds = vi.fn().mockResolvedValue({
      results: [
        {
          selfcareId: uoSelfcareId,
          subUnitType: tenantUnitType.UO,
          parentTenants: [parentTenant, rootTenant],
        },
        { selfcareId: rootSelfcareId },
        {
          selfcareId: aooSelfcareId,
          subUnitType: tenantUnitType.AOO,
          parentTenants: [rootTenant],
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
      { id: rootSelfcareId, subUnitType: undefined, parentTenants: undefined },
      {
        id: aooSelfcareId,
        subUnitType: tenantUnitType.AOO,
        parentTenants: [rootTenant],
      },
      {
        id: uoSelfcareId,
        subUnitType: tenantUnitType.UO,
        parentTenants: [parentTenant, rootTenant],
      },
      {
        id: missingTenantSelfcareId,
        subUnitType: undefined,
        parentTenants: undefined,
      },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledWith(
      { selfcareIds: institutionSelfcareIds },
      { headers: ctx.headers }
    );
  });

  it("should return the institution without hierarchy when tenant lookup fails", async () => {
    const error = new Error("Tenant service unavailable");
    const selfcareId = generateId();
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([
          {
            institutionId: selfcareId,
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
      { id: selfcareId, description: "Institution", userProductRoles: [] },
    ]);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`Tenant service unavailable`)
    );
  });

  it("should retrieve each tenant once when institutions have duplicate Selfcare IDs", async () => {
    const selfcareId = generateId();
    const rootTenant = { id: generateId(), name: "Root" };
    const getTenantsWithHierarchyBySelfcareIds = vi.fn().mockResolvedValue({
      results: [
        {
          selfcareId,
          subUnitType: tenantUnitType.AOO,
          parentTenants: [rootTenant],
        },
      ],
    });
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue([
          {
            institutionId: selfcareId,
            institutionDescription: "First",
            products: [{ productRole: "ADMIN" }],
          },
          {
            institutionId: selfcareId,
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
        id: selfcareId,
        description: "First",
        userProductRoles: ["ADMIN"],
        subUnitType: tenantUnitType.AOO,
        parentTenants: [rootTenant],
      },
      {
        id: selfcareId,
        description: "Second",
        userProductRoles: ["LIMITED"],
        subUnitType: tenantUnitType.AOO,
        parentTenants: [rootTenant],
      },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledWith(
      { selfcareIds: [selfcareId] },
      { headers: ctx.headers }
    );
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
  });

  it("should share a failed lookup between institutions with the same Selfcare ID", async () => {
    const selfcareId = generateId();
    const getTenantsWithHierarchyBySelfcareIds = vi
      .fn()
      .mockRejectedValue(new Error("Tenant service unavailable"));
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue(
          ["First", "Second"].map((description) => ({
            institutionId: selfcareId,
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
      { id: selfcareId, description: "First", userProductRoles: [] },
      { id: selfcareId, description: "Second", userProductRoles: [] },
    ]);
    expect(getTenantsWithHierarchyBySelfcareIds).toHaveBeenCalledOnce();
    expect(warn).toHaveBeenCalledOnce();
  });

  it("should request at most 100 unique IDs per batch sequentially and continue after a failed batch", async () => {
    const institutionSelfcareIds = Array.from({ length: 201 }, () =>
      generateId()
    );
    const rootTenant = { id: generateId(), name: "Root" };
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
            selfcareId: institutionSelfcareIds[200],
            subUnitType: tenantUnitType.AOO,
            parentTenants: [rootTenant],
          },
        ],
      });
    const warn = vi.fn();
    const clients = {
      selfcareV2UserClient: {
        v2getUserInstitution: vi.fn().mockResolvedValue(
          [...institutionSelfcareIds, institutionSelfcareIds[0]].map(
            (selfcareId) => ({
              institutionId: selfcareId,
              institutionDescription: selfcareId,
              products: [],
            })
          )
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
      [
        { selfcareIds: institutionSelfcareIds.slice(0, 100) },
        { headers: ctx.headers },
      ],
      [
        { selfcareIds: institutionSelfcareIds.slice(100, 200) },
        { headers: ctx.headers },
      ],
      [
        { selfcareIds: institutionSelfcareIds.slice(200) },
        { headers: ctx.headers },
      ],
    ]);
    expect(result).toHaveLength(202);
    expect(result[100]).toEqual({
      id: institutionSelfcareIds[100],
      description: institutionSelfcareIds[100],
      userProductRoles: [],
    });
    expect(result[200]).toEqual({
      id: institutionSelfcareIds[200],
      description: institutionSelfcareIds[200],
      userProductRoles: [],
      subUnitType: tenantUnitType.AOO,
      parentTenants: [rootTenant],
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
