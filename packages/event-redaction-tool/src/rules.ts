import { readFile } from "node:fs/promises";
import { z } from "zod";

import { inputValidationError, nonIdempotentRulesError } from "./errors.js";

const ReplacementRule = z.object({
  searchText: z.string().min(1),
  replacementText: z.string(),
});
export type ReplacementRule = z.infer<typeof ReplacementRule>;

export const RemediationInput = z
  .object({
    remediationId: z.string().trim().min(1),
    rules: z.array(ReplacementRule).min(1),
  })
  .strict()
  .superRefine(({ rules }, ctx) => {
    // A replacement containing any searched text would never converge:
    // applying the rules again would change the value again.
    rules.forEach(({ replacementText }, index) => {
      if (
        rules.some(({ searchText }) => replacementText.includes(searchText))
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["rules", index, "replacementText"],
          message: "The replacement text must not contain any searched text",
        });
      }
    });
  });
export type RemediationInput = z.infer<typeof RemediationInput>;

/**
 * Parses the remediation input. The error never includes the input values:
 * only the paths and the kinds of the issues.
 */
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
    // The parser message may quote the file content.
    throw inputValidationError(["<root>: invalid JSON"]);
  }
  return parseRemediationInput(raw);
}

export function containsSearchedText(
  value: string,
  rules: readonly ReplacementRule[]
): boolean {
  return rules.some(({ searchText }) => value.includes(searchText));
}

/**
 * Applies the rules in their declared order: literal, case-sensitive,
 * every occurrence. Fails if the result would change again, so that a
 * rerun with the same input never produces a different payload.
 */
export function applyRules(
  value: string,
  rules: readonly ReplacementRule[]
): string {
  const replace = (input: string): string =>
    rules.reduce(
      (acc, { searchText, replacementText }) =>
        acc.replaceAll(searchText, replacementText),
      input
    );
  const replaced = replace(value);
  if (replaced !== value && replace(replaced) !== replaced) {
    throw nonIdempotentRulesError();
  }
  return replaced;
}
