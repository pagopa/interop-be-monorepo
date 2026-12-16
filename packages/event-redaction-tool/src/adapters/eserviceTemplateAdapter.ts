import {
  EServiceTemplate,
  EServiceTemplateEvent,
  fromEServiceTemplateV2,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeleted,
  replaced,
  requirePresent,
} from "./state.js";

type EServiceTemplateState = EntityState<EServiceTemplate>;

/** E-service templates have only V2 events, all complete. */
export function applyEServiceTemplateEvent(
  _state: EServiceTemplateState,
  event: EServiceTemplateEvent
): EServiceTemplateState {
  const eserviceTemplate = fromEServiceTemplateV2(
    requirePresent(event.data.eserviceTemplate, "eserviceTemplate", event.type)
  );
  return match(event)
    .with({ type: "EServiceTemplateDeleted" }, () =>
      markedDeleted(eserviceTemplate)
    )
    .with({ type: "MaintenanceEServiceTemplateRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeleted(eserviceTemplate)
        : replaced(eserviceTemplate)
    )
    .otherwise(() => replaced(eserviceTemplate));
}
