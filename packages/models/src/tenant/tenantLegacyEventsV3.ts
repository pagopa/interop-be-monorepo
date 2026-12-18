import { match } from "ts-pattern";
import { z } from "zod";

import {
  LegacyTenantCreatedV3,
  LegacyTenantDeletedV3,
  LegacyTenantMailAddedV3,
  LegacyTenantMailDeletedV3,
  LegacyTenantSelfcareMappingCreatedV3,
  LegacyTenantSelfcareMappingDeletedV3,
  LegacyTenantUpdatedV3,
} from "../gen/v3/tenant/legacyEvents.js";
import { protobufDecoder } from "../protobuf/protobuf.js";
import { assertOpaqueContactId } from "./tenantContact.js";

/**
 * Events that represent the V1/V2 history of a tenant in the V3 format.
 * Only the tenant-events-v3-converter emits them, while it migrates the
 * event store: tenant-process never produces them. They are part of
 * TenantEventV3, so every consumer of the tenant topic receives them.
 */
export const TenantLegacyEventV3 = z.discriminatedUnion("type", [
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantCreated"),
    data: protobufDecoder(LegacyTenantCreatedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantUpdated"),
    data: protobufDecoder(LegacyTenantUpdatedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantDeleted"),
    data: protobufDecoder(LegacyTenantDeletedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantSelfcareMappingCreated"),
    data: protobufDecoder(LegacyTenantSelfcareMappingCreatedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantSelfcareMappingDeleted"),
    data: protobufDecoder(LegacyTenantSelfcareMappingDeletedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantMailAdded"),
    data: protobufDecoder(LegacyTenantMailAddedV3),
  }),
  z.object({
    event_version: z.literal(3),
    type: z.literal("LegacyTenantMailDeleted"),
    data: protobufDecoder(LegacyTenantMailDeletedV3),
  }),
]);
export type TenantLegacyEventV3 = z.infer<typeof TenantLegacyEventV3>;

export function tenantLegacyEventToBinaryDataV3(
  event: TenantLegacyEventV3
): Uint8Array {
  assertOpaqueContactId(event.data.tenant?.contactId);

  return match(event)
    .with({ type: "LegacyTenantCreated" }, ({ data }) =>
      LegacyTenantCreatedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantUpdated" }, ({ data }) =>
      LegacyTenantUpdatedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantDeleted" }, ({ data }) =>
      LegacyTenantDeletedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantSelfcareMappingCreated" }, ({ data }) =>
      LegacyTenantSelfcareMappingCreatedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantSelfcareMappingDeleted" }, ({ data }) =>
      LegacyTenantSelfcareMappingDeletedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantMailAdded" }, ({ data }) =>
      LegacyTenantMailAddedV3.toBinary(data)
    )
    .with({ type: "LegacyTenantMailDeleted" }, ({ data }) =>
      LegacyTenantMailDeletedV3.toBinary(data)
    )
    .exhaustive();
}
