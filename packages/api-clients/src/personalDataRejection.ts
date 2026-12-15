import { isAxiosError } from "axios";
import { PiiCategory } from "pagopa-interop-commons";
import { z } from "zod";

import * as catalogApi from "./catalogApi.js";

const invalidRejection = (): Error =>
  new Error("Invalid personal data rejection");

// The Problem schema is the same in every process API.
// Generic wire metadata remains permissive; these constraints select enrichment,
// never the base Problem's status or technical-error mapping.
const rejectionItem = catalogApi.ProblemError.strip().extend({
  detectedCategories: PiiCategory.array().nonempty(),
  fieldId: z.string(),
});
const rejectionProblem = catalogApi.Problem.strip().extend({
  type: z.literal("about:blank"),
  status: z.literal(400),
  detail: z.string(),
  errors: z.array(rejectionItem).nonempty(),
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null;

type PersonalDataRejectionProjection = {
  error: {
    isAxiosError: true;
    response: { status: number | undefined; data: Record<string, unknown> };
  };
  errors?: catalogApi.ProblemError[];
};

/**
 * Project candidate base properties for the caller's unchanged ordinary builder.
 * Optional PII metadata only selects trusted enriched errors. Unreadable base
 * access throws a fixed diagnostic; no raw upstream error is forwarded.
 * The caller owns public field mapping and derives the full error code of the
 * rejecting process (see personalDataRejectedCode in commons).
 */
export function projectPersonalDataRejectionProblem(
  error: unknown,
  publicFields: ReadonlyMap<string, string>,
  rejectionCode: string
): PersonalDataRejectionProjection | undefined {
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
    // Like the BFF converter, project before reading optional metadata. The
    // ordinary builder validates this base and owns body-vs-HTTP status policy.
    const projected: PersonalDataRejectionProjection = {
      error: {
        isAxiosError: true,
        response: {
          status: response?.status,
          data: {
            type: data.type,
            status: data.status,
            title: data.title,
            detail: data.detail,
            correlationId: data.correlationId,
            errors: data.errors.map((item: unknown) =>
              isRecord(item) ? { code: item.code, detail: item.detail } : item
            ),
          },
        },
      },
    };
    try {
      const parsed = rejectionProblem.safeParse(data);
      if (
        response?.status !== 400 ||
        !parsed.success ||
        parsed.data.errors.some((item) => item.code !== rejectionCode)
      ) {
        return projected;
      }
      const mappedItems = parsed.data.errors.map((item) => {
        const fieldId = publicFields.get(item.fieldId);
        if (!fieldId) {
          throw invalidRejection();
        }
        return { fieldId, categories: item.detectedCategories };
      });
      const grouped = new Map<string, Set<PiiCategory>>();
      mappedItems.forEach(({ fieldId, categories }) => {
        const values = grouped.get(fieldId) ?? new Set<PiiCategory>();
        categories.forEach((category) => values.add(category));
        grouped.set(fieldId, values);
      });
      return {
        ...projected,
        errors: Array.from(grouped, ([fieldId, values]) => {
          const detectedCategories = PiiCategory.options.filter((category) =>
            values.has(category)
          );
          return {
            code: rejectionCode,
            detail: `The field "${fieldId}" contains personal data: ${detectedCategories.join(", ")}. Edit the text and try again.`,
            fieldId,
            detectedCategories,
          };
        }),
      };
    } catch {
      // Even a throwing metadata getter cannot change ordinary base mapping.
      return projected;
    }
  } catch {
    throw invalidRejection();
  }
}
