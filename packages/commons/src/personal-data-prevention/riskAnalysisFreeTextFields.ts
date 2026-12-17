import { match, P } from "ts-pattern";

import { RiskAnalysisValidatedForm } from "../risk-analysis/models.js";
import { getFormRulesByVersion } from "../risk-analysis/riskAnalysisValidation.js";
import { dataType } from "../risk-analysis/rules/riskAnalysisFormRules.js";
import { PersonalDataField } from "./assertPersonalDataAllowed.js";

/**
 * Returns the free-text answers of a validated risk analysis form as fields
 * for assertPersonalDataAllowed, with fieldId "riskAnalysisForm.answers.<question>".
 *
 * Answers to single and multi choice questions hold option values, so they
 * are not returned.
 */
export function riskAnalysisFreeTextFields({
  tenantKind,
  version,
  singleAnswers,
}: RiskAnalysisValidatedForm): PersonalDataField[] {
  const freeTextQuestions = new Set(
    getFormRulesByVersion(tenantKind, version)?.questions.flatMap((question) =>
      match(question)
        .with({ dataType: dataType.freeText }, ({ id }) => [id])
        .with({ dataType: P.union(dataType.single, dataType.multi) }, () => [])
        .exhaustive()
    )
  );
  return singleAnswers.flatMap(({ key, value }) =>
    freeTextQuestions.has(key)
      ? [{ fieldId: `riskAnalysisForm.answers.${key}`, text: value }]
      : []
  );
}
