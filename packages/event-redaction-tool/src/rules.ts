import { readFile } from "node:fs/promises";
import { z } from "zod";

import {
  inputValidationError,
  invalidJsonWithoutQuotingContentError,
  nonIdempotentRulesError,
} from "./errors.js";

const ReplacementRule = z.object({
  searchText: z.string().min(1),
  replacementText: z.string(),
});
export type ReplacementRule = z.infer<typeof ReplacementRule>;

const reintroducesSearchedText = (
  replacementText: string,
  rules: readonly ReplacementRule[]
): boolean =>
  rules.some(({ searchText }) => replacementText.includes(searchText));

export const RemediationInput = z
  .object({
    remediationId: z.string().trim().min(1),
    rules: z.array(ReplacementRule).min(1),
  })
  .strict()
  .superRefine(({ rules }, ctx) => {
    rules.forEach(({ replacementText }, index) => {
      if (reintroducesSearchedText(replacementText, rules)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "replacementText"],
          message: "The replacement text must not contain any searched text",
        });
      }
    });
  });
export type RemediationInput = z.infer<typeof RemediationInput>;

export function parseRemediationInput(raw: unknown): RemediationInput {
  const result = RemediationInput.safeParse(raw);
  if (!result.success) {
    throw inputValidationError(
      result.error.issues.map(
        ({ path, message }) => `${path.join(".") || "<root>"}: ${message}`
      )
    );
  }
  return result.data;
}

export async function loadRemediationInput(
  path: string
): Promise<RemediationInput> {
  const content = await readFile(path, "utf8");
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    throw invalidJsonWithoutQuotingContentError();
  }
  return parseRemediationInput(raw);
}

export function containsSearchedText(
  value: string,
  rules: readonly ReplacementRule[]
): boolean {
  return rules.some(({ searchText }) => value.includes(searchText));
}

export function applyRules(
  value: string,
  rules: readonly ReplacementRule[]
): string {
  const replaced = replaceAllLiterallyInDeclaredOrder(value, rules);
  if (replaced !== value) {
    assertRerunLeavesUnchanged(replaced, rules);
  }
  return replaced;
}

const replaceAllLiterallyInDeclaredOrder = (
  value: string,
  rules: readonly ReplacementRule[]
): string =>
  rules.reduce(
    (acc, { searchText, replacementText }) =>
      acc.replaceAll(searchText, replacementText),
    value
  );

function assertRerunLeavesUnchanged(
  replaced: string,
  rules: readonly ReplacementRule[]
): void {
  if (replaceAllLiterallyInDeclaredOrder(replaced, rules) !== replaced) {
    throw nonIdempotentRulesError();
  }
}
