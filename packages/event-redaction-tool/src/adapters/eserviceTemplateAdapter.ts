import {
  EServiceTemplate,
  EServiceTemplateEvent,
  fromEServiceTemplateV2,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeletedKeepingLastState,
  replaced,
  requirePresent,
} from "./state.js";

type EServiceTemplateState = EntityState<EServiceTemplate>;

export function applyEServiceTemplateEvent(
  _state: EServiceTemplateState,
  event: EServiceTemplateEvent
): EServiceTemplateState {
  const eserviceTemplate = fromEServiceTemplateV2(
    requirePresent(event.data.eserviceTemplate, "eserviceTemplate", event.type)
  );
  return match(event)
    .with({ type: "EServiceTemplateDeleted" }, () =>
      markedDeletedKeepingLastState(eserviceTemplate)
    )
    .with({ type: "MaintenanceEServiceTemplateRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeletedKeepingLastState(eserviceTemplate)
        : replaced(eserviceTemplate)
    )
    .otherwise(() => replaced(eserviceTemplate));
}
