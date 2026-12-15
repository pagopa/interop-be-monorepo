import { InternalError } from "pagopa-interop-models";

import {
  FeatureFlagPersonalDataPreventionConfig,
  isFeatureFlagEnabled,
} from "../config/featureFlagsConfig.js";
import { AppContext, WithLogger } from "../context/context.js";
import { personalDataRejectedApiError } from "./errors.js";
import {
  DetectionRequest,
  PersonalDataPrevention,
  readPersonalDataRejection,
} from "./types.js";

export type PersonalDataField = {
  fieldId: string;
  text: string | undefined;
};

/**
 * Checks free-text fields before a write and throws the "personalDataRejected"
 * ApiError when the validator detects personal data.
 *
 * Fields whose text is undefined (e.g. omitted by a PATCH) are not sent.
 * The feature flag is read from the caller's config at every call.
 * When the validator is unavailable the operation proceeds (see
 * createPersonalDataPrevention).
 */
export async function assertPersonalDataAllowed(
  fields: PersonalDataField[],
  {
    personalDataPrevention,
    config,
  }: {
    personalDataPrevention: PersonalDataPrevention;
    config: FeatureFlagPersonalDataPreventionConfig;
  },
  { correlationId, logger }: WithLogger<Pick<AppContext, "correlationId">>
): Promise<void> {
  const request: DetectionRequest = {
    fields: fields.flatMap(({ fieldId, text }) =>
      text !== undefined ? [{ fieldId, text }] : []
    ),
  };
  if (
    request.fields.length === 0 ||
    !isFeatureFlagEnabled(config, "featureFlagPersonalDataPrevention")
  ) {
    return;
  }
  try {
    await personalDataPrevention.assertAllowed(request, {
      correlationId,
      logger,
    });
  } catch (error) {
    if (
      error instanceof InternalError &&
      error.code === "PERSONAL_DATA_REJECTED"
    ) {
      throw personalDataRejectedApiError(readPersonalDataRejection(error));
    }
    throw error;
  }
}
