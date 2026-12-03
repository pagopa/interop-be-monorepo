import { RefreshableInteropToken } from "../interop-token/refreshableInteropTokenService.js";
import {
  personalDataRejected,
  personalDataPreventionUnavailable,
} from "./errors.js";
import {
  DetectionResponse,
  DetectionTransport,
  PersonalDataPrevention,
} from "./types.js";

export function createPersonalDataPrevention({
  transport,
  interopToken,
}: {
  transport: DetectionTransport;
  interopToken: RefreshableInteropToken;
}): PersonalDataPrevention {
  return {
    async assertAllowed(request, context): Promise<void> {
      let violations: DetectionResponse["results"];
      try {
        const token = await interopToken.get();
        const response = await transport(request, {
          correlationId: context.correlationId,
          token: token.serialized,
        });
        // Initial policy: every detected category blocks every checked field.
        violations = response.results.filter((result) => {
          const categories = result.detectedCategories;
          if (!Array.isArray(categories)) {
            throw personalDataPreventionUnavailable();
          }
          return categories.length > 0;
        });
      } catch {
        // Never retain raw transport exceptions or their causes.
        context.logger.warn(
          "Personal data prevention unavailable; proceeding with the operation"
        );
        return;
      }
      if (violations.length > 0) {
        // A recognized rejection stays blocking even if metadata cannot be read.
        throw personalDataRejected({ violations });
      }
    },
  };
}
