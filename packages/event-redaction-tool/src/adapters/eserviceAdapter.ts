import {
  Descriptor,
  EService,
  EServiceEvent,
  EServiceEventV1,
  EServiceEventV2,
  fromDescriptorV1,
  fromDocumentV1,
  fromEServiceV1,
  fromEServiceV2,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  EntityState,
  markedDeletedKeepingLastState,
  replaced,
  requireEntity,
  requirePresent,
  StateAdapterError,
  replaceExistingBy,
  upsertBy,
} from "./state.js";

export type EServiceState = EntityState<EService>;

export function applyEServiceEvent(
  state: EServiceState,
  event: EServiceEvent
): EServiceState {
  return match(event)
    .with({ event_version: 1 }, (e) => applyEServiceEventV1(state, e))
    .with({ event_version: 2 }, (e) => applyEServiceEventV2(e))
    .exhaustive();
}

function applyEServiceEventV2(event: EServiceEventV2): EServiceState {
  const eservice = fromEServiceV2(
    requirePresent(event.data.eservice, "eservice", event.type)
  );
  return match(event)
    .with({ type: "EServiceDeleted" }, () =>
      markedDeletedKeepingLastState(eservice)
    )
    .with({ type: "MaintenanceEServiceRemediated" }, ({ data }) =>
      data.deleted
        ? markedDeletedKeepingLastState(eservice)
        : replaced(eservice)
    )
    .otherwise(() => replaced(eservice));
}

function applyEServiceEventV1(
  state: EServiceState,
  event: EServiceEventV1
): EServiceState {
  return match(event)
    .with(
      { type: "EServiceAdded" },
      { type: "ClonedEServiceAdded" },
      { type: "EServiceUpdated" },
      { type: "MovedAttributesFromEserviceToDescriptors" },
      { type: "EServiceRiskAnalysisAdded" },
      { type: "EServiceRiskAnalysisUpdated" },
      { type: "EServiceRiskAnalysisDeleted" },
      ({ type, data }) =>
        replaced(
          fromEServiceV1(requirePresent(data.eservice, "eservice", type))
        )
    )
    .with({ type: "EServiceWithDescriptorsDeleted" }, ({ type, data }) => {
      const eserviceBeforeDeletion = fromEServiceV1(
        requirePresent(data.eservice, "eservice", type)
      );
      return replaced(
        withoutDescriptor(eserviceBeforeDeletion, data.descriptorId)
      );
    })
    .with(
      { type: "EServiceDescriptorAdded" },
      { type: "EServiceDescriptorUpdated" },
      ({ type, data }) => {
        const eservice = requireEntity(state, type);
        const descriptor = fromDescriptorV1(
          requirePresent(data.eserviceDescriptor, "eserviceDescriptor", type)
        );
        return replaced({
          ...eservice,
          descriptors: upsertBy(
            eservice.descriptors,
            descriptor,
            ({ id }) => id
          ),
        });
      }
    )
    .with({ type: "EServiceDocumentAdded" }, ({ type, data }) => {
      const document = fromDocumentV1(
        requirePresent(data.document, "document", type)
      );
      return updateDescriptor(
        state,
        type,
        data.descriptorId,
        (descriptor) =>
          data.isInterface
            ? {
                ...descriptor,
                interface: document,
                serverUrls: data.serverUrls,
              }
            : {
                ...descriptor,
                docs: upsertBy(descriptor.docs, document, ({ id }) => id),
              },
        { onMissingDescriptor: "fail" }
      );
    })
    .with({ type: "EServiceDocumentUpdated" }, ({ type, data }) => {
      const document = fromDocumentV1(
        requirePresent(data.updatedDocument, "updatedDocument", type)
      );
      return updateDescriptor(state, type, data.descriptorId, (descriptor) =>
        isInterfaceOf(descriptor, document.id)
          ? { ...descriptor, interface: document, serverUrls: data.serverUrls }
          : {
              ...descriptor,
              docs: replaceExistingBy(
                descriptor.docs,
                document,
                ({ id }) => id
              ),
            }
      );
    })
    .with({ type: "EServiceDocumentDeleted" }, ({ type, data }) =>
      updateDescriptor(state, type, data.descriptorId, (descriptor) =>
        isInterfaceOf(descriptor, data.documentId)
          ? { ...descriptor, interface: undefined, serverUrls: [] }
          : {
              ...descriptor,
              docs: descriptor.docs.filter(({ id }) => id !== data.documentId),
            }
      )
    )
    .with({ type: "EServiceDeleted" }, ({ type }) =>
      markedDeletedKeepingLastState(requireEntity(state, type))
    )
    .exhaustive();
}

const withoutDescriptor = (
  eservice: EService,
  descriptorId: string
): EService => ({
  ...eservice,
  descriptors: eservice.descriptors.filter(({ id }) => id !== descriptorId),
});

const isInterfaceOf = (descriptor: Descriptor, documentId: string): boolean =>
  descriptor.interface?.id === documentId;

function updateDescriptor(
  state: EServiceState,
  eventType: string,
  descriptorId: string,
  update: (descriptor: Descriptor) => Descriptor,
  {
    onMissingDescriptor,
  }: { onMissingDescriptor: "fail" | "ignoreLikeTheWriter" } = {
    onMissingDescriptor: "ignoreLikeTheWriter",
  }
): EServiceState {
  const eservice = requireEntity(state, eventType);
  if (
    onMissingDescriptor === "fail" &&
    !eservice.descriptors.some(({ id }) => id === descriptorId)
  ) {
    throw new StateAdapterError(
      `${eventType} references descriptor ${descriptorId}, missing from the state`
    );
  }
  return replaced({
    ...eservice,
    descriptors: eservice.descriptors.map((descriptor) =>
      descriptor.id === descriptorId ? update(descriptor) : descriptor
    ),
  });
}
