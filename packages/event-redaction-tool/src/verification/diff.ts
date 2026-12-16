/**
 * Paths at which two entities differ, never their values. Dates compare
 * by instant, missing and undefined properties are equal, arrays of
 * identified items match by `id` (or `kid` for keys) and arrays of
 * primitives compare as sets, since neither the adapters nor the read
 * models guarantee an order.
 */
export function diffPaths(left: unknown, right: unknown, path = "$"): string[] {
  const a = normalizeLeaf(left);
  const b = normalizeLeaf(right);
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

const normalizeLeaf = (value: unknown): unknown =>
  value instanceof Date ? value.toISOString() : value;

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

function itemKey(item: unknown): string | undefined {
  if (!isPlainObject(item)) {
    return undefined;
  }
  const key = item.id ?? item.kid;
  return typeof key === "string" ? key : undefined;
}

function diffArrays(a: unknown[], b: unknown[], path: string): string[] {
  const keyed = [...a, ...b].every((item) => itemKey(item) !== undefined);
  if (keyed && (a.length > 0 || b.length > 0)) {
    const byKey = (items: unknown[]): Map<string, unknown> =>
      new Map(items.map((item) => [itemKey(item) as string, item]));
    const left = byKey(a);
    const right = byKey(b);
    const keys = new Set([...left.keys(), ...right.keys()]);
    return [...keys]
      .sort()
      .flatMap((key) =>
        diffPaths(left.get(key), right.get(key), `${path}[${key}]`)
      );
  }
  if (a.every((item) => !isPlainObject(item) && !Array.isArray(item))) {
    const sorted = (items: unknown[]): string =>
      JSON.stringify(items.map((item) => normalizeLeaf(item)).sort());
    return sorted(a) === sorted(b) ? [] : [path];
  }
  if (a.length !== b.length) {
    return [`${path}.length`];
  }
  return a.flatMap((item, index) =>
    diffPaths(item, b[index], `${path}[${index}]`)
  );
}
