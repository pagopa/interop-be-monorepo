import { genericLogger } from "pagopa-interop-commons";
import { getMockPurposeTemplate } from "pagopa-interop-commons-test";
import {
  PurposeTemplateEventV2,
  m2mEventVisibility,
  generateId,
  purposeTemplateState,
  PurposeTemplateEventEnvelopeV2,
  toPurposeTemplateV2,
  TenantId,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { handlePurposeTemplateEvent } from "../src/handlers/handlePurposeTemplateEvent.js";
import {
  getMockEventEnvelopeCommons,
  retrieveLastPurposeTemplateM2MEvent,
  testM2mEventWriterService,
} from "./utils.js";

describe("handlePurposeTemplateEvent test", async () => {
  vi.spyOn(testM2mEventWriterService, "insertPurposeTemplateM2MEvent");

  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe.each(PurposeTemplateEventV2.options.map((o) => o.shape.type.value))(
    "with %s event",
    (eventType: PurposeTemplateEventV2["type"]) =>
      it("should write M2M events with the right visibility according to specification", async () => {
        const creatorId = generateId<TenantId>();
        const eventTimestamp = new Date();
        const testCasesData = await match(eventType)
          .with(
            P.union(
              "PurposeTemplateAdded",
              "PurposeTemplateDraftUpdated",
              "PurposeTemplateAnnotationDocumentAdded",
              "PurposeTemplateAnnotationDocumentUpdated",
              "PurposeTemplateAnnotationDocumentDeleted",
              "PurposeTemplateDraftDeleted"
            ),
            async () => [
              {
                state: purposeTemplateState.draft,
                expectedVisibility: m2mEventVisibility.owner,
              },
            ]
          )
          .with(
            P.union(
              "PurposeTemplatePublished",
              "PurposeTemplateSuspended",
              "PurposeTemplateUnsuspended",
              "PurposeTemplateArchived",
              "RiskAnalysisTemplateSignedDocumentGenerated"
            ),
            async () => [
              {
                state: purposeTemplateState.published,
                expectedVisibility: m2mEventVisibility.public,
              },
            ]
          )
          .with(
            P.union(
              "PurposeTemplateEServiceLinked",
              "PurposeTemplateEServiceUnlinked",
              "PurposeTemplatePurposeTitleUpdated",
              "PurposeTemplatePurposeDescriptionUpdated",
              "PurposeTemplateTargetDescriptionUpdated"
            ),
            async () => [
              {
                state: purposeTemplateState.draft,
                expectedVisibility: m2mEventVisibility.owner,
              },
              ...Object.values(purposeTemplateState)
                .filter((s) => s !== purposeTemplateState.draft)
                .map((s) => ({
                  state: s,
                  expectedVisibility: m2mEventVisibility.public,
                })),
            ]
          )
          .with(
            P.union(
              "RiskAnalysisTemplateDocumentGenerated",
              "PurposeTemplateEServiceTemplateLinked",
              "PurposeTemplateEServiceTemplateUnlinked",
              "MaintenancePurposeTemplateRemediated"
            ),
            async () => []
          )
          .exhaustive();

        for (const { state, expectedVisibility } of testCasesData) {
          const purposeTemplate = getMockPurposeTemplate(creatorId, state);

          const message = {
            ...getMockEventEnvelopeCommons(),
            stream_id: purposeTemplate.id,
            type: eventType,
            data: {
              purposeTemplate: toPurposeTemplateV2(purposeTemplate),
            },
          } as PurposeTemplateEventEnvelopeV2;

          await handlePurposeTemplateEvent(
            message,
            eventTimestamp,
            genericLogger,
            testM2mEventWriterService
          );

          expect(
            testM2mEventWriterService.insertPurposeTemplateM2MEvent
          ).toHaveBeenCalledTimes(1);

          const actualM2MEvent = await retrieveLastPurposeTemplateM2MEvent();
          expect(actualM2MEvent.visibility).toBe(expectedVisibility);

          vi.clearAllMocks();
        }
      })
  );
});
