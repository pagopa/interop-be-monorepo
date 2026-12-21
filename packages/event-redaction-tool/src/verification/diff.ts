export function diffPaths(left: unknown, right: unknown, path = "$"): string[] {
  const a = dateAsInstant(left);
  const b = dateAsInstant(right);
  if (Array.isArray(a) && Array.isArray(b)) {
    return diffArrays(a, b, path);
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    return [...keys]
      .sort()
      .flatMap((key) => diffPaths(a[key], b[key], `${path}.${key}`));
  }
  return a === b ? [] : [path];
}

const dateAsInstant = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString() : value;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function idOrKid(item: unknown): string | undefined {
  if (!isPlainObject(item)) {
    return undefined;
  }
  const key = item.id ?? item.kid;
  return typeof key === "string" ? key : undefined;
}

function diffArrays(a: unknown[], b: unknown[], path: string): string[] {
  const allIdentified = [...a, ...b].every(
    (item) => idOrKid(item) !== undefined
  );
  if (allIdentified && (a.length > 0 || b.length > 0)) {
    return diffMatchingByIdIgnoringOrder(a, b, path);
  }
  if (a.every((item) => !isPlainObject(item) && !Array.isArray(item))) {
    return diffPrimitivesIgnoringOrder(a, b, path);
  }
  return diffPositionally(a, b, path);
}

function diffMatchingByIdIgnoringOrder(
  a: unknown[],
  b: unknown[],
  path: string
): string[] {
  const byId = (items: unknown[]): Map<string, unknown> =>
    new Map(items.map((item) => [idOrKid(item) as string, item]));
  const left = byId(a);
  const right = byId(b);
  const ids = new Set([...left.keys(), ...right.keys()]);
  return [...ids]
    .sort()
    .flatMap((id) => diffPaths(left.get(id), right.get(id), `${path}[${id}]`));
}

function diffPrimitivesIgnoringOrder(
  a: unknown[],
  b: unknown[],
  path: string
): string[] {
  const sorted = (items: unknown[]): string =>
    JSON.stringify(items.map((item) => dateAsInstant(item)).sort());
  return sorted(a) === sorted(b) ? [] : [path];
}

function diffPositionally(a: unknown[], b: unknown[], path: string): string[] {
  if (a.length !== b.length) {
    return [`${path}.length`];
  }
  return a.flatMap((item, index) =>
    diffPaths(item, b[index], `${path}[${index}]`)
  );
}
