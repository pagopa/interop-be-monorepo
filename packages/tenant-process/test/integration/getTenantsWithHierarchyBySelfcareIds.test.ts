import { getMockContext, getMockTenant } from "pagopa-interop-commons-test";
import { generateId, Tenant, tenantUnitType } from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { addOneTenant, tenantService } from "../integrationUtils.js";

describe("getTenantsWithHierarchyBySelfcareIds", () => {
  it("should get root, AOO and UO hierarchies without unknown or duplicate IDs", async () => {
    const rootId = generateId();
    const aooId = generateId();
    const uoId = generateId();
    const directUoId = generateId();
    const root: Tenant = {
      ...getMockTenant(),
      selfcareId: rootId,
      name: "Root",
    };
    const aoo: Tenant = {
      ...getMockTenant(),
      selfcareId: aooId,
      name: "AOO",
      subUnitType: tenantUnitType.AOO,
      parentTenantId: root.id,
      rootTenantId: root.id,
    };
    const uo: Tenant = {
      ...getMockTenant(),
      selfcareId: uoId,
      name: "UO",
      subUnitType: tenantUnitType.UO,
      parentTenantId: aoo.id,
      rootTenantId: root.id,
    };
    const directUo: Tenant = {
      ...getMockTenant(),
      selfcareId: directUoId,
      name: "Direct UO",
      subUnitType: tenantUnitType.UO,
      parentTenantId: root.id,
      rootTenantId: root.id,
    };
    await addOneTenant(root);
    await addOneTenant(aoo);
    await addOneTenant(uo);
    await addOneTenant(directUo);

    const results = await tenantService.getTenantsWithHierarchyBySelfcareIds(
      [rootId, aooId, uoId, directUoId, uoId, generateId()],
      getMockContext({})
    );
    expect(results).toHaveLength(4);
    expect(results).toEqual(
      expect.arrayContaining([
        { selfcareId: rootId },
        {
          selfcareId: aooId,
          subUnitType: tenantUnitType.AOO,
          parentTenants: [{ id: root.id, name: root.name }],
        },
        {
          selfcareId: uoId,
          subUnitType: tenantUnitType.UO,
          parentTenants: [
            { id: aoo.id, name: aoo.name, subUnitType: tenantUnitType.AOO },
            { id: root.id, name: root.name },
          ],
        },
        {
          selfcareId: directUoId,
          subUnitType: tenantUnitType.UO,
          parentTenants: [{ id: root.id, name: root.name }],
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
