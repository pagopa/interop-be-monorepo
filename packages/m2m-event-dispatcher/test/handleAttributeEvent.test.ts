import { genericLogger } from "pagopa-interop-commons";
import { getMockAttribute } from "pagopa-interop-commons-test";
import {
  AttributeEventEnvelope,
  toAttributeV1,
  AttributeEvent,
  generateId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { handleAttributeEvent } from "../src/handlers/handleAttributeEvent.js";
import {
  getMockEventEnvelopeCommons,
  retrieveAllAttributeM2MEvents,
  retrieveLastAttributeM2MEvent,
  testM2mEventWriterService,
} from "./utils.js";

describe("handleAttributeEvent test", async () => {
  const attribute = getMockAttribute();
  vi.spyOn(testM2mEventWriterService, "insertAttributeM2MEvent");

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it.each(
    AttributeEvent.options
      .map((o) => o.shape.type.value)
      .filter((type) => type !== "MaintenanceAttributeRemediated")
  )(
    "should write %s M2M event with the right visibility",
    async (eventType: AttributeEvent["type"]) => {
      const message = {
        ...getMockEventEnvelopeCommons(),
        stream_id: attribute.id,
        type: eventType,
        event_version: 1,
        data: {
          attribute: toAttributeV1(attribute),
        },
      } as AttributeEventEnvelope;

      const eventTimestamp = new Date();

      const expectedM2MEvent = await match(eventType)
        .with("AttributeAdded", async () => ({
          id: expect.any(String),
          eventType,
          eventTimestamp,
          resourceVersion: message.version,
          attributeId: attribute.id,
        }))
        .with("AttributeSubunitPropagationUpdated", async () => ({
          id: expect.any(String),
          eventType,
          eventTimestamp,
          resourceVersion: message.version,
          attributeId: attribute.id,
        }))
        // Filtered out above: covered by a dedicated test
        .with("MaintenanceAttributeRemediated", async () => undefined)
        .exhaustive();

      await handleAttributeEvent(
        message,
        eventTimestamp,
        genericLogger,
        testM2mEventWriterService
      );

      expect(
        testM2mEventWriterService.insertAttributeM2MEvent
      ).toHaveBeenCalledTimes(1);
      const actualM2MEvent = await retrieveLastAttributeM2MEvent();
      expect(actualM2MEvent).toEqual(expectedM2MEvent);
    }
  );

  it("should skip M2M event creation for MaintenanceAttributeRemediated", async () => {
    const message = {
      ...getMockEventEnvelopeCommons(),
      stream_id: attribute.id,
      type: "MaintenanceAttributeRemediated",
      event_version: 1,
      data: {
        remediationId: generateId(),
        attribute: toAttributeV1(attribute),
        deleted: false,
      },
    } as AttributeEventEnvelope;

    await handleAttributeEvent(
      message,
      new Date(),
      genericLogger,
      testM2mEventWriterService
    );

    expect(
      testM2mEventWriterService.insertAttributeM2MEvent
    ).not.toHaveBeenCalled();
  });

  it("should not write the event if the same resource version is already present", async () => {
    const message = {
      ...getMockEventEnvelopeCommons(),
      stream_id: attribute.id,
      type: "AttributeAdded",
      event_version: 1,
      data: {
        attribute: toAttributeV1(attribute),
      },
    } as AttributeEventEnvelope;

    const eventTimestamp = new Date();

    // Insert the event for the first time
    await handleAttributeEvent(
      message,
      eventTimestamp,
      genericLogger,
      testM2mEventWriterService
    );

    // Try to insert the same event again: should be skipped
    await handleAttributeEvent(
      message,
      eventTimestamp,
      genericLogger,
      testM2mEventWriterService
    );

    // Try to insert one with a further resource version: should be inserted
    await handleAttributeEvent(
      { ...message, version: message.version + 1 },
      eventTimestamp,
      genericLogger,
      testM2mEventWriterService
    );

    expect(
      testM2mEventWriterService.insertAttributeM2MEvent
    ).toHaveBeenCalledTimes(3);

    expect(await retrieveAllAttributeM2MEvents({ limit: 10 })).toHaveLength(2);
  });
});
