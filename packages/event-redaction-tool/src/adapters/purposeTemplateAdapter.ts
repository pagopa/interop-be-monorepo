import {
  fromPurposeTemplateV2,
  PurposeTemplate,
  PurposeTemplateEvent,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeleted,
  replaced,
  requirePresent,
} from "./state.js";

type PurposeTemplateState = EntityState<PurposeTemplate>;

/** Purpose templates have only V2 events, all complete. */
export function applyPurposeTemplateEvent(
  _state: PurposeTemplateState,
  event: PurposeTemplateEvent
): PurposeTemplateState {
  const purposeTemplate = fromPurposeTemplateV2(
    requirePresent(event.data.purposeTemplate, "purposeTemplate", event.type)
  );
  return match(event)
    .with({ type: "PurposeTemplateDraftDeleted" }, () =>
      markedDeleted(purposeTemplate)
    )
    .with({ type: "MaintenancePurposeTemplateRemediated" }, ({ data }) =>
      data.deleted ? markedDeleted(purposeTemplate) : replaced(purposeTemplate)
    )
    .otherwise(() => replaced(purposeTemplate));
}
