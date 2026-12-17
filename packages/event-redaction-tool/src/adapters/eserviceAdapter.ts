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
  markedDeleted,
  replaced,
  requireEntity,
  requirePresent,
  StateAdapterError,
  updateBy,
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

/** Every V2 event carries the complete e-service. */
function applyEServiceEventV2(event: EServiceEventV2): EServiceState {
  const eservice = fromEServiceV2(
    requirePresent(event.data.eservice, "eservice", event.type)
  );
  return match(event)
    .with({ type: "EServiceDeleted" }, () => markedDeleted(eservice))
    .with({ type: "MaintenanceEServiceRemediated" }, ({ data }) =>
      data.deleted ? markedDeleted(eservice) : replaced(eservice)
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
      // The event carries the e-service before the descriptor deletion.
      const eservice = fromEServiceV1(
        requirePresent(data.eservice, "eservice", type)
      );
      return replaced({
        ...eservice,
        descriptors: eservice.descriptors.filter(
          ({ id }) => id !== data.descriptorId
        ),
      });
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
        // The writer fails on a document of a missing descriptor.
        { required: true }
      );
    })
    .with({ type: "EServiceDocumentUpdated" }, ({ type, data }) => {
      const document = fromDocumentV1(
        requirePresent(data.updatedDocument, "updatedDocument", type)
      );
      // As the writer: the server URLs change only with the interface.
      return updateDescriptor(state, type, data.descriptorId, (descriptor) =>
        descriptor.interface?.id === document.id
          ? { ...descriptor, interface: document, serverUrls: data.serverUrls }
          : {
              ...descriptor,
              docs: updateBy(descriptor.docs, document, ({ id }) => id),
            }
      );
    })
    .with({ type: "EServiceDocumentDeleted" }, ({ type, data }) =>
      updateDescriptor(state, type, data.descriptorId, (descriptor) =>
        descriptor.interface?.id === data.documentId
          ? { ...descriptor, interface: undefined, serverUrls: [] }
          : {
              ...descriptor,
              docs: descriptor.docs.filter(({ id }) => id !== data.documentId),
            }
      )
    )
    .with({ type: "EServiceDeleted" }, ({ type }) =>
      markedDeleted(requireEntity(state, type))
    )
    .exhaustive();
}

/**
 * Changes a descriptor of the e-service. A missing descriptor is ignored,
 * as the writer does, unless required.
 */
function updateDescriptor(
  state: EServiceState,
  eventType: string,
  descriptorId: string,
  update: (descriptor: Descriptor) => Descriptor,
  { required }: { required: boolean } = { required: false }
): EServiceState {
  const eservice = requireEntity(state, eventType);
  if (required && !eservice.descriptors.some(({ id }) => id === descriptorId)) {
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
