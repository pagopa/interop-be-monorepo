import { Logger } from "pagopa-interop-commons";
import {
  DelegationEventEnvelopeV2,
  delegationKind,
  fromDelegationV2,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import {
  toConsumerDelegationM2MEventSQL,
  toProducerDelegationM2MEventSQL,
} from "../models/delegationM2MEventAdapterSQL.js";
import {
  createConsumerDelegationM2MEvent,
  createProducerDelegationM2MEvent,
} from "../services/event-builders/delegationM2MEventBuilder.js";
import { M2MEventWriterServiceSQL } from "../services/m2mEventWriterServiceSQL.js";
import { assertDelegationExistsInEvent } from "../services/validators.js";

export async function handleDelegationEvent(
  decodedMessage: DelegationEventEnvelopeV2,
  eventTimestamp: Date,
  logger: Logger,
  m2mEventWriterService: M2MEventWriterServiceSQL
): Promise<void> {
  assertDelegationExistsInEvent(decodedMessage);
  const delegation = fromDelegationV2(decodedMessage.data.delegation);

  logger.info(
    `Creating ${delegation.kind} M2M Event - type ${decodedMessage.type}, delegationId ${delegation.id}`
  );

  return (
    match(decodedMessage)
      .with(
        {
          type: P.union(
            "ConsumerDelegationSubmitted",
            "ConsumerDelegationApproved",
            "ConsumerDelegationRejected",
            "ConsumerDelegationRevoked"
          ),
        },
        async (event) => {
          const m2mEvent = createConsumerDelegationM2MEvent(
            delegation,
            event.version,
            event.type,
            eventTimestamp
          );

          /**
           * When a consumer delegation is revoked, remove all consumer delegation-related data
           * from existing m2m events so delegates lose access to past events.
           */
          if (event.type === "ConsumerDelegationRevoked") {
            await m2mEventWriterService.removeConsumerDelegationVisibility(
              delegation.id
            );
          }

          await m2mEventWriterService.insertConsumerDelegationM2MEvent(
            toConsumerDelegationM2MEventSQL(m2mEvent)
          );
        }
      )
      .with(
        {
          type: P.union(
            "ProducerDelegationSubmitted",
            "ProducerDelegationApproved",
            "ProducerDelegationRejected",
            "ProducerDelegationRevoked"
          ),
        },
        async (event) => {
          const m2mEvent = createProducerDelegationM2MEvent(
            delegation,
            event.version,
            event.type,
            eventTimestamp
          );

          /**
           * When a producer delegation is revoked, remove all producer delegation-related data
           * from existing m2m events so delegates lose access to past events.
           */
          if (event.type === "ProducerDelegationRevoked") {
            await m2mEventWriterService.removeProducerDelegationVisibility(
              delegation.id
            );
          }

          await m2mEventWriterService.insertProducerDelegationM2MEvent(
            toProducerDelegationM2MEventSQL(m2mEvent)
          );
        }
      )
      /**
       * Here we handle the events which we don't know from the event name the kind of delegation.
       * We need to check the kind of delegation in order to store the M2M event
       * in the correct table.
       */
      .with(
        { type: P.union("DelegationSignedContractGenerated") },
        async (event) => {
          await match(delegation.kind)
            .with(delegationKind.delegatedConsumer, () => {
              const m2mEvent = createConsumerDelegationM2MEvent(
                delegation,
                event.version,
                event.type,
                eventTimestamp
              );
              return m2mEventWriterService.insertConsumerDelegationM2MEvent(
                toConsumerDelegationM2MEventSQL(m2mEvent)
              );
            })
            .with(delegationKind.delegatedProducer, () => {
              const m2mEvent = createProducerDelegationM2MEvent(
                delegation,
                event.version,
                event.type,
                eventTimestamp
              );
              return m2mEventWriterService.insertProducerDelegationM2MEvent(
                toProducerDelegationM2MEventSQL(m2mEvent)
              );
            })
            .exhaustive();
        }
      )
      .with(
        {
          /**
           * We avoid exposing the unsigned document generation.
           * The user will only be able to see the signed one.
           */
          type: P.union(
            "DelegationContractGenerated",
            "MaintenanceDelegationRemediated"
          ),
        },
        () => Promise.resolve(void 0)
      )
      .exhaustive()
  );
}
