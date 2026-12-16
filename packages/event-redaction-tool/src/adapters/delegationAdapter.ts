import {
  Delegation,
  DelegationEvent,
  fromDelegationV2,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeleted,
  replaced,
  requirePresent,
} from "./state.js";

type DelegationState = EntityState<Delegation>;

/** Delegations have only V2 events, never deleted, all complete. */
export function applyDelegationEvent(
  _state: DelegationState,
  event: DelegationEvent
): DelegationState {
  const delegation = fromDelegationV2(
    requirePresent(event.data.delegation, "delegation", event.type)
  );
  return match(event)
    .with({ type: "MaintenanceDelegationRemediated" }, ({ data }) =>
      data.deleted ? markedDeleted(delegation) : replaced(delegation)
    )
    .otherwise(() => replaced(delegation));
}
