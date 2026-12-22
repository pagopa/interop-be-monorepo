import { z } from "zod";

import { APIEndpoint } from "../model/apiEndpoint.js";

export const PiiValidatorConfig = z
  .object({
    PII_VALIDATOR_URL: APIEndpoint,
  })
  .transform((c) => ({
    piiValidatorUrl: c.PII_VALIDATOR_URL,
  }));
export type PiiValidatorConfig = z.infer<typeof PiiValidatorConfig>;
