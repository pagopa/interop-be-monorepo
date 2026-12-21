import {
  fromPurposeV1,
  fromPurposeV2,
  fromPurposeVersionV1,
  Purpose,
  PurposeEvent,
  PurposeEventV1,
  PurposeEventV2,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeletedKeepingLastState,
  replaced,
  requireEntity,
  requirePresent,
  upsertBy,
} from "./state.js";

type PurposeState = EntityState<Purpose>;

export function applyPurposeEvent(
  state: PurposeState,
  event: PurposeEvent
): PurposeState {
  return match(event)
    .with({ event_version: 1 }, (e) => applyPurposeEventV1(state, e))
    .with({ event_version: 2 }, (e) => applyPurposeEventV2(e))
    .exhaustive();
}

function applyPurposeEventV2(event: PurposeEventV2): PurposeState {
  const purpose = fromPurposeV2(
    requirePresent(event.data.purpose, "purpose", event.type)
  );
  return match(event)
    .with(
      { type: "DraftPurposeDeleted" },
      { type: "WaitingForApprovalPurposeDeleted" },
      { type: "PurposeDeletedByRevokedDelegation" },
      () => markedDeletedKeepingLastState(purpose)
    )
    .with({ type: "MaintenancePurposeRemediated" }, ({ data }) =>
      data.deleted ? markedDeletedKeepingLastState(purpose) : replaced(purpose)
    )
    .otherwise(() => replaced(purpose));
}

function applyPurposeEventV1(
  state: PurposeState,
  event: PurposeEventV1
): PurposeState {
  return match(event)
    .with(
      { type: "PurposeCreated" },
      { type: "PurposeUpdated" },
      { type: "PurposeVersionActivated" },
      { type: "PurposeVersionSuspended" },
      { type: "PurposeVersionArchived" },
      { type: "PurposeVersionWaitedForApproval" },
      { type: "PurposeVersionRejected" },
      ({ type, data }) =>
        replaced(fromPurposeV1(requirePresent(data.purpose, "purpose", type)))
    )
    .with(
      { type: "PurposeVersionCreated" },
      { type: "PurposeVersionUpdated" },
      ({ type, data }) => {
        const purpose = requireEntity(state, type);
        const version = fromPurposeVersionV1(
          requirePresent(data.version, "version", type)
        );
        return replaced({
          ...purpose,
          versions: upsertBy(purpose.versions, version, ({ id }) => id),
        });
      }
    )
    .with({ type: "PurposeVersionDeleted" }, ({ type, data }) => {
      const purpose = requireEntity(state, type);
      return replaced({
        ...purpose,
        versions: purpose.versions.filter(({ id }) => id !== data.versionId),
      });
    })
    .with({ type: "PurposeDeleted" }, ({ type }) =>
      markedDeletedKeepingLastState(requireEntity(state, type))
    )
    .exhaustive();
}
