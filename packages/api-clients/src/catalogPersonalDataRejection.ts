import { isAxiosError } from "axios";
import { PiiCategory } from "pagopa-interop-commons";
import { z } from "zod";

import * as catalogApi from "./catalogApi.js";

const rejectionCode = "001-0079";
const genericDetail = "The description contains personal data";
const invalidRejection = (): Error =>
  new Error("Invalid Catalog personal data rejection");

// The generic wire schema permits optional metadata independently. The specialized
// consumer validates the complete rejection before projecting any public output.
const rejectionItem = catalogApi.ProblemError.strip().extend({
  code: z.literal(rejectionCode),
  detail: z.string(),
  detectedCategories: z.array(z.string().min(1)).nonempty().optional(),
});
const rejectionProblem = catalogApi.Problem.strip().extend({
  type: z.literal("about:blank"),
  status: z.literal(400),
  title: z.string(),
  detail: z.string(),
  errors: z.array(rejectionItem).nonempty(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

/**
 * Returns undefined only for unrelated errors. Malformed/unreadable candidates
 * throw a fixed diagnostic; callers must use their local sanitized 500 builder.
 * Field mapping belongs to the calling endpoint, never to the upstream payload.
 */
export function toCatalogPersonalDataRejectionProblem(
  error: unknown,
  publicFields: ReadonlyMap<string, string>
): catalogApi.Problem | undefined {
  try {
    if (!isAxiosError<unknown>(error)) {
      return undefined;
    }
    const response = error.response;
    const data = response?.data;
    if (!isRecord(data) || !Array.isArray(data.errors)) {
      return undefined;
    }
    if (
      !data.errors.some(
        (item: unknown) => isRecord(item) && item.code === rejectionCode
      )
    ) {
      return undefined;
    }
    const parsed = rejectionProblem.safeParse(data);
    if (response?.status !== 400 || !parsed.success) {
      throw invalidRejection();
    }
    const body = parsed.data;
    // Validate every pair and mapping before category fallback can degrade the
    // whole Problem. Unknown categories must not conceal a malformed sibling.
    const mappedItems = body.errors.map((item) => {
      if (item.fieldId === undefined && item.detectedCategories === undefined) {
        return undefined;
      }
      if (item.fieldId === undefined || item.detectedCategories === undefined) {
        throw invalidRejection();
      }
      const fieldId = publicFields.get(item.fieldId);
      if (!fieldId) {
        throw invalidRejection();
      }
      return { fieldId, categories: item.detectedCategories };
    });
    const enrichedItems = mappedItems.filter(
      (item): item is NonNullable<typeof item> => item !== undefined
    );
    if (
      enrichedItems.length !== mappedItems.length &&
      !(mappedItems.length === 1 && enrichedItems.length === 0)
    ) {
      throw invalidRejection();
    }
    const categories = PiiCategory.array()
      .nonempty()
      .array()
      .safeParse(enrichedItems.map((item) => item.categories));
    const grouped = new Map<string, Set<PiiCategory>>();
    if (categories.success) {
      enrichedItems.forEach((item, index) => {
        const values = grouped.get(item.fieldId) ?? new Set<PiiCategory>();
        categories.data[index].forEach((category) => values.add(category));
        grouped.set(item.fieldId, values);
      });
    }
    const errors = Array.from(grouped, ([fieldId, values]) => {
      const detectedCategories = PiiCategory.options.filter((category) =>
        values.has(category)
      );
      return {
        code: rejectionCode,
        detail: `The field "${fieldId}" contains personal data: ${detectedCategories.join(", ")}. Remove this information and retry.`,
        fieldId,
        detectedCategories,
      };
    });
    return {
      type: "about:blank",
      status: 400,
      title: "Personal data rejected",
      detail: genericDetail,
      correlationId: body.correlationId,
      errors:
        errors.length > 0
          ? errors
          : [{ code: rejectionCode, detail: genericDetail }],
    };
  } catch {
    // Never propagate an upstream value, parser error or getter exception.
    throw invalidRejection();
  }
}
