import { StateAdapterError } from "./adapters/state.js";
import { codecKey, DecodedEvent, Domain, EncodableEvent } from "./domains.js";
import {
  eventDecodingError,
  stateReconstructionError,
  unknownEventTypeError,
  verificationError,
} from "./errors.js";
import { ReplacementRule } from "./rules.js";
import { Occurrence, redactMessage } from "./walker.js";

/** A row of an event store table. */
export type StoredEvent = {
  streamId: string;
  version: number;
  type: string;
  eventVersion: number;
  data: Uint8Array;
};

/** An occurrence in a field outside the allowlist, left unchanged. */
type OutOfAllowlistOccurrence = Pick<Occurrence, "qualifiedField" | "path"> & {
  version: number;
};

export type PayloadUpdate = { version: number; data: Uint8Array };

export type StreamPlan = {
  streamId: string;
  /** The head of the stream, the version expected by the maintenance. */
  headVersion: number;
  /** The historical payloads to rewrite. */
  updates: PayloadUpdate[];
  outOfAllowlist: OutOfAllowlistOccurrence[];
  /** Whether the payload at the head version changes too. */
  headPayloadChanged: boolean;
  /** Whether the stream already has a maintenance of this remediation. */
  alreadyRemediated: boolean;
  /** Present iff there are updates: the maintenance to append. */
  maintenance: EncodableEvent | undefined;
};

/**
 * Decodes the events of a stream with the codec of their type and version.
 * The events must be ordered by version.
 */
export function decodeStream(
  domain: Domain,
  events: readonly StoredEvent[]
): DecodedEvent[] {
  return events.map(({ streamId, version, type, eventVersion, data }) => {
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
  });
}

export function reconstructOrFail(
  domain: Domain,
  streamId: string,
  events: readonly DecodedEvent[]
): ReturnType<Domain["reconstruct"]> {
  try {
    return domain.reconstruct(events);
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
  domain.maintenanceTypes.has(event.type) &&
  (event.data as { remediationId?: string }).remediationId === remediationId;

/**
 * Plans the remediation of a stream, from version 0 to its head V: the
 * payloads to rewrite, the occurrences left in place and the maintenance
 * with the remediated state. Pure: it reads and writes nothing.
 *
 * The state is rebuilt from the redacted events, so it never carries the
 * searched texts in the allowlisted fields. A stream without anything to
 * rewrite gets no maintenance: this is what keeps a rerun with the same
 * input from appending a maintenance to streams already remediated.
 */
export function planStream({
  domain,
  streamId,
  events,
  rules,
  remediationId,
}: {
  domain: Domain;
  streamId: string;
  events: readonly StoredEvent[];
  rules: readonly ReplacementRule[];
  remediationId: string;
}): StreamPlan {
  const decoded = decodeStream(domain, events);
  const headVersion = decoded.at(-1)?.version ?? -1;
  const updates: PayloadUpdate[] = [];
  const outOfAllowlist: OutOfAllowlistOccurrence[] = [];

  for (const event of decoded) {
    const { changed, occurrences } = redactMessage(
      event.messageType,
      event.data,
      rules
    );
    occurrences
      .filter(({ replaced }) => !replaced)
      .forEach(({ qualifiedField, path }) =>
        outOfAllowlist.push({ version: event.version, qualifiedField, path })
      );
    if (changed) {
      const data = event.messageType.toBinary(event.data);
      assertRedacted(domain, streamId, event.messageType, data, rules);
      updates.push({ version: event.version, data });
    }
  }

  const alreadyRemediated = decoded.some((event) =>
    isMaintenanceOf(domain, event, remediationId)
  );

  if (updates.length === 0) {
    return {
      streamId,
      headVersion,
      updates,
      outOfAllowlist,
      headPayloadChanged: false,
      alreadyRemediated,
      maintenance: undefined,
    };
  }

  const reconstruction = reconstructOrFail(domain, streamId, decoded);
  const maintenance = reconstruction.toMaintenance(remediationId);
  // The state comes from redacted events; redacting it again is a check
  // that also covers values derived by the converters.
  redactMessage(maintenance.messageType, maintenance.data, rules);
  assertRedacted(
    domain,
    streamId,
    maintenance.messageType,
    maintenance.messageType.toBinary(maintenance.data),
    rules
  );

  return {
    streamId,
    headVersion,
    updates,
    outOfAllowlist,
    headPayloadChanged: updates.some(({ version }) => version === headVersion),
    alreadyRemediated,
    maintenance,
  };
}

/**
 * Validates a rewritten payload: it decodes with the same codec and no
 * allowlisted field still contains a searched text.
 */
function assertRedacted(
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
  const { changed } = redactMessage(messageType, decoded, rules);
  if (changed) {
    throw verificationError(
      domain.name,
      streamId,
      "an allowlisted field still contains a searched text"
    );
  }
}
