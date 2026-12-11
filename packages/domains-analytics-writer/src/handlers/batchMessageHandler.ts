/* eslint-disable functional/immutable-data */

import { KafkaMessage } from "kafkajs";
import { decodeKafkaMessage } from "pagopa-interop-commons";
import {
  EServiceEventEnvelopeV1,
  EServiceEventEnvelopeV2,
  EServiceEvent,
  AgreementEventEnvelopeV1,
  AgreementEventEnvelopeV2,
  AgreementEvent,
  AttributeEvent,
  PurposeEventEnvelopeV1,
  PurposeEventEnvelopeV2,
  PurposeEvent,
  TenantEventEnvelopeV1,
  TenantEventEnvelopeV2,
  TenantEventEnvelopeV3,
  TenantEventEnvelope,
  TenantEvent,
  AuthorizationEventEnvelopeV1,
  AuthorizationEventEnvelopeV2,
  AuthorizationEvent,
  DelegationEventEnvelopeV2,
  DelegationEvent,
  EServiceTemplateEventEnvelopeV2,
  EServiceTemplateEvent,
  PurposeTemplateEventEnvelope,
  PurposeTemplateEvent,
  genericInternalError,
  AttributeEventEnvelope,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import { config } from "../config/config.js";
import { DBContext } from "../db/db.js";
import { handleAgreementMessageV1 } from "./agreement/consumerServiceV1.js";
import { handleAgreementMessageV2 } from "./agreement/consumerServiceV2.js";
import { handleAttributeMessageV1 } from "./attribute/consumerServiceV1.js";
import { handleAuthorizationMessageV1 } from "./authorization/consumerServiceV1.js";
import { handleAuthorizationEventMessageV2 } from "./authorization/consumerServiceV2.js";
import { handleCatalogMessageV1 } from "./catalog/consumerServiceV1.js";
import { handleCatalogMessageV2 } from "./catalog/consumerServiceV2.js";
import { handleDelegationMessageV2 } from "./delegation/consumerServiceV2.js";
import { handleEserviceTemplateMessageV2 } from "./eservice-template/consumerServiceV2.js";
import { handlePurposeTemplateMessageV2 } from "./purpose-template/consumerServiceV2.js";
import { handlePurposeMessageV1 } from "./purpose/consumerServiceV1.js";
import { handlePurposeMessageV2 } from "./purpose/consumerServiceV2.js";
import { handleTenantMessageV1 } from "./tenant/consumerServiceV1.js";
import { handleTenantMessageV2 } from "./tenant/consumerServiceV2.js";
import { handleTenantMessageV3 } from "./tenant/consumerServiceV3.js";

/**
 * Processes a list of Kafka messages for the specified topic by decoding each message and invoking the corresponding handler.
 *
 * @param {KafkaMessage[]} kafkaMessages - An array of Kafka messages belonging to the given topic.
 * @param {string} topic - The Kafka topic from which the messages originate.
 * @param {DBContext} dbContext - The database context required by the handlers.
 * @returns {Promise<void>} A promise that resolves when all messages have been processed.
 * @throws {Error} If the topic is unknown.
 */
export async function executeTopicHandler(
  kafkaMessages: KafkaMessage[],
  topic: string,
  dbContext: DBContext
): Promise<void> {
  await match(topic)
    .with(config.catalogTopic, async () => {
      const eserviceV1: EServiceEventEnvelopeV1[] = [];
      const eserviceV2: EServiceEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, EServiceEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 1 }, (msg) => eserviceV1.push(msg))
          .with({ event_version: 2 }, (msg) => eserviceV2.push(msg))
          .exhaustive();
      }
      if (eserviceV1.length > 0) {
        await handleCatalogMessageV1(eserviceV1, dbContext);
      }
      if (eserviceV2.length > 0) {
        await handleCatalogMessageV2(eserviceV2, dbContext);
      }
    })
    .with(config.agreementTopic, async () => {
      const agreementV1: AgreementEventEnvelopeV1[] = [];
      const agreementV2: AgreementEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, AgreementEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 1 }, (msg) => agreementV1.push(msg))
          .with({ event_version: 2 }, (msg) => agreementV2.push(msg))
          .exhaustive();
      }
      if (agreementV1.length > 0) {
        await handleAgreementMessageV1(agreementV1, dbContext);
      }
      if (agreementV2.length > 0) {
        await handleAgreementMessageV2(agreementV2, dbContext);
      }
    })
    .with(config.attributeTopic, async () => {
      const attributeV1: AttributeEventEnvelope[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, AttributeEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 1 }, (msg) => attributeV1.push(msg))
          .exhaustive();
      }
      if (attributeV1.length > 0) {
        await handleAttributeMessageV1(attributeV1, dbContext);
      }
    })
    .with(config.purposeTopic, async () => {
      const purposeV1: PurposeEventEnvelopeV1[] = [];
      const purposeV2: PurposeEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, PurposeEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 1 }, (msg) => purposeV1.push(msg))
          .with({ event_version: 2 }, (msg) => purposeV2.push(msg))
          .exhaustive();
      }
      if (purposeV1.length > 0) {
        await handlePurposeMessageV1(purposeV1, dbContext);
      }
      if (purposeV2.length > 0) {
        await handlePurposeMessageV2(purposeV2, dbContext);
      }
    })
    .with(config.tenantTopic, async () => {
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, TenantEvent)
      );
      for (const run of splitTenantEventsIntoRuns(decodedMessages)) {
        await match(run)
          .with({ eventVersion: 1 }, ({ messages }) =>
            handleTenantMessageV1(messages, dbContext)
          )
          .with({ eventVersion: 2 }, ({ messages }) =>
            handleTenantMessageV2(messages, dbContext)
          )
          .with({ eventVersion: 3 }, ({ messages }) =>
            handleTenantMessageV3(messages, dbContext)
          )
          .exhaustive();
      }
    })
    .with(config.authorizationTopic, async () => {
      const authV1: AuthorizationEventEnvelopeV1[] = [];
      const authV2: AuthorizationEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, AuthorizationEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 1 }, (msg) => authV1.push(msg))
          .with({ event_version: 2 }, (msg) => authV2.push(msg))
          .exhaustive();
      }
      if (authV1.length > 0) {
        await handleAuthorizationMessageV1(authV1, dbContext);
      }
      if (authV2.length > 0) {
        await handleAuthorizationEventMessageV2(authV2, dbContext);
      }
    })
    .with(config.delegationTopic, async () => {
      const delegationV2: DelegationEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, DelegationEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 2 }, (msg) => delegationV2.push(msg))
          .exhaustive();
      }
      if (delegationV2.length > 0) {
        await handleDelegationMessageV2(delegationV2, dbContext);
      }
    })
    .with(config.eserviceTemplateTopic, async () => {
      const templateV2: EServiceTemplateEventEnvelopeV2[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, EServiceTemplateEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 2 }, (msg) => templateV2.push(msg))
          .exhaustive();
      }
      if (templateV2.length > 0) {
        await handleEserviceTemplateMessageV2(templateV2, dbContext);
      }
    })
    .with(config.purposeTemplateTopic, async () => {
      const purposeTemplateV2: PurposeTemplateEventEnvelope[] = [];
      const decodedMessages = kafkaMessages.map((message) =>
        decodeKafkaMessage(message, PurposeTemplateEvent)
      );
      for (const decoded of decodedMessages) {
        match(decoded)
          .with({ event_version: 2 }, (msg) => purposeTemplateV2.push(msg))
          .exhaustive();
      }
      if (purposeTemplateV2.length > 0) {
        await handlePurposeTemplateMessageV2(purposeTemplateV2, dbContext);
      }
    })
    .otherwise(() => {
      throw genericInternalError(`Unknown topic`);
    });
}

