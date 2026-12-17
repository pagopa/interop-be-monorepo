import { randomUUID } from "crypto";
import {
  ContactId,
  MaintenanceTenantDeletedV2,
  MaintenanceTenantUpdatedV2,
  Tenant,
  TenantCreatedV1,
  TenantDeletedV1,
  TenantEventV3,
  TenantMail,
  TenantMailAddedV2,
  TenantMailDeletedV2,
  TenantMailKindV1,
  TenantOnboardedV2,
  TenantParentUpdatedV2,
  TenantUpdatedV1,
  TenantV1,
  TenantId,
  TenantV3,
  generateId,
  tenantMailKind,
  toTenantV2,
  unsafeBrandId,
} from "pagopa-interop-models";
import { describe, expect, it, vi } from "vitest";

import { convertEvent } from "../src/converter/convertEvent.js";
import { conversionErrorCode } from "../src/model/errors.js";
import { SourceEvent, StreamState, TargetEvent } from "../src/model/events.js";

const streamId = generateId();
const createdAt = new Date("2023-01-01T00:00:00Z");
const contactA = "contact-a@example.com";
const contactB = "contact-b@example.com";

const mail = (
  kind: TenantMail["kind"],
  address: string,
  at: string
): TenantMail => ({
  // As in the source, the id is derived from the address only.
  id: `id-${address}`,
  kind,
  address,
  createdAt: new Date(at),
});

const tenant = (mails: TenantMail[]): Tenant => ({
  id: unsafeBrandId(streamId),
  kind: "PA",
  selfcareId: generateId(),
  externalId: { origin: "IPA", value: "test" },
  features: [],
  attributes: [],
  createdAt,
  onboardedAt: createdAt,
  mails,
  name: "Test tenant",
});

const tenantV1 = (
  mails: Array<{ kind: TenantMailKindV1; address: string; at: string }>
): TenantV1 => ({
  id: streamId,
  externalId: { origin: "IPA", value: "test" },
  features: [],
  attributes: [],
  createdAt: BigInt(createdAt.getTime()),
  mails: mails.map((m) => ({
    kind: m.kind,
    address: m.address,
    createdAt: BigInt(new Date(m.at).getTime()),
    id: `id-${m.address}`,
  })),
});

// eslint-disable-next-line max-params
const source = (
  version: number,
  type: string,
  eventVersion: number,
  data: Uint8Array
): SourceEvent => ({
  sequenceNum: String(100 + version),
  streamId,
  version,
  correlationId: null,
  type,
  eventVersion,
  data,
  logDate: "2024-01-01 00:00:00.123456+00",
});

const v2Mail = (
  version: number,
  type: "TenantMailAdded" | "TenantMailDeleted",
  mails: TenantMail[]
): SourceEvent =>
  source(
    version,
    type,
    2,
    type === "TenantMailAdded"
      ? TenantMailAddedV2.toBinary({
          mailId: "irrelevant",
          tenant: toTenantV2(tenant(mails)),
        })
      : TenantMailDeletedV2.toBinary({
          mailId: "irrelevant",
          tenant: toTenantV2(tenant(mails)),
        })
  );

const decode = (event: TargetEvent): { tenant?: TenantV3 } & object => {
  const raw = { type: event.type, event_version: 3, data: event.data };
  return TenantEventV3.parse(raw).data;
};

const containsAddress = (event: TargetEvent): boolean =>
  [contactA, contactB].some((address) =>
    Buffer.from(event.data).includes(Buffer.from(address))
  );

const contactsStore = (): {
  createContact: (email: string) => Promise<ContactId>;
  emails: Map<ContactId, string>;
} => {
  const emails = new Map<ContactId, string>();
  return {
    emails,
    createContact: vi.fn(async (email: string) => {
      const id = unsafeBrandId<ContactId>(randomUUID());
      emails.set(id, email);
      return id;
    }),
  };
};

async function convertAll(
  events: SourceEvent[],
  createContact: (email: string) => Promise<ContactId>
): Promise<TargetEvent[]> {
  // eslint-disable-next-line functional/no-let
  let state: StreamState | undefined;
  const converted: TargetEvent[] = [];
  for (const event of events) {
    const result = await convertEvent(state, event, {
      createContact,
      existing: undefined,
    });
    state = result.state;
    converted.push(result.event);
  }
  return converted;
}

