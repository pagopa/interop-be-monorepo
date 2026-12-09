import {
  getMockAttribute,
  getMockContextInternal,
  decodeProtobufPayload,
} from "pagopa-interop-commons-test";
import {
  Attribute,
  AttributeSubunitPropagationUpdatedV1,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  attributeKind,
  generateId,
  toAttributeV1,
} from "pagopa-interop-models";
import { describe, it, expect } from "vitest";

import { attributeNotFound } from "../../src/model/domain/errors.js";
import {
  addOneAttribute,
  attributeRegistryService,
  readLastAttributeEvent,
} from "../integrationUtils.js";

describe("internalUpdateAttributeSubunitPropagationFlag", () => {
  const getMockCertifiedIpaAttribute = (
    subunitPropagationEnabled?: boolean
  ): Attribute => ({
    ...getMockAttribute(attributeKind.certified),
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    ...(subunitPropagationEnabled !== undefined
      ? { subunitPropagationEnabled }
      : {}),
  });

  it.each([
    { initialValue: undefined, requestedValue: true },
    { initialValue: false, requestedValue: true },
    { initialValue: true, requestedValue: false },
  ])(
    "should update the subunit propagation flag from $initialValue to $requestedValue and write an event",
    async ({ initialValue, requestedValue }) => {
      const attribute = getMockCertifiedIpaAttribute(initialValue);
      await addOneAttribute(attribute);

      await attributeRegistryService.internalUpdateAttributeSubunitPropagationFlag(
        attribute.id,
        requestedValue,
        getMockContextInternal({})
      );

      const event = await readLastAttributeEvent(attribute.id);
      expect(event).toMatchObject({
        stream_id: attribute.id,
        version: "1",
        type: "AttributeSubunitPropagationUpdated",
        event_version: 1,
      });
      expect(
        decodeProtobufPayload({
          messageType: AttributeSubunitPropagationUpdatedV1,
          payload: event.data,
        }).attribute
      ).toEqual(
        toAttributeV1({
          ...attribute,
          subunitPropagationEnabled: requestedValue,
        })
      );
    }
  );

  it.each([
    { initialValue: true, requestedValue: true },
    { initialValue: false, requestedValue: false },
    { initialValue: undefined, requestedValue: false },
  ])(
    "should not write an event when the flag is $initialValue and the requested value is $requestedValue",
    async ({ initialValue, requestedValue }) => {
      const attribute = getMockCertifiedIpaAttribute(initialValue);
      await addOneAttribute(attribute);

      await attributeRegistryService.internalUpdateAttributeSubunitPropagationFlag(
        attribute.id,
        requestedValue,
        getMockContextInternal({})
      );

      const event = await readLastAttributeEvent(attribute.id);
      expect(event.version).toBe("0");
    }
  );

  it("should throw attributeNotFound if the attribute does not exist", async () => {
    const unknownId = generateId<Attribute["id"]>();

    await expect(
      attributeRegistryService.internalUpdateAttributeSubunitPropagationFlag(
        unknownId,
        true,
        getMockContextInternal({})
      )
    ).rejects.toThrowError(attributeNotFound(unknownId));
  });
});