type TenantEventRun =
  | { eventVersion: 1; messages: TenantEventEnvelopeV1[] }
  | { eventVersion: 2; messages: TenantEventEnvelopeV2[] }
  | { eventVersion: 3; messages: TenantEventEnvelopeV3[] };

/**
 * Splits the tenant events into runs of consecutive events with the same
 * version, keeping the Kafka order.
 *
 * Handling all the events of a version before those of the next one would
 * apply an event after a newer one of the same tenant whenever a V2 event
 * follows a V3 event, e.g. after the tenant events V3 feature flag is turned
 * off again. The tenant row would be protected by its metadata_version, but
 * the older event could restore the related rows removed by the newer one, or
 * undo a logical deletion.
 */
function splitTenantEventsIntoRuns(
  messages: TenantEventEnvelope[]
): TenantEventRun[] {
  const runs: TenantEventRun[] = [];
  for (const message of messages) {
    const lastRun = runs[runs.length - 1];
    match(message)
      .with({ event_version: 1 }, (msg) =>
        match(lastRun)
          .with({ eventVersion: 1 }, (run) => run.messages.push(msg))
          .otherwise(() => runs.push({ eventVersion: 1, messages: [msg] }))
      )
      .with({ event_version: 2 }, (msg) =>
        match(lastRun)
          .with({ eventVersion: 2 }, (run) => run.messages.push(msg))
          .otherwise(() => runs.push({ eventVersion: 2, messages: [msg] }))
      )
      .with({ event_version: 3 }, (msg) =>
        match(lastRun)
          .with({ eventVersion: 3 }, (run) => run.messages.push(msg))
          .otherwise(() => runs.push({ eventVersion: 3, messages: [msg] }))
      )
      .exhaustive();
  }
  return runs;
}
