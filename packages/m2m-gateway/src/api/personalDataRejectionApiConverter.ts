import {
  m2mGatewayApi,
  projectPersonalDataRejectionProblem,
} from "pagopa-interop-api-clients";
import { emptyErrorMapper } from "pagopa-interop-models";

import { makeApiProblem } from "../model/errors.js";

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
): m2mGatewayApi.Problem | undefined {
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
    const projectedProblem = m2mGatewayApi.Problem.parse(
      errors ? { ...problem, errors } : problem
    );
    ctx.logger.warn(operationalLogMessage);
    return projectedProblem;
  } catch {
    return m2mGatewayApi.Problem.parse(
      makeApiProblem(
        new Error("Invalid personal data rejection"),
        emptyErrorMapper,
        ctx,
        operationalLogMessage
      )
    );
  }
}
