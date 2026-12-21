import {
  Attribute,
  AttributeEvent,
  fromAttributeV1,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeletedKeepingLastState,
  replaced,
  requirePresent,
} from "./state.js";

type AttributeState = EntityState<Attribute>;

export function applyAttributeEvent(
  _state: AttributeState,
  event: AttributeEvent
): AttributeState {
  const attribute = fromAttributeV1(
    requirePresent(event.data.attribute, "attribute", event.type)
  );
  return match(event)
    .with({ type: "MaintenanceAttributeRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeletedKeepingLastState(attribute)
        : replaced(attribute)
    )
    .otherwise(() => replaced(attribute));
}
