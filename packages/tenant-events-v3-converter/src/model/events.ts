import { ContactId, Tenant } from "pagopa-interop-models";

/** A row of the source event store (V1/V2), as read from `tenant.events`. */
export type SourceEvent = {
  sequenceNum: string;
  streamId: string;
  version: number;
  correlationId: string | null;
  type: string;
  eventVersion: number;
  data: Uint8Array;
  // Kept as text: a JS Date would drop the microseconds of log_date.
  logDate: string;
};

/** A row of the target event store `tenant_v3.events`. */
export type TargetEvent = {
  sequenceNum: string;
  streamId: string;
  version: number;
  correlationId: string | null;
  type: string;
  eventVersion: 3;
  data: Uint8Array;
  // Kept as text: a JS Date would drop the microseconds of log_date.
  logDate: string;
};

/**
 * What the converter remembers of a stream between two events. `tenant`
 * keeps the legacy mails, needed to interpret the next V1 input; it is
 * undefined after a deletion. `contact` identifies the current contact by the
 * createdAt of its CONTACT_EMAIL, never by the mailId.
 */
export type StreamState = {
  lastVersion: number;
  tenant: Tenant | undefined;
  contact: { id: ContactId; createdAt: number } | undefined;
};
