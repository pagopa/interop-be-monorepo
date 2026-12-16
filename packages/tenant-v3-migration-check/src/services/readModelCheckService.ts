import pg from "pg";

export type ReadModelRow = Record<string, unknown>;

const tenantTables = [
  "tenant",
  "tenant_certified_attribute",
  "tenant_certified_discrete_attribute",
  "tenant_declared_attribute",
  "tenant_verified_attribute",
  "tenant_verified_attribute_verifier",
  "tenant_verified_attribute_revoker",
  "tenant_feature",
  "tenant_remote_id",
] as const;

export type TenantTable = (typeof tenantTables)[number];

function quoteIdentifier(identifier: string): string {
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(identifier)) {
    throw new Error("Invalid SQL identifier");
  }
  return `"${identifier}"`;
}

function normalizeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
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

export function canonicalRow(row: ReadModelRow): string {
  return JSON.stringify(normalizeValue(row));
}

export function compareRows(
  legacyRows: ReadModelRow[],
  v3Rows: ReadModelRow[],
  excludedColumns: readonly string[] = []
): number {
  const normalize = (row: ReadModelRow): ReadModelRow =>
    Object.fromEntries(
      Object.entries(normalizeValue(row) as ReadModelRow).filter(
        ([key]) => !excludedColumns.includes(key)
      )
    );

  const getCounts = (rows: ReadModelRow[]): Map<string, number> =>
    rows.reduce((counts, row) => {
      const signature = canonicalRow(normalize(row));
      counts.set(signature, (counts.get(signature) ?? 0) + 1);
      return counts;
    }, new Map<string, number>());

  const legacyCounts = getCounts(legacyRows);
  const v3Counts = getCounts(v3Rows);
  const signatures = new Set([...legacyCounts.keys(), ...v3Counts.keys()]);

  return [...signatures].reduce((differences, signature) => {
    const legacyCount = legacyCounts.get(signature) ?? 0;
    const v3Count = v3Counts.get(signature) ?? 0;
    return differences + Math.abs(legacyCount - v3Count);
  }, 0);
}

export async function readTable(
  pool: pg.Pool,
  schema: string,
  table: TenantTable
): Promise<ReadModelRow[]> {
  const { rows } = await pool.query(
    `SELECT * FROM ${quoteIdentifier(schema)}.${quoteIdentifier(table)}`
  );
  return rows as ReadModelRow[];
}

export async function tenantMailTableExists(
  pool: pg.Pool,
  v3Schema: string
): Promise<boolean> {
  const { rows } = await pool.query<{ exists: boolean }>(
    `SELECT to_regclass($1) IS NOT NULL AS exists`,
    [`${v3Schema}.tenant_mail`]
  );
  return rows[0]?.exists ?? false;
}

export async function readContactIds(
  pool: pg.Pool,
  contactSchema: string,
  contactIds: readonly string[]
): Promise<Set<string>> {
  if (contactIds.length === 0) {
    return new Set();
  }
  const { rows } = await pool.query<{ id: string }>(
    `SELECT id::text FROM ${quoteIdentifier(contactSchema)}.${quoteIdentifier("contact")}
     WHERE id = ANY($1::uuid[])`,
    [contactIds]
  );
  return new Set(rows.map(({ id }) => id));
}

export { tenantTables };
