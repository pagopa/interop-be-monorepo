/* eslint-disable @typescript-eslint/explicit-function-return-type */

/**
 * Remediation maintenance events (Maintenance*Remediated) carry the full,
 * remediated state of an entity, together with a `deleted` flag telling
 * whether the entity had already been deleted.
 *
 * Analytics rows of deleted entities are kept (logical delete), so the
 * remediated data must be written while preserving `deleted = true`:
 * the MERGE into the target tables overwrites every column with the staging
 * values, and `deleted` defaults to false in the staging rows.
 */
export function markRowAsDeleted<T extends object>(
  row: T,
  deleted: boolean
): T {
  return deleted ? { ...row, deleted: true } : row;
}

/**
 * Same as markRowAsDeleted, applied to an "items" object whose values are
 * single rows, arrays of rows or undefined (e.g. AgreementItemsSchema).
 */
export function markItemsAsDeleted<T extends object>(
  items: T,
  deleted: boolean
): T {
  if (!deleted) {
    return items;
  }
  return Object.fromEntries(
    Object.entries(items).map(([key, value]) => [
      key,
      Array.isArray(value)
        ? value.map((row: object) => markRowAsDeleted(row, true))
        : value !== null && typeof value === "object"
          ? markRowAsDeleted(value, true)
          : value,
    ])
  ) as T;
}
