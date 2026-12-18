/**
 * Pure comparison logic of the tenant V3 migration check. No I/O here: the
 * queries live in readModelQueries.ts.
 *
 * Differences only carry identifiers (keys, column names, categories): never
 * emails, names or payloads.
 */

export type ReadModelRow = Record<string, unknown>;

const tableDiffKind = {
  missingInV3: "missing_in_v3",
  unexpectedInV3: "unexpected_in_v3",
  changed: "changed",
  duplicatedKeyLegacy: "duplicated_key_legacy",
  duplicatedKeyV3: "duplicated_key_v3",
} as const;
type TableDiffKind = (typeof tableDiffKind)[keyof typeof tableDiffKind];

export const contactCheck = {
  missingContactId: "contact:missing_contact_id",
  unexpectedContactId: "contact:unexpected_contact_id",
  contactNotFound: "contact:contact_not_found",
  emailMismatch: "contact:email_mismatch",
} as const;
type ContactCheck = (typeof contactCheck)[keyof typeof contactCheck];

export const otherCheck = {
  duplicatedSelfcareId: "tenant:duplicated_selfcare_id",
  tenantMailInV3Schema: "schema:tenant_mail_exists_in_v3",
} as const;
type OtherCheck = (typeof otherCheck)[keyof typeof otherCheck];

export type TableCheck = {
  name: TenantTableName;
  keyColumns: readonly string[];
  /** Columns that legitimately differ between legacy and V3. */
  ignoredColumns?: readonly string[];
  /** Applied to both sides before comparing. */
  valueNormalizers?: Readonly<Record<string, (value: unknown) => unknown>>;
};

/**
 * The V3 converter writes `onboardedAt = new Date(0)` for tenants without an
 * onboarding date, while the legacy readmodel stores NULL. A real onboarding
 * date can never be the Unix epoch.
 */
export const epochAsNull = (value: unknown): unknown =>
  value instanceof Date && value.getTime() === 0 ? null : value;

const tenantTableChecksList = [
  {
    name: "tenant",
    keyColumns: ["id"],
    // contact_id only exists meaningfully in V3: it is verified separately
    ignoredColumns: ["contact_id"],
    valueNormalizers: { onboarded_at: epochAsNull },
  },
  {
    name: "tenant_certified_attribute",
    keyColumns: ["tenant_id", "attribute_id"],
  },
  {
    name: "tenant_certified_discrete_attribute",
    keyColumns: ["tenant_id", "attribute_id"],
  },
  {
    name: "tenant_declared_attribute",
    keyColumns: ["tenant_id", "attribute_id"],
  },
  {
    name: "tenant_verified_attribute",
    keyColumns: ["tenant_id", "attribute_id"],
  },
  {
    name: "tenant_verified_attribute_verifier",
    keyColumns: [
      "tenant_id",
      "tenant_verified_attribute_id",
      "tenant_verifier_id",
      "verification_date",
    ],
  },
  {
    name: "tenant_verified_attribute_revoker",
    keyColumns: [
      "tenant_id",
      "tenant_verified_attribute_id",
      "tenant_revoker_id",
      "verification_date",
      "revocation_date",
    ],
  },
  { name: "tenant_feature", keyColumns: ["tenant_id", "kind"] },
  { name: "tenant_remote_id", keyColumns: ["tenant_id", "origin"] },
] as const satisfies ReadonlyArray<Omit<TableCheck, "name"> & { name: string }>;

type TenantTableName = (typeof tenantTableChecksList)[number]["name"];

export const tenantTableChecks: readonly TableCheck[] = tenantTableChecksList;

export const eventStoreCheck = {
  eventMissingInV3: "events:missing_in_v3",
  eventUnexpectedInV3: "events:unexpected_in_v3",
  eventChanged: "events:changed",
} as const;
type EventStoreCheck = (typeof eventStoreCheck)[keyof typeof eventStoreCheck];

export const projectionName = {
  legacy: "readmodel_legacy",
  v3: "readmodel_v3",
} as const;
type ProjectionName = (typeof projectionName)[keyof typeof projectionName];

const finalVersionKind = {
  missingRow: "missing_row",
  versionMismatch: "version_mismatch",
  unexpectedRow: "unexpected_row",
} as const;
type FinalVersionKind =
  (typeof finalVersionKind)[keyof typeof finalVersionKind];

type DifferenceCheck =
  | `${TenantTableName}:${TableDiffKind}`
  | `final_version:${ProjectionName}:${FinalVersionKind}`
  | ContactCheck
  | EventStoreCheck
  | OtherCheck;

export type Difference = {
  check: DifferenceCheck;
  key: string;
  columns?: string[];
};

