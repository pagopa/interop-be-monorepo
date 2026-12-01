import { Zodios } from "@zodios/core";
import {
  DetectionTransport,
  DetectionResponse,
  personalDataPreventionUnavailable,
} from "pagopa-interop-commons";

import * as piiValidatorApi from "./generated/piiValidatorApi.js";

export function createPiiValidatorTransport({
  baseUrl,
  tokenProvider,
}: {
  baseUrl: string;
  tokenProvider: () => Promise<string>;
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
    try {
      const parsed = piiValidatorApi.DetectionRequest.parse(request);
      if (
        new Set(parsed.fields.map((field) => field.fieldId)).size !==
        parsed.fields.length
      ) {
        throw personalDataPreventionUnavailable();
      }
      const token = await tokenProvider();
      const response = piiValidatorApi.DetectionResponse.parse(
        await client.detectPii(parsed, {
          headers: {
            Authorization: `Bearer ${token}`,
            "X-Correlation-Id": context.correlationId,
          },
        })
      );
      if (
        response.results.length !== parsed.fields.length ||
        response.results.some((result, index) => {
          const field = parsed.fields[index];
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
      return response;
    } catch {
      throw personalDataPreventionUnavailable();
    }
  };
}
