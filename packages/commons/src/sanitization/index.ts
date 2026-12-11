import { ZodiosRouterContextRequestHandler } from "@zodios/express";
import { P, match } from "ts-pattern";

import { ExpressContext, fromAppContext } from "../context/context.js";

type ContextRequestHandler = ZodiosRouterContextRequestHandler<ExpressContext>;

type TrimResult = {
  value: unknown;
  trimmedFields: string[];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/**
 * Recursively trims leading and trailing whitespace from every string found in
 * the given value. Strings are trimmed; arrays and plain objects are traversed
 * recursively; any other value (numbers, booleans, `File`, `Buffer`, `Date`,
 * class instances in general) is returned unchanged, so that multipart uploads
 * placed in the request body keep working.
 *
 * Alongside the trimmed value it returns the paths of the fields that were
 * actually changed (e.g. `body.name`, `body.descriptor.audience[0]`), never
 * their values.
 *
 * Note: this only normalizes whitespace. It does NOT escape special characters
 * (escaping must happen on output, not by mutating input data) and it does NOT
 * convert empty strings to `undefined`. Rejecting empty-after-trim values is
 * left to the Zodios/OpenAPI schema validation (e.g. `minLength`), which runs
 * downstream on the already-trimmed values.
 */
export function trimStrings(value: unknown, path: string): TrimResult {
  return match(value)
    .with(P.string, (str): TrimResult => {
      const trimmed = str.trim();
      return { value: trimmed, trimmedFields: trimmed !== str ? [path] : [] };
    })
    .with(P.array(P._), (items): TrimResult => {
      const results = items.map((item, index) =>
        trimStrings(item, `${path}[${index}]`)
      );
      return {
        value: results.map((result) => result.value),
        trimmedFields: results.flatMap((result) => result.trimmedFields),
      };
    })
    .when(isPlainObject, (obj): TrimResult => {
      const results = Object.entries(obj).map(
        ([key, fieldValue]) =>
          [key, trimStrings(fieldValue, `${path}.${key}`)] as const
      );
      return {
        value: Object.fromEntries(
          results.map(([key, result]) => [key, result.value])
        ),
        trimmedFields: results.flatMap(([, result]) => result.trimmedFields),
      };
    })
    .otherwise((): TrimResult => ({ value, trimmedFields: [] }));
}

/**
 * Middleware that trims leading and trailing whitespace from all string inputs
 * found in the request body and query string (recursively, including nested
 * objects and arrays). Path params are intentionally left untouched.
 *
 * It is meant for the gateways (BFF, M2M gateways, API gateway), where external
 * input enters the platform, and must be registered:
 * - after the multipart/urlencoded parsers, so that form fields are trimmed too;
 * - after `contextMiddleware`, so that the log carries the correlation id;
 * - before the routers, so that the trimmed values reach the schema validation.
 *
 * When at least one field is trimmed, it logs the paths of the trimmed fields
 * (never their values).
 */
export function trimMiddleware(): ContextRequestHandler {
  return (req, _res, next) => {
    const body = trimStrings(req.body, "body");
    const query = trimStrings(req.query, "query");

    // eslint-disable-next-line functional/immutable-data
    req.body = body.value;
    // eslint-disable-next-line functional/immutable-data
    req.query = query.value as typeof req.query;

    const trimmedFields = [...body.trimmedFields, ...query.trimmedFields];
    if (trimmedFields.length > 0) {
      const fieldList = trimmedFields.join(", ");
      fromAppContext(req.ctx).logger.info(
        `Trimmed leading/trailing whitespace from ${trimmedFields.length} request field(s)`
      );
    }

    next();
  };
}