/** Tables that must exist in the V3 schema. */
export const requiredV3Tables: readonly string[] = tenantTableChecks.map(
  ({ name }) => name
);

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (Array.isArray(value)) {
    return value.map(normalizeValue);
  }
  if (value !== null && typeof value === "object") {
    return Object.keys(value as Record<string, unknown>)
      .sort()
      .reduce<Record<string, unknown>>((result, key) => {
        result[key] = normalizeValue((value as Record<string, unknown>)[key]);
        return result;
      }, {});
  }
  return value;
}

function prepareRow(row: ReadModelRow, check: TableCheck): ReadModelRow {
  return Object.fromEntries(
    Object.entries(row)
      .filter(([column]) => !(check.ignoredColumns ?? []).includes(column))
      .map(([column, value]) => {
        const normalizer = check.valueNormalizers?.[column];
        return [column, normalizeValue(normalizer ? normalizer(value) : value)];
      })
  );
}

function rowKey(row: ReadModelRow, keyColumns: readonly string[]): string {
  return keyColumns
    .map((column) => String(normalizeValue(row[column])))
    .join("/");
}

type IndexedRows = {
  byKey: Map<string, ReadModelRow>;
  duplicatedKeys: Set<string>;
};

function indexRows(rows: ReadModelRow[], check: TableCheck): IndexedRows {
  const byKey = new Map<string, ReadModelRow>();
  const duplicatedKeys = new Set<string>();
  for (const row of rows) {
    const key = rowKey(row, check.keyColumns);
    if (byKey.has(key)) {
      duplicatedKeys.add(key);
    }
    byKey.set(key, prepareRow(row, check));
  }
  return { byKey, duplicatedKeys };
}

function changedColumns(a: ReadModelRow, b: ReadModelRow): string[] {
  return [...new Set([...Object.keys(a), ...Object.keys(b)])]
    .filter((column) => JSON.stringify(a[column]) !== JSON.stringify(b[column]))
    .sort();
}

/**
 * Compares legacy and V3 rows of one table by key. Reports rows missing in V3,
 * rows present only in V3, rows that changed (with the names of the changed
 * columns) and keys that are not unique.
 */
export function diffRows(
  check: TableCheck,
  legacyRows: ReadModelRow[],
  v3Rows: ReadModelRow[],
  /** Tenants whose metadata_version legitimately differs (see StreamFinalState.legacyVersion). */
  ignoreMetadataVersionOf: ReadonlySet<string> = new Set()
): Difference[] {
  const legacy = indexRows(legacyRows, check);
  const v3 = indexRows(v3Rows, check);
  const prefix = check.name;
  const differences: Difference[] = [];

  for (const key of legacy.duplicatedKeys) {
    differences.push({
      check: `${prefix}:${tableDiffKind.duplicatedKeyLegacy}`,
      key,
    });
  }
  for (const key of v3.duplicatedKeys) {
    differences.push({
      check: `${prefix}:${tableDiffKind.duplicatedKeyV3}`,
      key,
    });
  }

  for (const [key, legacyRow] of legacy.byKey) {
    const v3Row = v3.byKey.get(key);
    if (!v3Row) {
      differences.push({
        check: `${prefix}:${tableDiffKind.missingInV3}`,
        key,
      });
      continue;
    }
    const tenantId = String(
      legacyRow[check.name === "tenant" ? "id" : "tenant_id"]
    );
    const columns = changedColumns(legacyRow, v3Row).filter(
      (column) =>
        column !== "metadata_version" || !ignoreMetadataVersionOf.has(tenantId)
    );
    if (columns.length > 0) {
      differences.push({
        check: `${prefix}:${tableDiffKind.changed}`,
        key,
        columns,
      });
    }
  }
  for (const key of v3.byKey.keys()) {
    if (!legacy.byKey.has(key)) {
      differences.push({
        check: `${prefix}:${tableDiffKind.unexpectedInV3}`,
        key,
      });
    }
  }
  return differences;
}

export type LegacyContactEmail = {
  tenantId: string;
  address: string;
  createdAt: Date;
};

export type V3TenantContact = {
  tenantId: string;
  contactId: string | null;
};

/**
 * Verifies the V3 contact references against the legacy readmodel: the
 * expected contact is the CONTACT_EMAIL with the latest createdAt (when two
 * addresses tie, any of them is accepted: the converter blocks on real ties).
 *
 * @param contactEmails contact id -> address found in the contact DB
 * @param legacyTenantIds only tenants present in the legacy readmodel are
 * checked: the others are already reported as unexpected rows
 */
