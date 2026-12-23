import {
  certifiedAttributesSatisfied,
  declaredAttributesSatisfied,
  verifiedAttributesSatisfied,
} from "pagopa-interop-agreement-lifecycle";
import { agreementApi } from "pagopa-interop-api-clients";
import {
  AppContext,
  assertPersonalDataAllowed,
  AuthData,
  CreateEvent,
  DB,
  FileManager,
  InternalAuthData,
  Logger,
  M2MAdminAuthData,
  M2MAuthData,
  Ownership,
  PersonalDataPrevention,
  UIAuthData,
  WithLogger,
  eventRepository,
  isFeatureFlagEnabled,
  ownership,
  validateNoHyperlinksSafe,
  deleteFiles,
} from "pagopa-interop-commons";
import {
  Agreement,
  AgreementDocument,
  AgreementDocumentId,
  AgreementEvent,
  AgreementId,
  AgreementState,
  AttributeId,
  Descriptor,
  DescriptorId,
  EService,
  EServiceId,
  ListResult,
  Tenant,
  TenantId,
  WithMetadata,
  agreementEventToBinaryData,
  agreementState,
  descriptorState,
  generateId,
  CompactTenant,
  CompactOrganization,
  CorrelationId,
  DelegationId,
  AgreementSignedContract,
} from "pagopa-interop-models";
import { match } from "ts-pattern";
import { z } from "zod";

import { config } from "../config/config.js";
import {
  agreementArchivableStates,
  agreementClonableStates,
  agreementCloningConflictingStates,
  agreementDeletableStates,
  agreementRejectableStates,
  agreementSuspendableStates,
  agreementUpdatableStates,
  agreementUpgradableStates,
  assertActivableState,
  assertRequesterCanActAsProducer,
  assertRequesterCanRetrieveAgreement,
  assertCanWorkOnConsumerDocuments,
  assertExpectedState,
  assertRequesterIsDelegateConsumer,
  assertSubmittableState,
  failOnActivationFailure,
  matchingCertifiedAttributes,
  matchingDeclaredAttributes,
  matchingVerifiedAttributes,
  validateActivationOnDescriptor,
  validateActiveSuspendedOrPendingAgreement,
  validateCertifiedAttributes,
  validateCreationOnDescriptor,
  validateSubmitOnDescriptor,
  verifyCreationConflictingAgreements,
  verifySubmissionConflictingAgreements,
  assertRequesterCanActAsConsumer,
  getOrganizationRole,
  assertAgreementIsPending,
  assertAgreementIsSuspended,
} from "../model/domain/agreement-validators.js";
import { apiAgreementDocumentToAgreementDocument } from "../model/domain/apiConverter.js";
import {
  agreementActivationFailed,
  agreementAlreadyExists,
  agreementDocumentAlreadyExists,
  agreementDocumentNotFound,
  agreementNotFound,
  agreementSubmissionFailed,
  delegationNotFound,
  descriptorNotFound,
  eServiceNotFound,
  noNewerDescriptor,
  tenantIsNotTheDelegateConsumer,
  publishedDescriptorNotFound,
  tenantNotFound,
  unexpectedVersionFormat,
  tenantIsNotTheDelegate,
} from "../model/domain/errors.js";
import {
  ActiveDelegations,
  CompactEService,
  UpdateAgreementSeed,
} from "../model/domain/models.js";
import {
  toCreateEventAgreementAdded,
  toCreateEventAgreementArchivedByConsumer,
  toCreateEventAgreementArchivedByRevokedDelegation,
  toCreateEventAgreementArchivedByUpgrade,
  toCreateEventAgreementConsumerDocumentAdded,
  toCreateEventAgreementConsumerDocumentRemoved,
  toCreateEventAgreementDeleted,
  toCreateEventAgreementDeletedByRevokedDelegation,
  toCreateEventAgreementRejected,
  toCreateEventAgreementSetMissingCertifiedAttributesByPlatform,
  toCreateEventAgreementSubmitted,
  toCreateEventDraftAgreementUpdated,
  toCreateEventAgreementDocumentGenerated,
  toCreateEventAgreementSignedContractGenerated,
  toCreateEventAgreementActivated,
} from "../model/domain/toEvent.js";
import {
  archiveRelatedToAgreements,
  createActivationEvent,
  createActivationUpdateAgreementSeed,
} from "./agreementActivationProcessor.js";
import { createStamp } from "./agreementStampUtils.js";
import {
  agreementStateByFlags,
  computeAgreementsStateByAttribute,
  nextStateByAttributesFSM,
  suspendedByConsumerFlag,
  suspendedByPlatformFlag,
  suspendedByProducerFlag,
} from "./agreementStateProcessor.js";
import {
  createSubmissionUpdateAgreementSeed,
  isActiveOrSuspended,
  validateConsumerEmail,
} from "./agreementSubmissionProcessor.js";
import {
  createAgreementSuspendedEvent,
  createSuspensionUpdatedAgreement,
} from "./agreementSuspensionProcessor.js";
import { createUpgradeOrNewDraft } from "./agreementUpgradeProcessor.js";
import {
  AgreementEServicesQueryFilters,
  AgreementQueryFiltersWithExactConsumerIdMatch,
} from "./readModelService.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

export const retrieveEService = async (
  eserviceId: EServiceId,
  readModelService: ReadModelServiceSQL
): Promise<EService> => {
  const eservice = await readModelService.getEServiceById(eserviceId);
  if (!eservice) {
    throw eServiceNotFound(eserviceId);
  }
  return eservice;
};

const retrieveAgreement = async (
  agreementId: AgreementId,
  readModelService: ReadModelServiceSQL
): Promise<WithMetadata<Agreement>> => {
  const agreement = await readModelService.getAgreementById(agreementId);
  if (!agreement) {
    throw agreementNotFound(agreementId);
  }

  return agreement;
};

