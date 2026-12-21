import {
  fromPurposeTemplateV2,
  PurposeTemplate,
  PurposeTemplateEvent,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeletedKeepingLastState,
  replaced,
  requirePresent,
} from "./state.js";

type PurposeTemplateState = EntityState<PurposeTemplate>;

export function applyPurposeTemplateEvent(
  _state: PurposeTemplateState,
  event: PurposeTemplateEvent
): PurposeTemplateState {
  const purposeTemplate = fromPurposeTemplateV2(
    requirePresent(event.data.purposeTemplate, "purposeTemplate", event.type)
  );
  return match(event)
    .with({ type: "PurposeTemplateDraftDeleted" }, () =>
      markedDeletedKeepingLastState(purposeTemplate)
    )
    .with({ type: "MaintenancePurposeTemplateRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeletedKeepingLastState(purposeTemplate)
        : replaced(purposeTemplate)
    )
    .otherwise(() => replaced(purposeTemplate));
}