export function checkContacts(
  v3Tenants: readonly V3TenantContact[],
  legacyContactEmails: readonly LegacyContactEmail[],
  legacyTenantIds: ReadonlySet<string>,
  contactEmails: ReadonlyMap<string, string>
): Difference[] {
  const expectedByTenant = new Map<string, string[]>();
  const latestByTenant = new Map<string, number>();
  for (const { tenantId, address, createdAt } of legacyContactEmails) {
    const time = createdAt.getTime();
    const latest = latestByTenant.get(tenantId);
    if (latest === undefined || time > latest) {
      latestByTenant.set(tenantId, time);
      expectedByTenant.set(tenantId, [address]);
    } else if (time === latest) {
      expectedByTenant.get(tenantId)?.push(address);
    }
  }

  const differences: Difference[] = [];
  for (const { tenantId, contactId } of v3Tenants) {
    if (!legacyTenantIds.has(tenantId)) {
      continue;
    }
    const expected = expectedByTenant.get(tenantId) ?? [];
    if (contactId === null) {
      if (expected.length > 0) {
        differences.push({
          check: contactCheck.missingContactId,
          key: tenantId,
        });
      }
      continue;
    }
    if (expected.length === 0) {
      differences.push({
        check: contactCheck.unexpectedContactId,
        key: `${tenantId}/${contactId}`,
      });
      continue;
    }
    const address = contactEmails.get(contactId);
    if (address === undefined) {
      differences.push({
        check: contactCheck.contactNotFound,
        key: `${tenantId}/${contactId}`,
      });
    } else if (!expected.includes(address)) {
      differences.push({
        check: contactCheck.emailMismatch,
        key: `${tenantId}/${contactId}`,
      });
    }
  }
  return differences;
}

export type TenantSelfcare = {
  tenantId: string;
  selfcareId: string | null;
};

/** A selfcareId must belong to a single live tenant. */
export function findDuplicatedSelfcareIds(
  tenants: readonly TenantSelfcare[]
): Difference[] {
  const bySelfcareId = new Map<string, string[]>();
  for (const { tenantId, selfcareId } of tenants) {
    if (selfcareId) {
      const tenantIds = bySelfcareId.get(selfcareId);
      if (tenantIds) {
        tenantIds.push(tenantId);
      } else {
        bySelfcareId.set(selfcareId, [tenantId]);
      }
    }
  }
  return [...bySelfcareId.entries()]
    .filter(([, tenantIds]) => tenantIds.length > 1)
    .map(([selfcareId, tenantIds]) => ({
      check: otherCheck.duplicatedSelfcareId,
      key: `${selfcareId}: ${tenantIds.sort().join(",")}`,
    }));
}

export type StreamFinalState = {
  streamId: string;
  /** Version of the last event of the stream in the source event store. */
  version: number;
  /** True if the last event of the stream deletes the tenant. */
  deleted: boolean;
  /**
   * Version the legacy projection reaches. It differs from `version` when the
   * stream ends with V1 SelfcareMappingDeleted events: the legacy writer
   * consumes them without touching the row, the V3 writer upserts the tenant
   * and records their version. Defaults to `version`.
   */
  legacyVersion?: number;
};

export type ProjectionTenant = { id: string; metadataVersion: number };

/**
 * A projection must hold, for every stream, the tenant at the final version
 * of the source event store, or no tenant if the stream ends with a deletion.
 */
export function checkFinalVersions(
  projection: ProjectionName,
  finals: readonly StreamFinalState[],
  tenants: readonly ProjectionTenant[]
): Difference[] {
  const tenantsById = new Map(tenants.map((t) => [t.id, t.metadataVersion]));
  const streamIds = new Set(finals.map(({ streamId }) => streamId));
  const differences: Difference[] = [];

  for (const {
    streamId,
    version: finalVersion,
    legacyVersion,
    deleted,
  } of finals) {
    const version =
      projection === projectionName.legacy
        ? (legacyVersion ?? finalVersion)
        : finalVersion;
    const found = tenantsById.get(streamId);
    if (deleted) {
      if (found !== undefined) {
        differences.push({
          check: `final_version:${projection}:${finalVersionKind.unexpectedRow}`,
          key: streamId,
        });
      }
    } else if (found === undefined) {
      differences.push({
        check: `final_version:${projection}:${finalVersionKind.missingRow}`,
        key: streamId,
      });
    } else if (found !== version) {
      differences.push({
        check: `final_version:${projection}:${finalVersionKind.versionMismatch}`,
        key: `${streamId} expected=${version} found=${found}`,
      });
    }
  }
  for (const id of tenantsById.keys()) {
    if (!streamIds.has(id)) {
      differences.push({
        check: `final_version:${projection}:${finalVersionKind.unexpectedRow}`,
        key: id,
      });
    }
  }
  return differences;
}
