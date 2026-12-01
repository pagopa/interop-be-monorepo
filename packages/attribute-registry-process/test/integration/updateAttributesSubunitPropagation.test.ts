import {
  getMockAttribute,
  getMockAuthData,
  getMockContext,
  getMockTenant,
  decodeProtobufPayload,
} from "pagopa-interop-commons-test";
import {
  Attribute,
  AttributeSubunitPropagationUpdatedV1,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  Tenant,
  attributeKind,
  generateId,
  TenantId,
  toAttributeV1,
} from "pagopa-interop-models";
import { describe, it, expect } from "vitest";

import { config } from "../../src/config/config.js";
import {
  attributeCannotBePropagatedToSubunits,
  invalidSubunitPropagationRequest,
  manualSubunitPropagationUpdateDisabled,
  tenantNotFound,
} from "../../src/model/domain/errors.js";
import {
  addOneAttribute,
  addOneTenant,
  attributeRegistryService,
  readLastAttributeEvent,
} from "../integrationUtils.js";

describe("updateAttributesSubunitPropagationFlag", () => {
  const ipaCode = "ipa-code";
  const tenant: Tenant = {
    ...getMockTenant(),
    externalId: { origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER, value: ipaCode },
  };
  const getAttributePropagatableToSubunits = (
    subunitPropagationEnabled?: boolean
  ): Attribute => ({
    ...getMockAttribute(attributeKind.certified),
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    code: ipaCode,
    ...(subunitPropagationEnabled !== undefined
      ? { subunitPropagationEnabled }
      : {}),
  });
  const ctx = getMockContext({ authData: getMockAuthData(tenant.id) });

  it("should enable the subunit propagation flag and write an event when the attribute ID is selected", async () => {
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits();
    await addOneTenant(tenant);
    await addOneAttribute(attributePropagatableToSubunits);

    await attributeRegistryService.updateAttributesSubunitPropagationFlag(
      { attributeIds: [attributePropagatableToSubunits.id] },
      ctx
    );

    const event = await readLastAttributeEvent(
      attributePropagatableToSubunits.id
    );
    expect(event).toMatchObject({
      stream_id: attributePropagatableToSubunits.id,
      version: "1",
      type: "AttributeSubunitPropagationUpdated",
      event_version: 1,
    });
    const payload = decodeProtobufPayload({
      messageType: AttributeSubunitPropagationUpdatedV1,
      payload: event.data,
    });
    expect(payload.attribute).toEqual(
      toAttributeV1({
        ...attributePropagatableToSubunits,
        subunitPropagationEnabled: true,
      })
    );
  });

  it("should disable the subunit propagation flag when the attribute ID list is empty", async () => {
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits(true);
    await addOneTenant(tenant);
    await addOneAttribute(attributePropagatableToSubunits);

    await attributeRegistryService.updateAttributesSubunitPropagationFlag(
      { attributeIds: [] },
      ctx
    );

    const event = await readLastAttributeEvent(
      attributePropagatableToSubunits.id
    );
    expect(event.version).toBe("1");
    expect(
      decodeProtobufPayload({
        messageType: AttributeSubunitPropagationUpdatedV1,
        payload: event.data,
      }).attribute?.subunitPropagationEnabled
    ).toBe(false);
  });

  it("should not write an event when the selected attribute's subunit propagation flag is already enabled", async () => {
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits(true);
    await addOneTenant(tenant);
    await addOneAttribute(attributePropagatableToSubunits);

    await attributeRegistryService.updateAttributesSubunitPropagationFlag(
      { attributeIds: [attributePropagatableToSubunits.id] },
      ctx
    );

    const event = await readLastAttributeEvent(
      attributePropagatableToSubunits.id
    );
    expect(event.version).toBe("0");
  });

  it("should throw invalidSubunitPropagationRequest if more than one attribute ID is provided", async () => {
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits();
    await addOneTenant(tenant);
    await addOneAttribute(attributePropagatableToSubunits);

    await expect(
      attributeRegistryService.updateAttributesSubunitPropagationFlag(
        {
          attributeIds: [
            attributePropagatableToSubunits.id,
            attributePropagatableToSubunits.id,
          ],
        },
        ctx
      )
    ).rejects.toThrowError(invalidSubunitPropagationRequest());
    await expect(
      attributeRegistryService.updateAttributesSubunitPropagationFlag(
        { attributeIds: [attributePropagatableToSubunits.id, generateId()] },
        ctx
      )
    ).rejects.toThrowError(invalidSubunitPropagationRequest());
  });

  it("should throw attributeCannotBePropagatedToSubunits if the attribute identifies an IPA entity other than the requesting tenant", async () => {
    const attribute = {
      ...getAttributePropagatableToSubunits(),
      code: "other-ipa-code",
    };
    await addOneTenant(tenant);
    await addOneAttribute(getAttributePropagatableToSubunits());
    await addOneAttribute(attribute);

    await expect(
      attributeRegistryService.updateAttributesSubunitPropagationFlag(
        { attributeIds: [attribute.id] },
        ctx
      )
    ).rejects.toThrowError(
      attributeCannotBePropagatedToSubunits(attribute.id, tenant.id)
    );
  });

  it("should throw attributeCannotBePropagatedToSubunits if the requester is a subunit", async () => {
    const subunit: Tenant = { ...tenant, subUnitType: "AOO" };
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits();
    await addOneTenant(subunit);
    await addOneAttribute(attributePropagatableToSubunits);

    await expect(
      attributeRegistryService.updateAttributesSubunitPropagationFlag(
        { attributeIds: [attributePropagatableToSubunits.id] },
        ctx
      )
    ).rejects.toThrowError(
      attributeCannotBePropagatedToSubunits(
        attributePropagatableToSubunits.id,
        subunit.id
      )
    );
  });

  it("should throw manualSubunitPropagationUpdateDisabled and write no event if the forced propagation feature flag is enabled", async () => {
    const attributePropagatableToSubunits =
      getAttributePropagatableToSubunits();
    await addOneTenant(tenant);
    await addOneAttribute(attributePropagatableToSubunits);

    config.featureFlagAooUoAttributesForcedPropagation = true;
    try {
      await expect(
        attributeRegistryService.updateAttributesSubunitPropagationFlag(
          { attributeIds: [attributePropagatableToSubunits.id] },
          ctx
        )
      ).rejects.toThrowError(manualSubunitPropagationUpdateDisabled());
    } finally {
      config.featureFlagAooUoAttributesForcedPropagation = false;
    }

    const event = await readLastAttributeEvent(
      attributePropagatableToSubunits.id
    );
    expect(event.version).toBe("0");
  });

  it("should throw tenantNotFound if the requester tenant does not exist", async () => {
    const unknownTenantId = generateId<TenantId>();
    await expect(
      attributeRegistryService.updateAttributesSubunitPropagationFlag(
        { attributeIds: [] },
        getMockContext({ authData: getMockAuthData(unknownTenantId) })
      )
    ).rejects.toThrowError(tenantNotFound(unknownTenantId));
  });
});
