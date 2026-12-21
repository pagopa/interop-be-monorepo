export type EntityState<E> = {
  entity: E | undefined;
  deleted: boolean;
};

export const emptyState = <E>(): EntityState<E> => ({
  entity: undefined,
  deleted: false,
});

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

export const markedDeletedKeepingLastState = <E>(
  entity: E
): EntityState<E> => ({
  entity,
  deleted: true,
});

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

export function replaceExistingBy<T, K>(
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
