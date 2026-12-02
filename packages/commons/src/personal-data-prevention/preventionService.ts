import { RefreshableInteropToken } from "../interop-token/refreshableInteropTokenService.js";
import { personalDataRejected } from "./errors.js";
import { DetectionTransport, PersonalDataPrevention } from "./types.js";

export function createPersonalDataPrevention({
  transport,
  interopToken,
}: {
  transport: DetectionTransport;
  interopToken: RefreshableInteropToken;
}): PersonalDataPrevention {
  return {
    async assertAllowed(request, context): Promise<void> {
      let blocked: boolean;
      try {
        const token = await interopToken.get();
        const response = await transport(request, {
          correlationId: context.correlationId,
          token: token.serialized,
        });
        // Initial policy: every detected category blocks every checked field.
        blocked = response.results.some(
          (result) => result.detectedCategories.length > 0
        );
      } catch {
        // Never retain raw transport exceptions or their causes.
        context.logger.warn(
          "Personal data prevention unavailable; proceeding with the operation"
        );
        return;
      }
      if (blocked) {
        throw personalDataRejected();
      }
    },
  };
}
