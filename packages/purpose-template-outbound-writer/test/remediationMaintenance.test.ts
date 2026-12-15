import { getMockPurposeTemplate } from "pagopa-interop-commons-test";
import {
  PurposeTemplateEventEnvelopeV2,
  generateId,
  toPurposeTemplateV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { toOutboundEventV2 } from "../src/converters/toOutboundEventV2.js";

describe("toOutboundEventV2 - MaintenancePurposeTemplateRemediated", () => {
  it("should not propagate the remediation event until the outbound models support it", () => {
    const purposeTemplate = getMockPurposeTemplate();
    const message: PurposeTemplateEventEnvelopeV2 = {
      sequence_num: 1,
      stream_id: purposeTemplate.id,
      version: 2,
      event_version: 2,
      type: "MaintenancePurposeTemplateRemediated",
      data: {
        remediationId: generateId(),
        purposeTemplate: toPurposeTemplateV2(purposeTemplate),
        deleted: false,
      },
      log_date: new Date(),
    };

    expect(toOutboundEventV2(message)).toBeUndefined();
  });
});