describe("convertEvent", () => {
  it("converts a V1 TenantCreated without selfcareId into LegacyTenantCreated", async () => {
    const { createContact } = contactsStore();
    const [event] = await convertAll(
      [
        source(
          0,
          "TenantCreated",
          1,
          TenantCreatedV1.toBinary({ tenant: tenantV1([]) })
        ),
      ],
      createContact
    );

    expect(event.type).toBe("LegacyTenantCreated");
    expect(event.eventVersion).toBe(3);
    expect(event.logDate).toBe("2024-01-01 00:00:00.123456+00");
    expect(decode(event).tenant?.selfcareId).toBe("");
    expect(decode(event).tenant?.contactId).toBeUndefined();
    expect(createContact).not.toHaveBeenCalled();
  });

  it("creates a contact when a V1 TenantUpdated introduces one, without keeping the address", async () => {
    const { createContact, emails } = contactsStore();
    const events = await convertAll(
      [
        source(
          0,
          "TenantCreated",
          1,
          TenantCreatedV1.toBinary({ tenant: tenantV1([]) })
        ),
        source(
          1,
          "TenantUpdated",
          1,
          TenantUpdatedV1.toBinary({
            tenant: tenantV1([
              {
                kind: TenantMailKindV1.CONTACT_EMAIL,
                address: contactA,
                at: "2023-02-01T00:00:00Z",
              },
            ]),
          })
        ),
      ],
      createContact
    );

    expect(events[1].type).toBe("LegacyTenantUpdated");
    const contactId = decode(events[1]).tenant?.contactId;
    expect(emails.get(unsafeBrandId(contactId ?? ""))).toBe(contactA);
    expect(events.some(containsAddress)).toBe(false);
  });

  it("maps V2 mail events by the current contact, comparing createdAt and not mailId", async () => {
    const { createContact, emails } = contactsStore();
    const first = mail(
      tenantMailKind.ContactEmail,
      contactA,
      "2024-02-01T00:00:00Z"
    );
    // Same address, hence same id, but a digital address: not a contact.
    const digital = mail(
      tenantMailKind.DigitalAddress,
      contactA,
      "2024-03-01T00:00:00Z"
    );
    const second = mail(
      tenantMailKind.ContactEmail,
      contactB,
      "2024-04-01T00:00:00Z"
    );

    const events = await convertAll(
      [
        source(
          0,
          "TenantOnboarded",
          2,
          TenantOnboardedV2.toBinary({
            tenant: toTenantV2(tenant([])),
          })
        ),
        v2Mail(1, "TenantMailAdded", [first]),
        v2Mail(2, "TenantMailAdded", [first, digital]),
        v2Mail(3, "TenantMailAdded", [first, digital, second]),
        v2Mail(4, "TenantMailDeleted", [first, digital]),
        v2Mail(5, "TenantMailDeleted", [digital]),
      ],
      createContact
    );

    expect(events.map((e) => e.type)).toEqual([
      "TenantOnboarded",
      "TenantContactAdded",
      "LegacyTenantMailAdded",
      "TenantContactAdded",
      "LegacyTenantMailDeleted",
      "TenantContactDeleted",
    ]);
    const contactIds = events.map((e) => decode(e).tenant?.contactId);
    expect(emails.get(unsafeBrandId(contactIds[1] ?? ""))).toBe(contactA);
    expect(contactIds[2]).toBe(contactIds[1]);
    expect(emails.get(unsafeBrandId(contactIds[3] ?? ""))).toBe(contactB);
    // Removing the newest contact makes the previous one current again,
    // under a new reference.
    expect(emails.get(unsafeBrandId(contactIds[4] ?? ""))).toBe(contactA);
    expect(contactIds[4]).not.toBe(contactIds[1]);
    expect(contactIds[5]).toBeUndefined();
    expect(decode(events[5])).toMatchObject({ contactId: contactIds[4] });
    expect(createContact).toHaveBeenCalledTimes(3);
    expect(events.some(containsAddress)).toBe(false);
  });

  it("creates a new contact when the address changes keeping the createdAt", async () => {
    const { createContact, emails } = contactsStore();
    const at = "2024-02-01T00:00:00Z";

    const events = await convertAll(
      [
        source(
          0,
          "TenantOnboarded",
          2,
          TenantOnboardedV2.toBinary({
            tenant: toTenantV2(
              tenant([mail(tenantMailKind.ContactEmail, contactA, at)])
            ),
          })
        ),
        // The maintenance update replaces the mails with those of the
        // request: new address, same createdAt.
        source(
          1,
          "MaintenanceTenantUpdated",
          2,
          MaintenanceTenantUpdatedV2.toBinary({
            tenant: toTenantV2(
              tenant([mail(tenantMailKind.ContactEmail, contactB, at)])
            ),
          })
        ),
      ],
      createContact
    );

    const contactIds = events.map((e) => decode(e).tenant?.contactId);
    expect(emails.get(unsafeBrandId(contactIds[0] ?? ""))).toBe(contactA);
    expect(emails.get(unsafeBrandId(contactIds[1] ?? ""))).toBe(contactB);
    expect(createContact).toHaveBeenCalledTimes(2);
    expect(events.some(containsAddress)).toBe(false);
  });

  it("keeps the parent and root tenant of a V2 TenantParentUpdated", async () => {
    const { createContact } = contactsStore();
    const parentTenantId = unsafeBrandId<TenantId>(generateId());
    const rootTenantId = unsafeBrandId<TenantId>(generateId());
    const contact = mail(
      tenantMailKind.ContactEmail,
      contactA,
      "2024-02-01T00:00:00Z"
    );

    const events = await convertAll(
      [
        source(
          0,
          "TenantOnboarded",
          2,
          TenantOnboardedV2.toBinary({
            tenant: toTenantV2(tenant([contact])),
          })
        ),
        source(
          1,
          "TenantParentUpdated",
          2,
          TenantParentUpdatedV2.toBinary({
            tenant: toTenantV2({
              ...tenant([contact]),
              parentTenantId,
              rootTenantId,
            }),
          })
        ),
      ],
      createContact
    );

    expect(events[1].type).toBe("TenantParentUpdated");
    expect(decode(events[1]).tenant).toMatchObject({
      parentTenantId,
      rootTenantId,
      contactId: decode(events[0]).tenant?.contactId,
    });
    expect(createContact).toHaveBeenCalledTimes(1);
    expect(events.some(containsAddress)).toBe(false);
  });

  it("converts a stream recreated after a V1 TenantDeleted", async () => {
    const { createContact } = contactsStore();
    const created = TenantCreatedV1.toBinary({ tenant: tenantV1([]) });
    const events = await convertAll(
      [
        source(0, "TenantCreated", 1, created),
        source(
          1,
          "TenantDeleted",
          1,
          TenantDeletedV1.toBinary({ tenantId: streamId })
        ),
        source(2, "TenantCreated", 1, created),
      ],
      createContact
    );

    expect(events.map((e) => e.type)).toEqual([
      "LegacyTenantCreated",
      "LegacyTenantDeleted",
      "LegacyTenantCreated",
    ]);
  });

  it("stops on a version gap", async () => {
    const { createContact } = contactsStore();
    await expect(
      convertEvent(
        undefined,
        source(
          1,
          "TenantCreated",
          1,
          TenantCreatedV1.toBinary({ tenant: tenantV1([]) })
        ),
        { createContact, existing: undefined }
      )
    ).rejects.toMatchObject({ code: conversionErrorCode.versionGap });
  });

  it("stops on a V2 MaintenanceTenantDeleted of another tenant", async () => {
    const { createContact } = contactsStore();
    const onboarded = source(
      0,
      "TenantOnboarded",
      2,
      TenantOnboardedV2.toBinary({ tenant: toTenantV2(tenant([])) })
    );
    const { state } = await convertEvent(undefined, onboarded, {
      createContact,
      existing: undefined,
    });

    await expect(
      convertEvent(
        state,
        source(
          1,
          "MaintenanceTenantDeleted",
          2,
          MaintenanceTenantDeletedV2.toBinary({
            tenantId: generateId(),
            tenant: toTenantV2(tenant([])),
          })
        ),
        { createContact, existing: undefined }
      )
    ).rejects.toMatchObject({ code: conversionErrorCode.tenantIdMismatch });
  });

  it("reports a truncated source or persisted payload as an anomaly", async () => {
    const { createContact } = contactsStore();
    const created = TenantCreatedV1.toBinary({ tenant: tenantV1([]) });
    const truncated = created.slice(0, created.length - 5);

    await expect(
      convertEvent(undefined, source(0, "TenantCreated", 1, truncated), {
        createContact,
        existing: undefined,
      })
    ).rejects.toMatchObject({ code: conversionErrorCode.unsupportedEvent });

    const [converted] = await convertAll(
      [source(0, "TenantCreated", 1, created)],
      createContact
    );
    await expect(
      convertEvent(undefined, source(0, "TenantCreated", 1, created), {
        createContact,
        existing: {
          ...converted,
          data: converted.data.slice(0, converted.data.length - 5),
        },
      })
    ).rejects.toMatchObject({ code: conversionErrorCode.targetConflict });
  });

  it("reuses an identical persisted V3 without creating a contact again", async () => {
    const { createContact } = contactsStore();
    const onboarded = source(
      0,
      "TenantOnboarded",
      2,
      TenantOnboardedV2.toBinary({
        tenant: toTenantV2(tenant([])),
      })
    );
    const added = v2Mail(1, "TenantMailAdded", [
      mail(tenantMailKind.ContactEmail, contactA, "2024-02-01T00:00:00Z"),
    ]);
    const firstRun = await convertAll([onboarded, added], createContact);

    const prev = (
      await convertEvent(undefined, onboarded, {
        createContact,
        existing: firstRun[0],
      })
    ).state;
    const rerun = await convertEvent(prev, added, {
      createContact,
      existing: firstRun[1],
    });

    expect(rerun.reused).toBe(true);
    expect(rerun.contactCreated).toBe(false);
    expect(rerun.event).toEqual(firstRun[1]);
    expect(createContact).toHaveBeenCalledTimes(1);

    await expect(
      convertEvent(prev, added, {
        createContact,
        existing: { ...firstRun[1], logDate: "2024-01-02 00:00:00+00" },
      })
    ).rejects.toMatchObject({ code: conversionErrorCode.targetConflict });
  });
});
