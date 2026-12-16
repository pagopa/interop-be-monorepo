/**
 * State of an entity while walking its stream from version 0 to the head:
 * a complete event replaces the entity, a partial V1 event changes it, a
 * deletion sets `deleted` and keeps the last state before it.
 */
export type EntityState<E> = {
  entity: E | undefined;
  deleted: boolean;
};

export const emptyState = <E>(): EntityState<E> => ({
  entity: undefined,
  deleted: false,
});

/**
 * Raised by the adapters when an event cannot be applied to the current
 * state (e.g. a partial event before any complete one). The reason names
 * only types and identifiers.
 */
export class StateAdapterError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = "StateAdapterError";
  }
}

export function requireEntity<E>(state: EntityState<E>, eventType: string): E {
  if (state.entity === undefined) {
    throw new StateAdapterError(
      `${eventType} applied before any complete state`
    );
  }
  return state.entity;
}

export function requirePresent<T>(
  value: T | undefined,
  field: string,
  eventType: string
): T {
  if (value === undefined) {
    throw new StateAdapterError(`${eventType} without ${field}`);
  }
  return value;
}

export const replaced = <E>(entity: E): EntityState<E> => ({
  entity,
  deleted: false,
});

export const markedDeleted = <E>(entity: E): EntityState<E> => ({
  entity,
  deleted: true,
});

/** Replaces the item with the same id, or appends it. */
export function upsertBy<T, K>(
  items: readonly T[],
  item: T,
  key: (item: T) => K
): T[] {
  const id = key(item);
  return items.some((existing) => key(existing) === id)
    ? items.map((existing) => (key(existing) === id ? item : existing))
    : [...items, item];
}

/** Replaces the item with the same id, if any. */
export function updateBy<T, K>(
  items: readonly T[],
  item: T,
  key: (item: T) => K
): T[] {
  const id = key(item);
  return items.map((existing) => (key(existing) === id ? item : existing));
}

export function addIfMissing<T>(items: readonly T[], item: T): T[] {
  return items.includes(item) ? [...items] : [...items, item];
}