const retrieveTenant = async (
  tenantId: TenantId,
  readModelService: ReadModelServiceSQL
): Promise<Tenant> => {
  const tenant = await readModelService.getTenantById(tenantId);
  if (!tenant) {
    throw tenantNotFound(tenantId);
  }
  return tenant;
};

const retrieveDescriptor = (
  descriptorId: DescriptorId,
  eservice: EService
): Descriptor => {
  const descriptor = eservice.descriptors.find(
    (d: Descriptor) => d.id === descriptorId
  );

  if (!descriptor) {
    throw descriptorNotFound(eservice.id, descriptorId);
  }

  return descriptor;
};

function retrieveAgreementDocument(
  agreement: Agreement,
  documentId: AgreementDocumentId
): AgreementDocument {
  const document = agreement.consumerDocuments.find((d) => d.id === documentId);

  if (!document) {
    throw agreementDocumentNotFound(documentId, agreement.id);
  }
  return document;
}

const getActiveConsumerAndProducerDelegations = async (
  agreement: Agreement,
  readModelService: ReadModelServiceSQL,
  cachedActiveDelegations?: ActiveDelegations
): Promise<ActiveDelegations> => ({
  producerDelegation:
    cachedActiveDelegations?.producerDelegation ??
    (await readModelService.getActiveProducerDelegationByEserviceId(
      agreement.eserviceId
    )),
  consumerDelegation:
    cachedActiveDelegations?.consumerDelegation ??
    (await readModelService.getActiveConsumerDelegationByAgreement(agreement)),
});

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type, max-params
export function agreementServiceBuilder(
  dbInstance: DB,
  readModelService: ReadModelServiceSQL,
  fileManager: FileManager,
  personalDataPrevention: PersonalDataPrevention
) {
  const repository = eventRepository(dbInstance, agreementEventToBinaryData);

  const performAgreementActivation = async (
    agreement: WithMetadata<Agreement>,
    agreementOwnership: Ownership,
    authData: UIAuthData | M2MAdminAuthData,
    activeDelegations: ActiveDelegations,
    correlationId: string & z.BRAND<"CorrelationId">,
    isFirstActivation: boolean
  ): Promise<WithMetadata<Agreement>> => {
    const eservice = await retrieveEService(
      agreement.data.eserviceId,
      readModelService
    );

    const descriptor = validateActivationOnDescriptor(
      eservice,
      agreement.data.descriptorId,
      isFirstActivation
    );

    const consumer = await retrieveTenant(
      agreement.data.consumerId,
      readModelService
    );

    /* nextAttributesState VS targetDestinationState
    -- targetDestinationState is the state where the caller wants to go (active, in this case)
    -- nextStateByAttributes is the next state of the Agreement based the attributes of the consumer
    */
    const targetDestinationState = agreementState.active;
    const nextStateByAttributes = nextStateByAttributesFSM(
      agreement.data,
      descriptor,
      consumer
    );

    const suspendedByPlatform = suspendedByPlatformFlag(nextStateByAttributes);

    const setToMissingCertifiedAttributesByPlatformEvent =
      maybeCreateSetToMissingCertifiedAttributesByPlatformEvent(
        agreement,
        nextStateByAttributes,
        suspendedByPlatform,
        correlationId
      );
    if (setToMissingCertifiedAttributesByPlatformEvent) {
      /* In this case, it means that one of the certified attributes is not
        valid anymore. We put the agreement in the missingCertifiedAttributes state
        and fail the activation */
      await repository.createEvent(
        setToMissingCertifiedAttributesByPlatformEvent
      );
      throw agreementActivationFailed(agreement.data.id);
    }

    const { suspendedByConsumer, suspendedByProducer } = getSuspensionFlags(
      agreementOwnership,
      agreement.data,
      authData,
      targetDestinationState,
      activeDelegations
    );

    const newState = agreementStateByFlags(
      nextStateByAttributes,
      suspendedByProducer,
      suspendedByConsumer,
      suspendedByPlatform
    );

    failOnActivationFailure(newState, agreement.data);

    const updatedAgreementSeed: UpdateAgreementSeed =
      createActivationUpdateAgreementSeed({
        isFirstActivation,
        newState,
        descriptor,
        consumer,
        eservice,
        authData,
        agreement: agreement.data,
        suspendedByConsumer,
        suspendedByProducer,
        suspendedByPlatform,
        activeDelegations,
        agreementOwnership,
      });

    const updatedAgreementWithoutContract: Agreement = {
      ...agreement.data,
      ...updatedAgreementSeed,
    };

    const suspendedByPlatformChanged =
      agreement.data.suspendedByPlatform !==
      updatedAgreementWithoutContract.suspendedByPlatform;

    const activationEvents = await createActivationEvent(
      isFirstActivation,
      updatedAgreementWithoutContract,
      agreement.data.suspendedByPlatform,
      suspendedByPlatformChanged,
      agreement.metadata.version,
      agreementOwnership,
      descriptor,
      consumer,
      correlationId
    );

    const archiveEvents = await archiveRelatedToAgreements(
      agreement.data,
      authData,
      activeDelegations,
      readModelService,
      correlationId
    );

    const createdEvents = await repository.createEvents([
      ...activationEvents,
      ...archiveEvents,
    ]);

    return {
      data: updatedAgreementWithoutContract,
      metadata: {
        version:
          createdEvents.latestNewVersions.get(
            updatedAgreementWithoutContract.id
          ) ?? 0,
      },
    };
  };
  return {
    async getAgreements(
      filters: AgreementQueryFiltersWithExactConsumerIdMatch,
      limit: number,
      offset: number,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<ListResult<Agreement>> {
      logger.info(
        `Getting agreements with filters: ${JSON.stringify(
          filters
        )}, offset = ${offset}, limit = ${limit}`
      );

      // Permissions are checked in the readModelService
      return await readModelService.getAgreements(
        authData.organizationId,
        filters,
        limit,
        offset
      );
    },
    async getAgreementById(
      agreementId: AgreementId,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Retrieving agreement by id ${agreementId}`);

      const agreement = await retrieveAgreement(agreementId, readModelService);
      await assertRequesterCanRetrieveAgreement(
        agreement.data,
        authData,
        readModelService
      );
      return agreement;
    },
    async createAgreement(
      {
        eserviceId,
        descriptorId,
        delegationId,
      }: {
        eserviceId: EServiceId;
        descriptorId: DescriptorId;
        delegationId?: DelegationId;
      },
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Creating agreement for EService ${eserviceId} and Descriptor ${descriptorId}${
          delegationId ? ` with delegation ${delegationId}` : ""
        }`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      const descriptor = validateCreationOnDescriptor(eservice, descriptorId);

      const consumer = await getConsumerFromDelegationOrRequester(
        eserviceId,
        delegationId,
        authData,
        readModelService
      );

      await verifyCreationConflictingAgreements(
        consumer.id,
        eserviceId,
        readModelService
      );

      if (eservice.producerId !== consumer.id) {
        validateCertifiedAttributes({ descriptor, consumer });
      }

      const agreement: Agreement = {
        id: generateId(),
        eserviceId,
        descriptorId,
        producerId: eservice.producerId,
        consumerId: consumer.id,
        state: agreementState.draft,
        verifiedAttributes: [],
        certifiedAttributes: [],
        certifiedDiscreteAttributes: [],
        declaredAttributes: [],
        consumerDocuments: [],
        createdAt: new Date(),
        stamps: {},
      };

      const { newVersion } = await repository.createEvent(
        toCreateEventAgreementAdded(agreement, correlationId)
      );

      return { data: agreement, metadata: { version: newVersion } };
    },
    async getAgreementsProducers(
      producerName: string | undefined,
      limit: number,
      offset: number,
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ListResult<CompactOrganization>> {
      logger.info(
        `Retrieving producers from agreements with producer name ${producerName}`
      );

      // Permissions are checked in the readModelService
      return await readModelService.getAgreementsProducers(
        authData.organizationId,
        producerName,
        limit,
        offset
      );
    },
    async getAgreementsConsumers(
      consumerName: string | undefined,
      limit: number,
      offset: number,
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ListResult<CompactOrganization>> {
      logger.info(
        `Retrieving consumers from agreements with consumer name ${consumerName}`
      );

      // Permissions are checked in the readModelService
      return await readModelService.getAgreementsConsumers(
        authData.organizationId,
        consumerName,
        limit,
        offset
      );
    },
    async updateAgreement(
      agreementId: AgreementId,
      agreement: agreementApi.AgreementUpdatePayload,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<Agreement> {
      logger.info(`Updating agreement ${agreementId}`);

      const agreementToBeUpdated = await retrieveAgreement(
        agreementId,
        readModelService
      );

      assertExpectedState(
        agreementId,
        agreementToBeUpdated.data.state,
        agreementUpdatableStates
      );

      const activeConsumerDelegation =
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreementToBeUpdated.data
        );
      assertRequesterCanActAsConsumer(
        agreementToBeUpdated.data,
        authData,
        activeConsumerDelegation
      );

      // The draft page sends the stored notes again, and clone or upgrade copy
      // notes written before the check: only changed notes are checked.
      const notesChanged =
        agreement.consumerNotes !== agreementToBeUpdated.data.consumerNotes;
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "consumerNotes",
            text: notesChanged ? agreement.consumerNotes : undefined,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const updatedAgreement: Agreement = {
        ...agreementToBeUpdated.data,
        consumerNotes: agreement.consumerNotes,
      };

      await repository.createEvent(
        toCreateEventDraftAgreementUpdated(
          updatedAgreement,
          agreementToBeUpdated.metadata.version,
          correlationId
        )
      );

      return updatedAgreement;
    },
    async deleteAgreementById(
      agreementId: AgreementId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<void> {
      logger.info(`Deleting agreement ${agreementId}`);

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertExpectedState(
        agreementId,
        agreement.data.state,
        agreementDeletableStates
      );

      assertRequesterCanActAsConsumer(
        agreement.data,
        authData,
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreement.data
        )
      );

      const documentPathsToDelete = agreement.data.consumerDocuments.map(
        (document) => document.path
      );
      const deletionEvent = toCreateEventAgreementDeleted(
        agreement.data,
        agreement.metadata.version,
        correlationId
      );

      await repository.createEvent(deletionEvent);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: documentPathsToDelete,
        logger,
      });
    },
    async internalDeleteAgreementAfterDelegationRevocation(
      agreementId: AgreementId,
      delegationId: DelegationId,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Deleting agreement ${agreementId} due to revocation of delegation ${delegationId}`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertExpectedState(
        agreementId,
        agreement.data.state,
        agreementDeletableStates
      );

      const documentPathsToDelete = agreement.data.consumerDocuments.map(
        (document) => document.path
      );
      const deletionEvent = toCreateEventAgreementDeletedByRevokedDelegation(
        agreement.data,
        delegationId,
        agreement.metadata.version,
        correlationId
      );

      await repository.createEvent(deletionEvent);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: documentPathsToDelete,
        logger,
      });
    },
    async submitAgreement(
      agreementId: AgreementId,
      payload: agreementApi.AgreementSubmissionPayload,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Submitting agreement ${agreementId}`);

      validateNoHyperlinksSafe(payload.consumerNotes);

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertSubmittableState(agreement.data.state, agreement.data.id);

      const activeDelegations = await getActiveConsumerAndProducerDelegations(
        agreement.data,
        readModelService
      );
      assertRequesterCanActAsConsumer(
        agreement.data,
        authData,
        activeDelegations.consumerDelegation
      );

      await verifySubmissionConflictingAgreements(
        agreement.data,
        readModelService
      );

      const consumer = await retrieveTenant(
        agreement.data.consumerId,
        readModelService
      );

      await validateConsumerEmail(consumer, agreement.data);

      const eservice = await retrieveEService(
        agreement.data.eserviceId,
        readModelService
      );

      const descriptor = await validateSubmitOnDescriptor(
        eservice,
        agreement.data.descriptorId
      );

      const nextStateByAttributes = nextStateByAttributesFSM(
        agreement.data,
        descriptor,
        consumer
      );

      const suspendedByPlatform = suspendedByPlatformFlag(
        nextStateByAttributes
      );

      const suspendedByProducer = suspendedByProducerFlag(
        agreement.data,
        authData.organizationId,
        nextStateByAttributes,
        activeDelegations.producerDelegation?.delegateId
      );

      const suspendedByConsumer = suspendedByConsumerFlag(
        agreement.data,
        authData.organizationId,
        nextStateByAttributes,
        activeDelegations.consumerDelegation?.delegateId
      );

      const setToMissingCertifiedAttributesByPlatformEvent =
        maybeCreateSetToMissingCertifiedAttributesByPlatformEvent(
          agreement,
          nextStateByAttributes,
          suspendedByPlatform,
          correlationId
        );

      if (setToMissingCertifiedAttributesByPlatformEvent) {
        /* In this case, it means that one of the certified attributes is not
          valid anymore. We put the agreement in the missingCertifiedAttributes state
          and fail the submission */

        await repository.createEvent(
          setToMissingCertifiedAttributesByPlatformEvent
        );
        throw agreementSubmissionFailed(agreement.data.id);
      }

      const newState = agreementStateByFlags(
        nextStateByAttributes,
        suspendedByProducer,
        suspendedByConsumer,
        suspendedByPlatform
      );

      validateActiveSuspendedOrPendingAgreement(agreement.data.id, newState);

      // The draft page sends the stored notes again, and clone or upgrade copy
      // notes written before the check: only changed notes are checked.
      const notesChanged =
        payload.consumerNotes !== agreement.data.consumerNotes;
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "consumerNotes",
            text: notesChanged ? payload.consumerNotes : undefined,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const updateSeed = createSubmissionUpdateAgreementSeed(
        descriptor,
        consumer,
        eservice,
        agreement.data,
        payload,
        newState,
        authData,
        suspendedByPlatform,
        activeDelegations.consumerDelegation
      );

      const agreements = (
        await readModelService.getAllAgreements({
          consumerId: agreement.data.consumerId,
          eserviceId: agreement.data.eserviceId,
          agreementStates: [agreementState.active, agreementState.suspended],
        })
      ).filter((a: WithMetadata<Agreement>) => a.data.id !== agreement.data.id);

      const submittedAgreement: Agreement = {
        ...agreement.data,
        ...updateSeed,
      };

      const archiveEvents: Array<CreateEvent<AgreementEvent>> =
        isActiveOrSuspended(submittedAgreement.state)
          ? agreements.map((a) =>
              createAgreementArchivedByUpgradeEvent(
                a,
                authData,
                activeDelegations,
                correlationId
              )
            )
          : [];

      const submissionEvents: Array<CreateEvent<AgreementEvent>> =
        submittedAgreement.state === agreementState.active
          ? [
              toCreateEventAgreementActivated(
                submittedAgreement,
                agreement.metadata.version,
                correlationId
              ),
              ...archiveEvents,
            ]
          : [
              toCreateEventAgreementSubmitted(
                submittedAgreement,
                agreement.metadata.version,
                correlationId
              ),
              ...archiveEvents,
            ];

      const createdEvents = await repository.createEvents(submissionEvents);

      return {
        data: submittedAgreement,
        metadata: {
          version:
            createdEvents.latestNewVersions.get(submittedAgreement.id) ?? 0,
        },
      };
    },
    async upgradeAgreement(
      agreementId: AgreementId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Upgrading agreement ${agreementId}`);

      const agreementToBeUpgraded = await retrieveAgreement(
        agreementId,
        readModelService
      );

      assertExpectedState(
        agreementId,
        agreementToBeUpgraded.data.state,
        agreementUpgradableStates
      );

      const activeDelegations = await getActiveConsumerAndProducerDelegations(
        agreementToBeUpgraded.data,
        readModelService
      );
      assertRequesterCanActAsConsumer(
        agreementToBeUpgraded.data,
        authData,
        activeDelegations.consumerDelegation
      );

      const eservice = await retrieveEService(
        agreementToBeUpgraded.data.eserviceId,
        readModelService
      );

      const newDescriptor = eservice.descriptors.find(
        (d) => d.state === descriptorState.published
      );
      if (newDescriptor === undefined) {
        throw publishedDescriptorNotFound(eservice.id);
      }
      const latestDescriptorVersion = z
        .preprocess((x) => Number(x), z.number())
        .safeParse(newDescriptor.version);
      if (!latestDescriptorVersion.success) {
        throw unexpectedVersionFormat(eservice.id, newDescriptor.id);
      }

      const currentDescriptor = retrieveDescriptor(
        agreementToBeUpgraded.data.descriptorId,
        eservice
      );

      const currentVersion = z
        .preprocess((x) => Number(x), z.number())
        .safeParse(currentDescriptor.version);
      if (!currentVersion.success) {
        throw unexpectedVersionFormat(eservice.id, currentDescriptor.id);
      }

      if (latestDescriptorVersion.data <= currentVersion.data) {
        throw noNewerDescriptor(eservice.id, currentDescriptor.id);
      }

      const consumer = await retrieveTenant(
        agreementToBeUpgraded.data.consumerId,
        readModelService
      );

      const isSelfConsumer =
        eservice.producerId === agreementToBeUpgraded.data.consumerId;

      if (!isSelfConsumer) {
        validateCertifiedAttributes({
          descriptor: newDescriptor,
          consumer,
        });
      }

      const verifiedValid = verifiedAttributesSatisfied(
        agreementToBeUpgraded.data.producerId,
        newDescriptor.attributes,
        consumer.attributes
      );

      const declaredValid = declaredAttributesSatisfied(
        newDescriptor.attributes,
        consumer.attributes
      );

      const canBeUpgraded = isSelfConsumer || (verifiedValid && declaredValid);

      const [agreement, events] = await createUpgradeOrNewDraft({
        agreement: agreementToBeUpgraded,
        newDescriptor,
        eservice,
        consumer,
        readModelService,
        canBeUpgraded,
        copyFile: fileManager.copy,
        authData,
        activeDelegations,
        correlationId,
        logger,
      });

      const createdEvents = await repository.createEvents(events);

      return {
        data: agreement,
        metadata: {
          version: createdEvents.latestNewVersions.get(agreement.id) ?? 0,
        },
      };
    },
    async cloneAgreement(
      agreementId: AgreementId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Cloning agreement ${agreementId}`);

      const agreementToBeCloned = await retrieveAgreement(
        agreementId,
        readModelService
      );

      assertExpectedState(
        agreementId,
        agreementToBeCloned.data.state,
        agreementClonableStates
      );

      const activeConsumerDelegation =
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreementToBeCloned.data
        );
      assertRequesterCanActAsConsumer(
        agreementToBeCloned.data,
        authData,
        activeConsumerDelegation
      );

      const activeAgreement = await readModelService.getAllAgreements({
        consumerId: authData.organizationId,
        eserviceId: agreementToBeCloned.data.eserviceId,
        agreementStates: agreementCloningConflictingStates,
      });
      if (activeAgreement.length > 0) {
        throw agreementAlreadyExists(
          authData.organizationId,
          agreementToBeCloned.data.eserviceId
        );
      }

      const eservice = await retrieveEService(
        agreementToBeCloned.data.eserviceId,
        readModelService
      );

      const descriptor = retrieveDescriptor(
        agreementToBeCloned.data.descriptorId,
        eservice
      );

      validateCertifiedAttributes({
        descriptor,
        consumer: await retrieveTenant(
          agreementToBeCloned.data.consumerId,
          readModelService
        ),
      });

      const id = generateId<AgreementId>();
      const newAgreement: Agreement = {
        ...agreementToBeCloned.data,
        id,
        verifiedAttributes: [],
        certifiedAttributes: [],
        certifiedDiscreteAttributes: [],
        declaredAttributes: [],
        state: agreementState.draft,
        createdAt: new Date(),
        consumerDocuments: await createAndCopyDocumentsForClonedAgreement(
          id,
          agreementToBeCloned.data,
          fileManager.copy,
          logger
        ),
        stamps: {},
      };

      const createdEvent = await repository.createEvent(
        toCreateEventAgreementAdded(newAgreement, correlationId)
      );

      return {
        data: newAgreement,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async addConsumerDocument(
      agreementId: AgreementId,
      documentSeed: agreementApi.DocumentSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<AgreementDocument>> {
      logger.info(`Adding a consumer document to agreement ${agreementId}`);

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertCanWorkOnConsumerDocuments(agreement.data.state);

      const existentDocument = agreement.data.consumerDocuments.find(
        (d) => d.id === documentSeed.id
      );

      if (existentDocument) {
        throw agreementDocumentAlreadyExists(agreementId);
      }

      const activeConsumerDelegation =
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreement.data
        );
      assertRequesterCanActAsConsumer(
        agreement.data,
        authData,
        activeConsumerDelegation
      );

      await assertPersonalDataAllowed(
        [
          { fieldId: "prettyName", text: documentSeed.prettyName },
          { fieldId: "name", text: documentSeed.name },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const newDocument = apiAgreementDocumentToAgreementDocument(documentSeed);

      const updatedAgreement = {
        ...agreement.data,
        consumerDocuments: [...agreement.data.consumerDocuments, newDocument],
      };

      const createdEvent = await repository.createEvent(
        toCreateEventAgreementConsumerDocumentAdded(
          newDocument.id,
          updatedAgreement,
          agreement.metadata.version,
          correlationId
        )
      );

      return {
        data: newDocument,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async getAgreementConsumerDocuments(
      agreementId: AgreementId,
      { offset, limit }: agreementApi.GetAgreementConsumerDocumentsQueryParams,
      {
        authData,
        logger,
      }: WithLogger<AppContext<M2MAdminAuthData | M2MAuthData>>
    ): Promise<ListResult<AgreementDocument>> {
      logger.info(`Retrieving consumer documents for agreement ${agreementId}`);

      const agreement = await retrieveAgreement(agreementId, readModelService);

      await assertRequesterCanRetrieveAgreement(
        agreement.data,
        authData,
        readModelService
      );

      return readModelService.getAgreementConsumerDocuments(
        agreementId,
        offset,
        limit
      );
    },
    async getAgreementConsumerDocument(
      agreementId: AgreementId,
      documentId: AgreementDocumentId,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData | M2MAuthData>>
    ): Promise<AgreementDocument> {
      logger.info(
        `Retrieving consumer document ${documentId} from agreement ${agreementId}`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      await assertRequesterCanRetrieveAgreement(
        agreement.data,
        authData,
        readModelService
      );

      return retrieveAgreementDocument(agreement.data, documentId);
    },
    async suspendAgreement(
      {
        agreementId,
        delegationId,
      }: { agreementId: AgreementId; delegationId: DelegationId | undefined },
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Suspending agreement ${agreementId}${
          delegationId ? ` with delegation ${delegationId}` : ""
        }`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertExpectedState(
        agreementId,
        agreement.data.state,
        agreementSuspendableStates
      );

      const activeDelegations = await getActiveConsumerAndProducerDelegations(
        agreement.data,
        readModelService
      );

      const agreementOwnership = getOrganizationRole(
        agreement.data,
        delegationId,
        activeDelegations,
        authData
      );

      const [eservice, consumer] = await Promise.all([
        retrieveEService(agreement.data.eserviceId, readModelService),
        retrieveTenant(agreement.data.consumerId, readModelService),
      ]);

      const descriptor = retrieveDescriptor(
        agreement.data.descriptorId,
        eservice
      );

      const updatedAgreement: Agreement = createSuspensionUpdatedAgreement({
        agreement: agreement.data,
        authData,
        descriptor,
        consumer,
        activeDelegations,
        agreementOwnership,
      });

      const createdEvent = await repository.createEvent(
        createAgreementSuspendedEvent(
          correlationId,
          updatedAgreement,
          agreement,
          agreementOwnership
        )
      );

      return {
        data: updatedAgreement,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async getAgreementsEServices(
      filters: AgreementEServicesQueryFilters,
      limit: number,
      offset: number,
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ListResult<CompactEService>> {
      logger.info(
        `Retrieving EServices from agreements with filters: ${JSON.stringify(
          filters
        )}, offset ${offset}, limit ${limit}`
      );

      // Permissions are checked in the readModelService
      return await readModelService.getAgreementsEServices(
        authData.organizationId,
        filters,
        limit,
        offset
      );
    },
    async removeAgreementConsumerDocument(
      agreementId: AgreementId,
      documentId: AgreementDocumentId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Removing consumer document ${documentId} from agreement ${agreementId}`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertCanWorkOnConsumerDocuments(agreement.data.state);

      const activeConsumerDelegation =
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreement.data
        );

      assertRequesterCanActAsConsumer(
        agreement.data,
        authData,
        activeConsumerDelegation
      );

      const existentDocument = retrieveAgreementDocument(
        agreement.data,
        documentId
      );

      const updatedAgreement = {
        ...agreement.data,
        consumerDocuments: agreement.data.consumerDocuments.filter(
          (d) => d.id !== documentId
        ),
      };

      const removalEvent = toCreateEventAgreementConsumerDocumentRemoved(
        documentId,
        updatedAgreement,
        agreement.metadata.version,
        correlationId
      );

      const createdEvent = await repository.createEvent(removalEvent);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: [existentDocument.path],
        logger,
      });

      return {
        data: updatedAgreement,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async rejectAgreement(
      agreementId: AgreementId,
      rejectionReason: string,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Rejecting agreement ${agreementId}`);

      validateNoHyperlinksSafe(rejectionReason);

      const agreementToBeRejected = await retrieveAgreement(
        agreementId,
        readModelService
      );

      assertExpectedState(
        agreementId,
        agreementToBeRejected.data.state,
        agreementRejectableStates
      );

      const activeProducerDelegation =
        await readModelService.getActiveProducerDelegationByEserviceId(
          agreementToBeRejected.data.eserviceId
        );
      assertRequesterCanActAsProducer(
        agreementToBeRejected.data,
        authData,
        activeProducerDelegation
      );

      const eservice = await retrieveEService(
        agreementToBeRejected.data.eserviceId,
        readModelService
      );

      const descriptor = retrieveDescriptor(
        agreementToBeRejected.data.descriptorId,
        eservice
      );

      const consumer = await retrieveTenant(
        agreementToBeRejected.data.consumerId,
        readModelService
      );

      await assertPersonalDataAllowed(
        [{ fieldId: "reason", text: rejectionReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const rejectedAgreement: Agreement = {
        ...agreementToBeRejected.data,
        state: agreementState.rejected,
        certifiedAttributes: matchingCertifiedAttributes(descriptor, consumer),
        declaredAttributes: matchingDeclaredAttributes(descriptor, consumer),
        verifiedAttributes: matchingVerifiedAttributes(
          eservice,
          descriptor,
          consumer
        ),
        rejectionReason,
        suspendedByConsumer: undefined,
        suspendedByProducer: undefined,
        suspendedByPlatform: undefined,
        stamps: {
          ...agreementToBeRejected.data.stamps,
          rejection: createStamp(authData, {
            producerDelegation: activeProducerDelegation,
            consumerDelegation: undefined,
          }),
        },
      };

      const { newVersion } = await repository.createEvent(
        toCreateEventAgreementRejected(
          rejectedAgreement,
          agreementToBeRejected.metadata.version,
          correlationId
        )
      );
      return { data: rejectedAgreement, metadata: { version: newVersion } };
    },
    async approveAgreement(
      {
        agreementId,
        delegationId,
      }: {
        agreementId: AgreementId;
        delegationId: DelegationId | undefined;
      },
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Approving agreement ${agreementId}${
          delegationId ? ` with delegation ${delegationId}` : ""
        }`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertAgreementIsPending(agreement.data);

      assertActivableState(agreement.data);

      const activeDelegations = await getActiveConsumerAndProducerDelegations(
        agreement.data,
        readModelService
      );

      if (
        delegationId &&
        delegationId !== activeDelegations.producerDelegation?.id
      ) {
        throw tenantIsNotTheDelegate(authData.organizationId);
      }
      assertRequesterCanActAsProducer(
        agreement.data,
        authData,
        activeDelegations.producerDelegation
      );

      return performAgreementActivation(
        agreement,
        ownership.PRODUCER,
        authData,
        activeDelegations,
        correlationId,
        true
      );
    },
    async unsuspendAgreement(
      {
        agreementId,
        delegationId,
      }: {
        agreementId: AgreementId;
        delegationId?: DelegationId | undefined;
      },
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Unsuspending agreement ${agreementId}${
          delegationId ? ` with delegation ${delegationId}` : ""
        }`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);
      assertAgreementIsSuspended(agreement.data);

      assertActivableState(agreement.data);

      const activeDelegations = await getActiveConsumerAndProducerDelegations(
        agreement.data,
        readModelService
      );

      const agreementOwnership = getOrganizationRole(
        agreement.data,
        delegationId,
        activeDelegations,
        authData
      );

      return performAgreementActivation(
        agreement,
        agreementOwnership,
        authData,
        activeDelegations,
        correlationId,
        false
      );
    },
    async archiveAgreement(
      agreementId: AgreementId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Archiving agreement ${agreementId}`);

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertExpectedState(
        agreementId,
        agreement.data.state,
        agreementArchivableStates
      );

      const activeConsumerDelegation =
        await readModelService.getActiveConsumerDelegationByAgreement(
          agreement.data
        );
      assertRequesterCanActAsConsumer(
        agreement.data,
        authData,
        activeConsumerDelegation
      );

      const updatedAgreement: Agreement = {
        ...agreement.data,
        state: agreementState.archived,
        stamps: {
          ...agreement.data.stamps,
          archiving: createStamp(authData, {
            consumerDelegation: activeConsumerDelegation,
            producerDelegation: undefined,
          }),
        },
      };

      const { newVersion } = await repository.createEvent(
        toCreateEventAgreementArchivedByConsumer(
          updatedAgreement,
          agreement.metadata.version,
          correlationId
        )
      );

      return {
        data: updatedAgreement,
        metadata: {
          version: newVersion,
        },
      };
    },
    async internalArchiveAgreementAfterDelegationRevocation(
      agreementId: AgreementId,
      delegationId: DelegationId,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Archiving agreement ${agreementId} due to revocation of delegation ${delegationId}`
      );

      const agreement = await retrieveAgreement(agreementId, readModelService);

      assertExpectedState(
        agreementId,
        agreement.data.state,
        agreementArchivableStates
      );

      const updatedAgreement: Agreement = {
        ...agreement.data,
        state: agreementState.archived,
      };

      await repository.createEvent(
        toCreateEventAgreementArchivedByRevokedDelegation(
          updatedAgreement,
          delegationId,
          agreement.metadata.version,
          correlationId
        )
      );
    },
    async internalComputeAgreementsStateByAttribute(
      attributeId: AttributeId,
      consumer: CompactTenant,
      { logger, correlationId }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Recalculating agreements state for Attribute ${attributeId} - Consumer Tenant ${consumer.id}`
      );

      const events = await computeAgreementsStateByAttribute(
        attributeId,
        consumer,
        readModelService,
        correlationId,
        logger
      );

      for (const event of events) {
        await repository.createEvent(event);
      }
    },
    async verifyTenantCertifiedAttributes(
      {
        tenantId,
        descriptorId,
        eserviceId,
      }: {
        tenantId: TenantId;
        descriptorId: DescriptorId;
        eserviceId: EServiceId;
      },
      { logger, authData }: WithLogger<AppContext<UIAuthData>>
    ): Promise<agreementApi.HasCertifiedAttributes> {
      logger.info(
        `Veryfing tenant ${tenantId} has required certified attributes for descriptor ${descriptorId} of eservice ${eserviceId}`
      );

      assertRequesterCanActAsConsumer(
        { consumerId: tenantId, eserviceId },
        authData,
        await readModelService.getActiveConsumerDelegationByAgreement({
          consumerId: tenantId,
          eserviceId,
        })
      );

      const consumer = await retrieveTenant(tenantId, readModelService);
      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      return {
        hasCertifiedAttributes:
          eservice.producerId === consumer.id || // in case the consumer is also the producer, we don't need to check the attributes
          certifiedAttributesSatisfied(
            descriptor.attributes,
            consumer.attributes,
            {
              certifiedDiscreteEnabled: isFeatureFlagEnabled(
                config,
                "featureFlagAttributeCertifiedDiscrete"
              ),
            }
          ),
      };
    },
    async internalAddAgreementContract(
      agreementId: AgreementId,
      agreementDocument: AgreementDocument,
      { logger, correlationId }: WithLogger<AppContext<AuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(
        `Adding agreement contract to agreement ${agreementId} - document id ${agreementDocument.id}`
      );
      const { data: agreement, metadata } = await retrieveAgreement(
        agreementId,
        readModelService
      );

      const agreementWithDocument: Agreement = {
        ...agreement,
        contract: agreementDocument,
      };
      const event = await repository.createEvent(
        toCreateEventAgreementDocumentGenerated(
          { data: agreementWithDocument, metadata },
          correlationId
        )
      );
      return {
        data: agreement,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async internalAddAgreementSignedContract(
      agreementId: AgreementId,
      agreementContract: AgreementSignedContract,
      { logger, correlationId }: WithLogger<AppContext<AuthData>>
    ): Promise<WithMetadata<Agreement>> {
      logger.info(`Adding signed contract to agreement ${agreementId}`);
      const { data: agreement, metadata } = await retrieveAgreement(
        agreementId,
        readModelService
      );

      const agreementWithDocument: Agreement = {
        ...agreement,
        signedContract: agreementContract,
      };
      const event = await repository.createEvent(
        toCreateEventAgreementSignedContractGenerated(
          { data: agreementWithDocument, metadata },
          correlationId
        )
      );
      return {
        data: agreement,
        metadata: {
          version: event.newVersion,
        },
      };
    },
  };
}

export type AgreementService = ReturnType<typeof agreementServiceBuilder>;

export function getSuspensionFlags(
  agreementOwnership: Ownership,
  agreement: Agreement,
  authData: UIAuthData | M2MAdminAuthData,
  targetDestinationState: AgreementState,
  activeDelegations: ActiveDelegations
): {
  suspendedByConsumer: boolean | undefined;
  suspendedByProducer: boolean | undefined;
} {
  return match(agreementOwnership)
    .with(ownership.PRODUCER, () => ({
      suspendedByProducer: suspendedByProducerFlag(
        agreement,
        authData.organizationId,
        targetDestinationState,
        activeDelegations.producerDelegation?.delegateId
      ),
      suspendedByConsumer: agreement.suspendedByConsumer,
    }))
    .with(ownership.CONSUMER, () => ({
      suspendedByProducer: agreement.suspendedByProducer,
      suspendedByConsumer: suspendedByConsumerFlag(
        agreement,
        authData.organizationId,
        targetDestinationState,
        activeDelegations.consumerDelegation?.delegateId
      ),
    }))
    .with(ownership.SELF_CONSUMER, () => ({
      suspendedByConsumer: suspendedByConsumerFlag(
        agreement,
        authData.organizationId,
        targetDestinationState,
        activeDelegations.consumerDelegation?.delegateId
      ),
      suspendedByProducer: suspendedByProducerFlag(
        agreement,
        authData.organizationId,
        targetDestinationState,
        activeDelegations.producerDelegation?.delegateId
      ),
    }))
    .exhaustive();
}

export async function createAndCopyDocumentsForClonedAgreement(
  newAgreementId: AgreementId,
  clonedAgreement: Agreement,
  copyFile: FileManager["copy"],
  logger: Logger
): Promise<AgreementDocument[]> {
  const docs = await Promise.all(
    clonedAgreement.consumerDocuments.map(async (d) => {
      const newId: AgreementDocumentId = generateId();
      const documentDestinationPath = `${config.consumerDocumentsPath}/${newAgreementId}`;

      return {
        newId,
        newPath: await copyFile(
          config.s3Bucket,
          d.path,
          documentDestinationPath,
          newId,
          d.name,
          logger
        ),
      };
    })
  );

  return docs.map((d, i) => ({
    id: d.newId,
    name: clonedAgreement.consumerDocuments[i].name,
    prettyName: clonedAgreement.consumerDocuments[i].prettyName,
    contentType: clonedAgreement.consumerDocuments[i].contentType,
    path: d.newPath,
    createdAt: new Date(),
  }));
}

export function createAgreementArchivedByUpgradeEvent(
  agreement: WithMetadata<Agreement>,
  authData: UIAuthData | M2MAdminAuthData,
  activeDelegations: ActiveDelegations,
  correlationId: CorrelationId
): CreateEvent<AgreementEvent> {
  const updateSeed: UpdateAgreementSeed = {
    state: agreementState.archived,
    stamps: {
      ...agreement.data.stamps,
      archiving: createStamp(authData, activeDelegations),
    },
  };

  return toCreateEventAgreementArchivedByUpgrade(
    {
      ...agreement.data,
      ...updateSeed,
    },
    agreement.metadata.version,
    correlationId
  );
}

function maybeCreateSetToMissingCertifiedAttributesByPlatformEvent(
  agreement: WithMetadata<Agreement>,
  nextStateByAttributes: AgreementState,
  recalculatedSuspendedByPlatform: boolean,
  correlationId: CorrelationId
): CreateEvent<AgreementEvent> | undefined {
  if (
    nextStateByAttributes === agreementState.missingCertifiedAttributes &&
    recalculatedSuspendedByPlatform &&
    recalculatedSuspendedByPlatform !== agreement.data.suspendedByPlatform
  ) {
    /* In this case, it means that one of the certified attributes is not
      valid anymore. We put the agreement in the missingCertifiedAttributes state
      and fail the submission */
    const missingCertifiedAttributesByPlatformAgreement: Agreement = {
      ...agreement.data,
      state: agreementState.missingCertifiedAttributes,
      suspendedByPlatform: true,
    };

    return toCreateEventAgreementSetMissingCertifiedAttributesByPlatform(
      missingCertifiedAttributesByPlatformAgreement,
      agreement.metadata.version,
      correlationId
    );
  }
  return undefined;
}

async function getConsumerFromDelegationOrRequester(
  eserviceId: EServiceId,
  delegationId: DelegationId | undefined,
  authData: UIAuthData | M2MAdminAuthData,
  readModelService: ReadModelServiceSQL
): Promise<Tenant> {
  const delegations =
    await readModelService.getActiveConsumerDelegationsByEserviceId(eserviceId);
  if (delegationId) {
    // If a delegation has been passed, the consumer is the delegator

    const delegation = delegations.find((d) => d.id === delegationId);

    if (!delegation) {
      throw delegationNotFound(delegationId);
    }

    assertRequesterIsDelegateConsumer(
      { consumerId: delegation.delegatorId, eserviceId },
      authData,
      delegation
    );
    return retrieveTenant(delegation.delegatorId, readModelService);
  } else {
    const delegation = delegations.find(
      (d) => d.delegatorId === authData.organizationId
    );

    if (delegation) {
      // If a delegation exists, the delegator cannot create the agreement
      throw tenantIsNotTheDelegateConsumer(
        authData.organizationId,
        delegation.id
      );
    }

    return retrieveTenant(authData.organizationId, readModelService);
  }
}
