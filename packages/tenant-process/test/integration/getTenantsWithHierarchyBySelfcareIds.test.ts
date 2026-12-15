import { getMockContext, getMockTenant } from "pagopa-interop-commons-test";
import { generateId, Tenant, tenantUnitType } from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { addOneTenant, tenantService } from "../integrationUtils.js";

describe("getTenantsWithHierarchyBySelfcareIds", () => {
  it("should get root, AOO and UO hierarchies without unknown or duplicate IDs", async () => {
    const rootTenantSelfcareId = generateId();
    const aooTenantSelfcareId = generateId();
    const uoTenantSelfcareId = generateId();
    const directUoTenantSelfcareId = generateId();
    const rootTenant: Tenant = {
      ...getMockTenant(),
      selfcareId: rootTenantSelfcareId,
      name: "Root",
    };
    const aooTenant: Tenant = {
      ...getMockTenant(),
      selfcareId: aooTenantSelfcareId,
      name: "AOO",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    const uoTenant: Tenant = {
      ...getMockTenant(),
      selfcareId: uoTenantSelfcareId,
      name: "UO",
      subUnitType: tenantUnitType.UO,
      parentTenantId: aooTenant.id,
      rootTenantId: rootTenant.id,
    };
    const directUoTenant: Tenant = {
      ...getMockTenant(),
      selfcareId: directUoTenantSelfcareId,
      name: "Direct UO",
      subUnitType: tenantUnitType.UO,
      parentTenantId: rootTenant.id,
      rootTenantId: rootTenant.id,
    };
    await addOneTenant(rootTenant);
    await addOneTenant(aooTenant);
    await addOneTenant(uoTenant);
    await addOneTenant(directUoTenant);

    const results = await tenantService.getTenantsWithHierarchyBySelfcareIds(
      [
        rootTenantSelfcareId,
        aooTenantSelfcareId,
        uoTenantSelfcareId,
        directUoTenantSelfcareId,
        uoTenantSelfcareId,
        generateId(),
      ],
      getMockContext({})
    );
    expect(results).toHaveLength(4);
    expect(results).toEqual(
      expect.arrayContaining([
        { selfcareId: rootTenantSelfcareId },
        {
          selfcareId: aooTenantSelfcareId,
          subUnitType: tenantUnitType.AOO,
          parentTenants: [{ id: rootTenant.id, name: rootTenant.name }],
        },
        {
          selfcareId: uoTenantSelfcareId,
          subUnitType: tenantUnitType.UO,
          parentTenants: [
            {
              id: aooTenant.id,
              name: aooTenant.name,
              subUnitType: tenantUnitType.AOO,
            },
            { id: rootTenant.id, name: rootTenant.name },
          ],
        },
        {
          selfcareId: directUoTenantSelfcareId,
          subUnitType: tenantUnitType.UO,
          parentTenants: [{ id: rootTenant.id, name: rootTenant.name }],
        },
      ])
    );
  });

  it("should return an empty list for unknown IDs", async () => {
    const results = await tenantService.getTenantsWithHierarchyBySelfcareIds(
      [generateId()],
      getMockContext({})
    );
    expect(results).toEqual([]);
  });
});
