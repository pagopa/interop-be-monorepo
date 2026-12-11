import { randomUUID } from "crypto";
import { KafkaMessage } from "kafkajs";
import { genericLogger } from "pagopa-interop-commons";
import {
  ContactId,
  TenantCreatedV1,
  TenantMailKindV1,
  TenantUpdatedV1,
  TenantV1,
  generateId,
  unsafeBrandId,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { converterConsumerBuilder } from "../src/consumer/converterConsumer.js";
import { decodeSourceMessage } from "../src/consumer/sourceMessage.js";
import {
  EventStore,
  dryRunEventStore,
  normalizeLogDate,
} from "../src/eventStore/eventStore.js";
import { conversionErrorCode } from "../src/model/errors.js";
import { SourceEvent, TargetEvent } from "../src/model/events.js";

const streamId = generateId();
const address = "contact@example.com";

const tenantV1 = (withContact: boolean): TenantV1 => ({
  id: streamId,
  externalId: { origin: "IPA", value: "test" },
  features: [],
  attributes: [],
  createdAt: BigInt(new Date("2023-01-01T00:00:00Z").getTime()),
  mails: withContact
    ? [
        {
          kind: TenantMailKindV1.CONTACT_EMAIL,
          address,
          createdAt: BigInt(new Date("2023-02-01T00:00:00Z").getTime()),
          id: "mail-id",
        },
      ]
    : [],
});

const sourceEvents: SourceEvent[] = [
  {
    sequenceNum: "10",
    streamId,
    version: 0,
    correlationId: null,
    type: "TenantCreated",
    eventVersion: 1,
    data: TenantCreatedV1.toBinary({ tenant: tenantV1(false) }),
    logDate: "2024-01-01T00:00:00.100000Z",
  },
  {
    sequenceNum: "11",
    streamId,
    version: 1,
    correlationId: "corr-1",
    type: "TenantUpdated",
    eventVersion: 1,
    data: TenantUpdatedV1.toBinary({ tenant: tenantV1(true) }),
    logDate: "2024-01-02T00:00:00.000000Z",
  },
  {
    sequenceNum: "12",
    streamId,
    version: 2,
    correlationId: "corr-2",
    type: "TenantUpdated",
    eventVersion: 1,
    data: TenantUpdatedV1.toBinary({ tenant: tenantV1(true) }),
    logDate: "2024-01-03T00:00:00.000000Z",
  },
];

// The message Debezium writes for a row of tenant.events.
const kafkaMessage = (
  event: SourceEvent,
  overrides: Record<string, unknown> = {}
): KafkaMessage =>
  ({
    offset: event.sequenceNum,
    value: Buffer.from(
      JSON.stringify({
        op: "c",
        after: {
          sequence_num: Number(event.sequenceNum),
          stream_id: event.streamId,
          version: event.version,
          correlation_id: event.correlationId,
          type: event.type,
          event_version: event.eventVersion,
          data: Buffer.from(event.data).toString("hex"),
          // ZonedTimestamp drops the trailing zeros of the fraction.
          log_date: event.logDate.replace(/\.?0+Z$/, "Z"),
          ...overrides,
        },
      })
    ),
  }) as unknown as KafkaMessage;

const inMemoryEventStore = (
  source: SourceEvent[]
): EventStore & { target: Map<string, TargetEvent> } => {
  const target = new Map<string, TargetEvent>();
  return {
    target,
    readStreamHistory: async (id, beforeVersion) =>
      source.filter((e) => e.streamId === id && e.version < beforeVersion),
    readTargetEvents: async (sequenceNums) =>
      new Map(
        sequenceNums.flatMap((n) => {
          const event = target.get(n);
          return event ? [[n, event] as const] : [];
        })
      ),
    insertTargetEvents: vi.fn(async (events: TargetEvent[]) => {
      for (const event of events) {
        if (target.has(event.sequenceNum)) {
          throw new Error("duplicate sequence_num");
        }
        target.set(event.sequenceNum, event);
      }
    }),
  };
};

const consumer = (
  eventStore: EventStore,
  dryRun = false
): ReturnType<typeof converterConsumerBuilder> & {
  createContact: (email: string) => Promise<ContactId>;
} => {
  const createContact = vi.fn(async () =>
    unsafeBrandId<ContactId>(randomUUID())
  );
  return {
    createContact,
    ...converterConsumerBuilder({
      eventStore: dryRun ? dryRunEventStore(eventStore) : eventStore,
      createContact,
      dryRun,
      loggerFor: () => genericLogger,
    }),
  };
};

describe("decodeSourceMessage", () => {
  it("reads the raw event row of a Debezium message", () => {
    const decoded = decodeSourceMessage(kafkaMessage(sourceEvents[0]));
    expect(decoded).toEqual({
      ...sourceEvents[0],
      data: Buffer.from(sourceEvents[0].data),
    });
  });

  it("reports the invalid fields without the payload", () => {
    const decode = (): SourceEvent =>
      decodeSourceMessage(
        kafkaMessage(sourceEvents[1], { stream_id: address, data: "zz" })
      );
    expect(decode).toThrowError(/after\.stream_id, after\.data/);
    expect(decode).not.toThrowError(new RegExp(address));
  });

  it("normalizes the log_date written by pg and by Debezium the same way", () => {
    expect(normalizeLogDate("2024-01-01 10:00:00.1+00")).toBe(
      "2024-01-01T10:00:00.100000Z"
    );
    expect(normalizeLogDate("2024-01-01T10:00:00.1Z")).toBe(
      "2024-01-01T10:00:00.100000Z"
    );
    expect(normalizeLogDate("2024-01-01T10:00:00Z")).toBe(
      "2024-01-01T10:00:00.000000Z"
    );
    expect(normalizeLogDate("2024-01-01T10:00:00+02:00")).toBeUndefined();
  });
});

describe("converterConsumer", () => {
  it("writes one V3 for each message and reuses it on redelivery", async () => {
    const eventStore = inMemoryEventStore(sourceEvents);
    const { processMessage, createContact, stats } = consumer(eventStore);

    await processMessage(kafkaMessage(sourceEvents[0]));
    await processMessage(kafkaMessage(sourceEvents[1]));
    await processMessage(kafkaMessage(sourceEvents[1]));

    expect([...eventStore.target.keys()]).toEqual(["10", "11"]);
    expect(eventStore.target.get("10")?.logDate).toBe(
      "2024-01-01T00:00:00.100000Z"
    );
    expect(createContact).toHaveBeenCalledTimes(1);
    expect(stats).toMatchObject({
      processed: 3,
      inserted: 2,
      reused: 1,
      contactsCreated: 1,
    });
  });

  it("rebuilds the stream state after a restart, reusing the persisted contact", async () => {
    const eventStore = inMemoryEventStore(sourceEvents);
    const first = consumer(eventStore);
    await first.processMessage(kafkaMessage(sourceEvents[0]));
    await first.processMessage(kafkaMessage(sourceEvents[1]));

    const restarted = consumer(eventStore);
    const warn = vi.spyOn(genericLogger, "warn");
    await restarted.processMessage(kafkaMessage(sourceEvents[2]));

    expect(eventStore.target.has("12")).toBe(true);
    expect(restarted.createContact).not.toHaveBeenCalled();
    expect(restarted.stats.stateRebuilds).toBe(1);
    // Nothing caught up: the earlier V3 were already written in order.
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it("catches up the earlier versions of an out of order message and verifies them later", async () => {
    const eventStore = inMemoryEventStore(sourceEvents);
    const { processMessage, createContact, stats } = consumer(eventStore);

    const warn = vi.spyOn(genericLogger, "warn");
    // As in a Debezium snapshot, which reads the table in physical order.
    await processMessage(kafkaMessage(sourceEvents[2]));
    await processMessage(kafkaMessage(sourceEvents[0]));
    await processMessage(kafkaMessage(sourceEvents[1]));

    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      "Caught up 2 V3 before their message (versions 0-1), processing version 2"
    );
    warn.mockRestore();

    expect([...eventStore.target.keys()].sort()).toEqual(["10", "11", "12"]);
    expect(createContact).toHaveBeenCalledTimes(1);
    expect(stats).toMatchObject({
      processed: 3,
      inserted: 3,
      caughtUp: 2,
      reused: 2,
      contactsCreated: 1,
    });
  });

  describe("dry run", () => {
    it("converts without writing, also out of order", async () => {
      const eventStore = inMemoryEventStore(sourceEvents);
      const { processMessage, stats } = consumer(eventStore, true);

      for (const event of [sourceEvents[1], sourceEvents[0], sourceEvents[2]]) {
        await processMessage(kafkaMessage(event));
      }

      expect(eventStore.insertTargetEvents).not.toHaveBeenCalled();
      expect(stats).toMatchObject({
        processed: 3,
        inserted: 3,
        caughtUp: 1,
        reused: 1,
        contactsCreated: 1,
        anomalies: {},
      });
    });

    it("counts an anomaly and skips the rest of its stream", async () => {
      const eventStore = inMemoryEventStore(sourceEvents);
      const { processMessage, stats } = consumer(eventStore, true);

      await processMessage(kafkaMessage(sourceEvents[0]));
      await processMessage(
        kafkaMessage(sourceEvents[1], { type: "UnknownEvent" })
      );
      await processMessage(kafkaMessage(sourceEvents[2]));

      expect(stats).toMatchObject({
        processed: 1,
        anomalies: { [conversionErrorCode.unsupportedEvent]: 1 },
        blockedStreams: 1,
        skippedBlocked: 1,
      });
    });

    it("counts an invalid message and goes on", async () => {
      const { processMessage, stats } = consumer(
        inMemoryEventStore(sourceEvents),
        true
      );

      await processMessage(kafkaMessage(sourceEvents[0], { data: "zz" }));

      expect(stats.anomalies).toEqual({
        [conversionErrorCode.invalidSourceMessage]: 1,
      });
    });
  });
});
