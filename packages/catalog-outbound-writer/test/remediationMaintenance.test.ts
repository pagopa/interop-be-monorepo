import { getMockEService } from "pagopa-interop-commons-test";
import {
  EServiceEventEnvelopeV2,
  generateId,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { toOutboundEventV2 } from "../src/converters/toOutboundEventV2.js";

describe("toOutboundEventV2 - MaintenanceEServiceRemediated", () => {
  it.each([false, true])(
    "should not propagate the remediation event (deleted: %s) until the outbound models support it",
    (deleted) => {
      const eservice = getMockEService();
      const message: EServiceEventEnvelopeV2 = {
        sequence_num: 1,
        stream_id: eservice.id,
        version: 2,
        event_version: 2,
        type: "MaintenanceEServiceRemediated",
        data: {
          remediationId: generateId(),
          eservice: toEServiceV2(eservice),
          deleted,
        },
        log_date: new Date(),
      };

      expect(toOutboundEventV2(message)).toBeUndefined();
    }
  );
});
