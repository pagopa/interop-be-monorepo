import { Zodios } from "@zodios/core";
import { piiValidatorApi } from "pagopa-interop-api-clients";

import { personalDataPreventionUnavailable } from "./errors.js";
import { DetectionTransport } from "./types.js";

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
  return async (request, context): Promise<unknown> => {
    try {
      const token = await tokenProvider();
      return await client.detectPii(request, {
        headers: {
          Authorization: `Bearer ${token}`,
          "X-Correlation-Id": context.correlationId,
        },
      });
    } catch {
      throw personalDataPreventionUnavailable();
    }
  };
}
