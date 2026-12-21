import {
  Agreement,
  AgreementEvent,
  AgreementEventV1,
  AgreementEventV2,
  fromAgreementDocumentV1,
  fromAgreementV1,
  fromAgreementV2,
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

type AgreementState = EntityState<Agreement>;

export function applyAgreementEvent(
  state: AgreementState,
  event: AgreementEvent
): AgreementState {
  return match(event)
    .with({ event_version: 1 }, (e) => applyAgreementEventV1(state, e))
    .with({ event_version: 2 }, (e) => applyAgreementEventV2(e))
    .exhaustive();
}

function applyAgreementEventV2(event: AgreementEventV2): AgreementState {
  const agreement = fromAgreementV2(
    requirePresent(event.data.agreement, "agreement", event.type)
  );
  return match(event)
    .with(
      { type: "AgreementDeleted" },
      { type: "AgreementDeletedByRevokedDelegation" },
      () => markedDeletedKeepingLastState(agreement)
    )
    .with({ type: "MaintenanceAgreementRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeletedKeepingLastState(agreement)
        : replaced(agreement)
    )
    .otherwise(() => replaced(agreement));
}

function applyAgreementEventV1(
  state: AgreementState,
  event: AgreementEventV1
): AgreementState {
  return match(event)
    .with(
      { type: "AgreementAdded" },
      { type: "AgreementUpdated" },
      { type: "AgreementActivated" },
      { type: "AgreementSuspended" },
      { type: "AgreementDeactivated" },
      { type: "VerifiedAttributeUpdated" },
      ({ type, data }) =>
        replaced(
          fromAgreementV1(requirePresent(data.agreement, "agreement", type))
        )
    )
    .with({ type: "AgreementConsumerDocumentAdded" }, ({ type, data }) => {
      const agreement = requireEntity(state, type);
      const document = fromAgreementDocumentV1(
        requirePresent(data.document, "document", type)
      );
      return replaced({
        ...agreement,
        consumerDocuments: upsertBy(
          agreement.consumerDocuments,
          document,
          ({ id }) => id
        ),
      });
    })
    .with({ type: "AgreementConsumerDocumentRemoved" }, ({ type, data }) => {
      const agreement = requireEntity(state, type);
      return replaced({
        ...agreement,
        consumerDocuments: agreement.consumerDocuments.filter(
          ({ id }) => id !== data.documentId
        ),
      });
    })
    .with({ type: "AgreementContractAdded" }, ({ type, data }) =>
      replaced({
        ...requireEntity(state, type),
        contract: fromAgreementDocumentV1(
          requirePresent(data.contract, "contract", type)
        ),
      })
    )
    .with({ type: "AgreementDeleted" }, ({ type }) =>
      markedDeletedKeepingLastState(requireEntity(state, type))
    )
    .exhaustive();
}
