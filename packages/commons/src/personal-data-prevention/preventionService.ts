import {
  personalDataRejected,
  personalDataPreventionUnavailable,
} from "./errors.js";
import { DetectionTransport, PersonalDataPrevention } from "./types.js";

export function createPersonalDataPrevention({
  transport,
}: {
  transport: DetectionTransport;
}): PersonalDataPrevention {
  return {
    async assertAllowed(request, context): Promise<void> {
      let blocked: boolean;
      try {
        const response = await transport(request, context);
        // Initial policy: every detected category blocks every checked field.
        blocked = response.results.some(
          (result) => result.detectedCategories.length > 0
        );
      } catch {
        // Never retain raw transport exceptions or their causes.
        throw personalDataPreventionUnavailable();
      }
      if (blocked) {
        throw personalDataRejected();
      }
    },
  };
}
