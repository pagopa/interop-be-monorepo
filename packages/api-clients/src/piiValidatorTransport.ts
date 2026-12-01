import { Zodios } from "@zodios/core";
import {
  DetectionTransport,
  DetectionResponse,
  personalDataPreventionUnavailable,
} from "pagopa-interop-commons";

import * as piiValidatorApi from "./generated/piiValidatorApi.js";

export function createPiiValidatorTransport({
  baseUrl,
}: {
  baseUrl: string;
}): DetectionTransport {
  // Reuse generated endpoints, not the generated factory's logging interceptors.
  const client = new Zodios(baseUrl, piiValidatorApi.detectionEndpoints, {
    validate: false,
    axiosConfig: {
      maxRedirects: 0,
      validateStatus: (status) => status === 200,
      responseType: "json",
      transitional: { silentJSONParsing: false },
    },
  });
  return async (request, context): Promise<DetectionResponse> => {
    // Also sanitize exceptions from caller-supplied property getters.
    const parsed = await piiValidatorApi.DetectionRequest.safeParseAsync(
      request
    ).catch(() => undefined);
    if (
      !parsed?.success ||
      new Set(parsed.data.fields.map((field) => field.fieldId)).size !==
        parsed.data.fields.length
    ) {
      throw personalDataPreventionUnavailable();
    }

    let response: unknown;
    try {
      response = await client.detectPii(parsed.data, {
        headers: {
          Authorization: `Bearer ${context.token}`,
          "X-Correlation-Id": context.correlationId,
        },
      });
    } catch {
      throw personalDataPreventionUnavailable();
    }

    const verdict = piiValidatorApi.DetectionResponse.safeParse(response);
    if (
      !verdict.success ||
      verdict.data.results.length !== parsed.data.fields.length ||
      verdict.data.results.some((result, index) => {
        const field = parsed.data.fields[index];
        return (
          result.fieldId !== field.fieldId ||
          new Set(result.detectedCategories).size !==
            result.detectedCategories.length ||
          (field.text === "" && result.detectedCategories.length !== 0)
        );
      })
    ) {
      throw personalDataPreventionUnavailable();
    }
    return verdict.data;
  };
}
