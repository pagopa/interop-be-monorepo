import {
  m2mGatewayApiV3,
  projectPersonalDataRejectionProblem,
} from "pagopa-interop-api-clients";
import { emptyErrorMapper } from "pagopa-interop-models";

import { makeApiProblem } from "../model/errors.js";

// Public field names of the risk analysis answers: M2M exposes them with the
// same path the process uses as fieldId.
export function riskAnalysisAnswerFields(
  answers: Record<string, string[]>
): Array<[string, string]> {
  return Object.keys(answers).map((key) => {
    const fieldId = `riskAnalysisForm.answers.${key}`;
    return [fieldId, fieldId];
  });
}

export function toM2MPersonalDataRejectionProblem(
  error: unknown,
  ctx: Parameters<typeof makeApiProblem>[2],
  operationalLogMessage: string,
  {
    rejectionCode,
    publicFields,
  }: {
    // Full Problem error code of the rejecting process (personalDataRejectedCode).
    rejectionCode: string;
    // Process fieldId -> public M2M field name.
    publicFields: ReadonlyMap<string, string>;
  }
): m2mGatewayApiV3.Problem | undefined {
  try {
    const rejection = projectPersonalDataRejectionProblem(
      error,
      publicFields,
      rejectionCode
    );
    if (rejection === undefined) {
      return undefined;
    }
    const problem = makeApiProblem(rejection.error, emptyErrorMapper, ctx);
    const errors = rejection.errors?.map(({ code, detail }) => ({
      code,
      detail,
    }));
    const projectedProblem = m2mGatewayApiV3.Problem.parse(
      errors ? { ...problem, errors } : problem
    );
    ctx.logger.warn(operationalLogMessage);
    return projectedProblem;
  } catch {
    return m2mGatewayApiV3.Problem.parse(
      makeApiProblem(
        new Error("Invalid personal data rejection"),
        emptyErrorMapper,
        ctx,
        operationalLogMessage
      )
    );
  }
}
