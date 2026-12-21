import { StateAdapterError } from "./adapters/state.js";
import { codecKey, DecodedEvent, Domain, EncodableEvent } from "./domains.js";
import {
  eventDecodingError,
  stateReconstructionError,
  unknownEventTypeError,
  verificationError,
} from "./errors.js";
import { ReplacementRule } from "./rules.js";
import { OccurrenceLocation, redactMessageInPlace } from "./walker.js";

export type StoredEvent = {
  streamId: string;
  version: number;
  type: string;
  eventVersion: number;
  data: Uint8Array;
};

type OutOfAllowlistOccurrence = Pick<
  OccurrenceLocation,
  "qualifiedField" | "path"
> & {
  version: number;
};

export type PayloadUpdate = { version: number; data: Uint8Array };

type NothingToRemediate = {
  kind: "nothingToRemediate";
  streamId: string;
  outOfAllowlist: OutOfAllowlistOccurrence[];
  alreadyRemediated: boolean;
};

export type Remediation = {
  kind: "remediate";
  streamId: string;
  outOfAllowlist: OutOfAllowlistOccurrence[];
  headVersion: number;
  rewrittenPayloads: PayloadUpdate[];
  headPayloadRewritten: boolean;
  maintenance: EncodableEvent;
};

export type StreamPlan = NothingToRemediate | Remediation;

export function decodeStream(
  domain: Domain,
  eventsOrderedByVersion: readonly StoredEvent[]
): DecodedEvent[] {
  return eventsOrderedByVersion.map(
    ({ streamId, version, type, eventVersion, data }) => {
      const messageType = domain.codecs.get(codecKey(eventVersion, type));
      if (messageType === undefined) {
        throw unknownEventTypeError(
          domain.name,
          streamId,
          version,
          type,
          eventVersion
        );
      }
      try {
        return {
          version,
          type,
          eventVersion,
          messageType,
          data: messageType.fromBinary(data),
        };
      } catch {
        throw eventDecodingError(domain.name, streamId, version, type);
      }
    }
  );
}

export function reconstructOrFail(
  domain: Domain,
  streamId: string,
  events: readonly DecodedEvent[]
): ReturnType<Domain["reconstructStateAtHead"]> {
  try {
    return domain.reconstructStateAtHead(events);
  } catch (error) {
    const reason =
      error instanceof StateAdapterError
        ? error.reason
        : "conversion of the payloads failed";
    throw stateReconstructionError(
      domain.name,
      streamId,
      events.at(-1)?.version ?? -1,
      reason
    );
  }
}

const isMaintenanceOf = (
  domain: Domain,
  event: DecodedEvent,
  remediationId: string
): boolean =>
  domain.maintenanceEventTypes.has(event.type) &&
  (event.data as { remediationId?: string }).remediationId === remediationId;

type PlanStreamParams = {
  domain: Domain;
  streamId: string;
  events: readonly StoredEvent[];
  rules: readonly ReplacementRule[];
  remediationId: string;
};

export function planStream({
  domain,
  streamId,
  events,
  rules,
  remediationId,
}: PlanStreamParams): StreamPlan {
  const decoded = decodeStream(domain, events);
  const { rewrittenPayloads, outOfAllowlist } = redactHistoryInPlace(
    domain,
    streamId,
    decoded,
    rules
  );

  if (rewrittenPayloads.length === 0) {
    return {
      kind: "nothingToRemediate",
      streamId,
      outOfAllowlist,
      alreadyRemediated: decoded.some((event) =>
        isMaintenanceOf(domain, event, remediationId)
      ),
    };
  }

  const headVersion = decoded.at(-1)?.version ?? -1;
  const stateFromRedactedHistory = reconstructOrFail(domain, streamId, decoded);
  const maintenance = stateFromRedactedHistory.toMaintenance(remediationId);
  redactAndAssertMaintenance(domain, streamId, maintenance, rules);

  return {
    kind: "remediate",
    streamId,
    outOfAllowlist,
    headVersion,
    rewrittenPayloads,
    headPayloadRewritten: rewrittenPayloads.some(
      ({ version }) => version === headVersion
    ),
    maintenance,
  };
}

function redactHistoryInPlace(
  domain: Domain,
  streamId: string,
  decoded: readonly DecodedEvent[],
  rules: readonly ReplacementRule[]
): {
  rewrittenPayloads: PayloadUpdate[];
  outOfAllowlist: OutOfAllowlistOccurrence[];
} {
  const rewrittenPayloads: PayloadUpdate[] = [];
  const outOfAllowlist: OutOfAllowlistOccurrence[] = [];

  for (const event of decoded) {
    const { anyValueReplaced, occurrences } = redactMessageInPlace(
      event.messageType,
      event.data,
      rules
    );
    occurrences
      .filter(({ replaced }) => !replaced)
      .forEach(({ qualifiedField, path }) =>
        outOfAllowlist.push({ version: event.version, qualifiedField, path })
      );
    if (anyValueReplaced) {
      const data = event.messageType.toBinary(event.data);
      assertDecodableAndRedacted(
        domain,
        streamId,
        event.messageType,
        data,
        rules
      );
      rewrittenPayloads.push({ version: event.version, data });
    }
  }
  return { rewrittenPayloads, outOfAllowlist };
}

function redactAndAssertMaintenance(
  domain: Domain,
  streamId: string,
  maintenance: EncodableEvent,
  rules: readonly ReplacementRule[]
): void {
  redactMessageInPlace(maintenance.messageType, maintenance.data, rules);
  assertDecodableAndRedacted(
    domain,
    streamId,
    maintenance.messageType,
    maintenance.messageType.toBinary(maintenance.data),
    rules
  );
}

function assertDecodableAndRedacted(
  domain: Domain,
  streamId: string,
  messageType: DecodedEvent["messageType"],
  data: Uint8Array,
  rules: readonly ReplacementRule[]
): void {
  let decoded: object;
  try {
    decoded = messageType.fromBinary(data);
  } catch {
    throw verificationError(domain.name, streamId, "payload not decodable");
  }
  const { anyValueReplaced } = redactMessageInPlace(
    messageType,
    decoded,
    rules
  );
  if (anyValueReplaced) {
    throw verificationError(
      domain.name,
      streamId,
      "an allowlisted field still contains a searched text"
    );
  }
}
