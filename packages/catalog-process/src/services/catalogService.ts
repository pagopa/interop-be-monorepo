/* eslint-disable max-params */
import { randomUUID } from "crypto";
import { catalogApi } from "pagopa-interop-api-clients";
import {
  AppContext,
  CreateEvent,
  DB,
  eventRepository,
  FileManager,
  InternalAuthData,
  Logger,
  M2MAuthData,
  riskAnalysisValidatedFormToNewRiskAnalysis,
  riskAnalysisValidatedFormToNewRiskAnalysisForm,
  UIAuthData,
  validateNoHyperlinksSafe,
  verifyAndCreateDocument,
  WithLogger,
  dateAtRomeZone,
  timeAtRomeZone,
  assertFeatureFlagEnabled,
  M2MAdminAuthData,
  interpolateTemplateApiSpec,
  authRole,
  isUiAuthData,
  retrieveOriginFromAuthData,
  isFeatureFlagEnabled,
  RiskAnalysisFormToValidate,
  MaintenanceAuthData,
  explicitPropertiesChecker,
  deleteFiles,
  PersonalDataPrevention,
  assertPersonalDataAllowed,
  riskAnalysisFreeTextFields,
} from "pagopa-interop-commons";
import {
  agreementApprovalPolicy,
  agreementState,
  AttributeId,
  buildEServiceInstanceName,
  catalogEventToBinaryData,
  Delegation,
  delegationKind,
  delegationState,
  Descriptor,
  DescriptorId,
  DescriptorRejectionReason,
  DescriptorState,
  descriptorState,
  Document,
  EService,
  EServiceAttribute,
  EserviceAttributes,
  EServiceCertifiedAttribute,
  getEServiceAttributeDiscreteConfig,
  EServiceDocumentId,
  EServiceEvent,
  EServiceId,
  eserviceMode,
  EServiceTemplate,
  EServiceTemplateId,
  EServiceTemplateVersionId,
  eserviceTemplateVersionState,
  generateId,
  ListResult,
  operationForbidden,
  parseEServiceInstanceLabel,
  RiskAnalysis,
  RiskAnalysisId,
  Tenant,
  TenantId,
  unsafeBrandId,
  tenantKind,
  WithMetadata,
  AttributeKind,
  attributeKind,
  archivingScope,
  ArchivingScope,
  AsyncExchangeProperties,
  Technology,
  GracePeriodDays,
} from "pagopa-interop-models";
import { match, P } from "ts-pattern";

import type { ReadModelServiceSQL } from "./readModelServiceTypes.js";

import { config } from "../config/config.js";
import {
  agreementStateToApiAgreementState,
  agreementApprovalPolicyToApiAgreementApprovalPolicy,
  apiAgreementApprovalPolicyToAgreementApprovalPolicy,
  apiEServiceModeToEServiceMode,
  apiTechnologyToTechnology,
  eServiceModeToApiEServiceMode,
  technologyToApiTechnology,
} from "../model/domain/apiConverter.js";
import {
  DEFAULT_DAILY_CALLS_PER_CONSUMER,
  DEFAULT_DAILY_CALLS_TOTAL,
} from "../model/domain/constants.js";
import {
  attributeNotFound,
  audienceCannotBeEmpty,
  descriptorAttributeGroupSupersetMissingInAttributesSeed,
  documentPrettyNameDuplicate,
  eServiceAlreadyUpgraded,
  eServiceDescriptorNotFound,
  eServiceDescriptorWithoutInterface,
  eServiceDocumentNotFound,
  eserviceInterfaceDataNotValid,
  eServiceNotAnInstance,
  eServiceNotFound,
  eServiceRiskAnalysisNotFound,
  eserviceTemplateInterfaceNotFound,
  eserviceTemplateInterfaceTechnologyMismatch,
  eServiceTemplateNotFound,
  eServiceTemplateWithoutPublishedVersion,
  inconsistentAttributesSeedGroupsCount,
  interfaceAlreadyExists,
  interfaceDocumentNotUpdatable,
  notValidDescriptorState,
  originNotCompliant,
  riskAnalysisDuplicated,
  descriptorTemplateVersionNotFound,
  tenantKindNotFound,
  tenantNotFound,
  unchangedAttributes,
  templateMissingRequiredRiskAnalysis,
  checksumDuplicate,
  attributeDuplicatedInGroup,
  eservicePersonalDataFlagCanOnlyBeSetOnce,
  missingPersonalDataFlag,
  asyncExchangeNotAllowedForReceiveMode,
  eServiceTemplateWithoutPersonalDataFlag,
  asyncExchangeCallbackInterfaceAlreadyExists,
  eServiceAsyncExchangeNotEnabled,
  templateVersionMissingAsyncExchangeProperties,
  certifiedAttributeGroupNotFoundInSeed,
  noDelegationForArchivingRequest,
  eserviceNotInDraftState,
} from "../model/domain/errors.js";
import {
  ApiGetEServicesFilters,
  ArchivingRow,
  CatalogQueryResult,
  DateNameSortBy,
  defaultDateNameSortBy,
  ProducerEServiceMonitoringArchivingAgreements,
  Consumer,
  ConsumerEServicesSortBy,
  defaultConsumerEServicesSortBy,
  defaultEServiceSortBy,
  ProducerDashboardEServices,
  ProducerEServiceMonitoringAgreements,
  ProducerDashboardConsumerResult,
} from "../model/domain/models.js";
import {
  toCreateEventClonedEServiceAdded,
  toCreateEventEServiceAdded,
  toCreateEventEServiceDeleted,
  toCreateEventEServiceDescriptionUpdated,
  toCreateEventEServiceDescriptionUpdatedByTemplateUpdate,
  toCreateEventEServiceDescriptorActivated,
  toCreateEventEServiceDescriptorAdded,
  toCreateEventEServiceDescriptorApprovedByDelegator,
  toCreateEventEServiceDescriptorAgreementApprovalPolicyUpdated,
  toCreateEventEServiceDescriptorArchived,
  toCreateEventEServiceDescriptorAttributeDailyCallsPerConsumerUpdated,
  toCreateEventEServiceDescriptorAttributesUpdated,
  toCreateEventEServiceDescriptorAttributesUpdatedByTemplateUpdate,
  toCreateEventEServiceDescriptorDocumentAddedByTemplateUpdate,
  toCreateEventEServiceDescriptorDocumentDeletedByTemplateUpdate,
  toCreateEventEServiceDescriptorDocumentUpdatedByTemplateUpdate,
  toCreateEventEServiceDescriptorPublished,
  toCreateEventEServiceDescriptorQuotasUpdated,
  toCreateEventEServiceDescriptorQuotasUpdatedByTemplateUpdate,
  toCreateEventEServiceDescriptorRejectedByDelegator,
  toCreateEventEServiceDescriptorSubmittedByDelegate,
  toCreateEventEServiceDescriptorSuspended,
  toCreateEventEServiceDocumentAdded,
  toCreateEventEServiceDocumentDeleted,
  toCreateEventEServiceDocumentUpdated,
  toCreateEventEServiceDraftDescriptorDeleted,
  toCreateEventEServiceDraftDescriptorUpdated,
  toCreateEventEServiceInterfaceAdded,
  toCreateEventEServiceInterfaceDeleted,
  toCreateEventEServiceIsClientAccessDelegableDisabled,
  toCreateEventEServiceIsClientAccessDelegableEnabled,
  toCreateEventEServiceIsConsumerDelegableDisabled,
  toCreateEventEServiceIsConsumerDelegableEnabled,
  toCreateEventEServiceNameUpdated,
  toCreateEventEServiceNameUpdatedByTemplateUpdate,
  toCreateEventEServiceRiskAnalysisAdded,
  toCreateEventMaintenanceEServiceRiskAnalysisSetTenantKind,
  toCreateEventEServiceRiskAnalysisDeleted,
  toCreateEventEServiceRiskAnalysisUpdated,
  toCreateEventEServiceUpdated,
  toCreateEventEServiceSignalhubFlagEnabled,
  toCreateEventEServiceSignalhubFlagDisabled,
  toCreateEventEServicePersonalDataFlagUpdatedAfterPublication,
  toCreateEventEServicePersonalDataFlagUpdatedByTemplateUpdate,
  toCreateEventEServiceAsyncExchangeCallbackInterfaceAdded,
  toCreateEventEServiceAsyncExchangeCallbackInterfaceDeleted,
  toCreateEventEServiceInstanceLabelUpdated,
  toCreateEventEServiceDescriptorArchivingScheduled,
  toCreateEventEServiceDescriptorArchivingCanceled,
  toCreateEventMaintenanceEServicePersonalDataFlagReset,
  toCreateEventEServiceArchivingScheduled,
  toCreateEventEServiceDescriptorArchivingCompleted,
  toCreateEventEServiceArchivingCanceled,
  toCreateEventEServiceArchivingCompleted,
  toCreateEventMaintenanceEServiceDescriptorUnarchived,
  toCreateEventEServiceArchivingRequestedByDelegate,
  toCreateEventEServiceDescriptorArchivingRequestedByDelegate,
  toCreateEventEServiceArchivingRequestApprovedByDelegator,
  toCreateEventEServiceArchivingRequestCanceledByRevokedDelegation,
  toCreateEventEServiceDescriptorArchivingRequestCanceledByRevokedDelegation,
  toCreateEventEServiceArchivingRequestRejectedByDelegator,
  toCreateEventEServiceDescriptorArchivingRequestRejectedByDelegator,
  toCreateEventEServiceDescriptorArchivingRequestApprovedByDelegator,
  toCreateEventEServiceArchivingRequestCanceledByDelegate,
  toCreateEventEServiceDescriptorArchivingRequestCanceledByDelegate,
  toCreateEventEServiceDescriptorRestoredToDraftByRevokedDelegation,
} from "../model/domain/toEvent.js";
import {
  appendArchivingRequest,
  getLatestActiveArchivingRequest,
  getLatestArchivingRequest,
  hasActiveArchivingRequest,
  removeActiveArchivingRequest,
  updateLatestActiveArchivingRequest,
} from "../utilities/archivingRequests.js";
import { calculateArchivableOn } from "../utilities/dateCalculator.js";
import {
  getLatestDescriptor,
  getPreviousDescriptorByStates,
  isLatestActiveDescriptorVersion,
  nextDescriptorVersion,
} from "../utilities/versionGenerator.js";
import {
  assertDocumentDeletableDescriptorState,
  assertEServiceNotTemplateInstance,
  assertHasNoDraftOrWaitingForApprovalDescriptor,
  assertInterfaceDeletableDescriptorState,
  assertIsDraftEservice,
  assertIsReceiveEservice,
  assertNoExistingProducerDelegationInActiveOrPendingState,
  assertNoExistingProducerDelegationForDescriptorArchiving,
  assertNoExistingProducerDelegationForEServiceArchiving,
  assertEServiceNameAvailableForProducer,
  assertRequesterIsDelegateProducerOrProducer,
  assertRequesterIsProducer,
  assertRiskAnalysisIsValidForPublication,
  assertTenantKindExists,
  descriptorStatesNotAllowingDocumentOperations,
  isActiveDescriptor,
  validateRiskAnalysisSchemaOrThrow,
  assertEServiceIsTemplateInstance,
  assertConsistentDailyCalls,
  assertIsDraftDescriptor,
  assertDescriptorUpdatableAfterPublish,
  assertEServiceUpdatableAfterPublish,
  hasRoleToAccessInactiveDescriptors,
  assertEServiceNameNotConflictingWithTemplate,
  assertUpdatedNameDiffersFromCurrent,
  assertUpdatedDescriptionDiffersFromCurrent,
  descriptorStatesNotAllowingInterfaceOperations,
  assertValidDelegationFlags,
  assertAsyncExchangeBulkAllowedForDescriptor,
  assertAsyncExchangeReadyForPublication,
  assertDailyCallsForCertifiedAttributesOnly,
  assertDiscreteConfigForCertifiedAttributesOnly,
  assertCertifiedDiscreteConfigUnchanged,
  assertAttributeDailyCallsConsistentWithTotal,
  assertEserviceIsNotInArchivingOrArchivedState,
  assertDescriptorArchivable,
  assertDescriptorInRequiredStates,
  assertDescriptorCancelArchivable,
  assertDescriptorArchivingIsNotEserviceScoped,
  assertEServiceArchivable,
  assertDescriptorIsNotAlreadyArchived,
  assertTemplateInstanceAttributeStructureUnchanged,
  assertIsNotDraftEservice,
  assertEServiceIsInArchiving,
  assertEServiceIsNotAlreadyArchived,
  assertEServiceGracePeriodIsNotLowerThanDescriptors,
  assertRequesterIsDelegateForArchiving,
  assertDelegatedEserviceHasNoActiveArchivingRequests,
  assertDelegatedEserviceHasAtLeastOneArchivingRequests,
  assertDelegatedEserviceHasActiveArchivingRequests,
  assertDelegatedDescriptorHasAtLeastOneArchivingRequests,
  assertDelegatedDescriptorHasActiveArchivingRequests,
  assertDelegatedArchivingRequestDelegationIsStillValid,
  isDraftEservice,
} from "./validators.js";

const retrieveEService = async (
  eserviceId: EServiceId,
  readModelService: ReadModelServiceSQL
): Promise<WithMetadata<EService>> => {
  const eservice = await readModelService.getEServiceById(eserviceId);
  if (eservice === undefined) {
    throw eServiceNotFound(eserviceId);
  }
  return eservice;
};

const retrieveDescriptorFromEService = (
  descriptorId: DescriptorId,
  eservice: EService
): Descriptor => {
  const descriptor = eservice.descriptors.find(
    (d: Descriptor) => d.id === descriptorId
  );

  if (descriptor === undefined) {
    throw eServiceDescriptorNotFound(eservice.id, descriptorId);
  }

  return descriptor;
};
const retrieveDescriptor = (
  descriptorId: DescriptorId,
  eservice: WithMetadata<EService>
): Descriptor => retrieveDescriptorFromEService(descriptorId, eservice.data);

const retrieveDocument = (
  eserviceId: EServiceId,
  descriptor: Descriptor,
  documentId: EServiceDocumentId
): Document => {
  const document = [
    ...descriptor.docs,
    descriptor.interface,
    descriptor.asyncExchangeCallbackInterface,
  ].find((doc) => doc != null && doc.id === documentId);
  if (document === undefined) {
    throw eServiceDocumentNotFound(eserviceId, descriptor.id, documentId);
  }
  return document;
};

const retrieveTenant = async (
  tenantId: TenantId,
  readModelService: Pick<ReadModelServiceSQL, "getTenantById">
): Promise<Tenant> => {
  const tenant = await readModelService.getTenantById(tenantId);
  if (tenant === undefined) {
    throw tenantNotFound(tenantId);
  }
  return tenant;
};

const retrieveRiskAnalysis = (
  riskAnalysisId: RiskAnalysisId,
  eservice: WithMetadata<EService>
): RiskAnalysis => {
  const riskAnalysis = eservice.data.riskAnalysis.find(
    (ra: RiskAnalysis) => ra.id === riskAnalysisId
  );

  if (riskAnalysis === undefined) {
    throw eServiceRiskAnalysisNotFound(eservice.data.id, riskAnalysisId);
  }

  return riskAnalysis;
};

const assertRequesterCanPublish = (
  producerDelegation: Delegation | undefined,
  eservice: EService,
  authData: UIAuthData | M2MAdminAuthData
): void => {
  if (producerDelegation) {
    if (
      producerDelegation.kind !== delegationKind.delegatedProducer ||
      authData.organizationId !== producerDelegation.delegateId
    ) {
      throw operationForbidden;
    }
  } else {
    assertRequesterIsProducer(eservice.producerId, authData);
  }
};

const retrieveActiveProducerDelegation = async (
  eservice: EService,
  readModelService: ReadModelServiceSQL
): Promise<Delegation | undefined> =>
  await readModelService.getLatestDelegation({
    eserviceId: eservice.id,
    kind: delegationKind.delegatedProducer,
    states: [delegationState.active],
  });

const retrieveEServiceTemplate = async (
  eserviceTemplateId: EServiceTemplateId,
  readModelService: ReadModelServiceSQL
): Promise<EServiceTemplate> => {
  const eserviceTemplate =
    await readModelService.getEServiceTemplateById(eserviceTemplateId);
  if (eserviceTemplate === undefined) {
    throw eServiceTemplateNotFound(eserviceTemplateId);
  }
  return eserviceTemplate;
};

const getTemplateDataFromEservice = (
  eservice: EService,
  descriptor: Descriptor
): {
  eserviceTemplateId: EServiceTemplateId;
  eserviceTemplateVersionId: EServiceTemplateVersionId;
} => {
  const eserviceTemplateId = eservice.templateId;
  const eserviceTemplateVersionId = descriptor.templateVersionRef?.id;

  if (!eserviceTemplateId || !eserviceTemplateVersionId) {
    throw eServiceNotAnInstance(eservice.id);
  }

  return {
    eserviceTemplateId: unsafeBrandId(eserviceTemplateId),
    eserviceTemplateVersionId: unsafeBrandId(eserviceTemplateVersionId),
  };
};

const updateDescriptorState = (
  descriptor: Descriptor,
  newState: DescriptorState
): Descriptor => {
  const descriptorStateChange = [descriptor.state, newState];

  return match(descriptorStateChange)
    .with(
      [descriptorState.draft, descriptorState.published],
      [descriptorState.waitingForApproval, descriptorState.published],
      () => ({
        ...descriptor,
        state: newState,
        publishedAt: new Date(),
      })
    )
    .with(
      [descriptorState.published, descriptorState.suspended],
      [descriptorState.deprecated, descriptorState.suspended],
      [descriptorState.archiving, descriptorState.archivingSuspended],
      () => ({
        ...descriptor,
        state: newState,
        suspendedAt: new Date(),
      })
    )
    .with([descriptorState.suspended, descriptorState.deprecated], () => ({
      ...descriptor,
      state: newState,
      suspendedAt: undefined,
      deprecatedAt: new Date(),
    }))
    .with(
      [descriptorState.suspended, descriptorState.published],
      [descriptorState.archivingSuspended, descriptorState.archiving],
      () => ({
        ...descriptor,
        state: newState,
        suspendedAt: undefined,
      })
    )
    .with([descriptorState.suspended, descriptorState.archived], () => ({
      ...descriptor,
      state: newState,
      suspendedAt: undefined,
      archivedAt: new Date(),
    }))
    .with(
      [descriptorState.published, descriptorState.archived],
      [descriptorState.deprecated, descriptorState.archived],
      [descriptorState.archiving, descriptorState.archived],
      [descriptorState.archivingSuspended, descriptorState.archived],
      () => ({
        ...descriptor,
        state: newState,
        archivedAt: new Date(),
      })
    )
    .with([descriptorState.published, descriptorState.deprecated], () => ({
      ...descriptor,
      state: newState,
      deprecatedAt: new Date(),
    }))
    .with(
      [descriptorState.archived, descriptorState.published],
      [descriptorState.archived, descriptorState.deprecated],
      [descriptorState.archived, descriptorState.suspended],
      () => ({
        ...descriptor,
        state: newState,
        archivedAt: undefined,
      })
    )
    .otherwise(() => ({
      ...descriptor,
      state: newState,
    }));
};

const deprecateDescriptor = (
  eserviceId: EServiceId,
  descriptor: Descriptor,
  logger: Logger
): Descriptor => {
  logger.info(
    `Deprecating Descriptor ${descriptor.id} of EService ${eserviceId}`
  );

  return updateDescriptorState(descriptor, descriptorState.deprecated);
};

const archiveDescriptorLogic = (
  streamId: string,
  descriptor: Descriptor,
  logger: Logger
): Descriptor => {
  logger.info(`Archiving Descriptor ${descriptor.id} of EService ${streamId}`);

  return updateDescriptorState(descriptor, descriptorState.archived);
};

const replaceDescriptor = (
  eservice: EService,
  newDescriptor: Descriptor
): EService => {
  const updatedDescriptors = eservice.descriptors.map((d: Descriptor) =>
    d.id === newDescriptor.id ? newDescriptor : d
  );

  return {
    ...eservice,
    descriptors: updatedDescriptors,
  };
};

const replaceRiskAnalysis = (
  eservice: EService,
  newRiskAnalysis: RiskAnalysis
): EService => {
  const updatedRiskAnalysis = eservice.riskAnalysis.map((ra: RiskAnalysis) =>
    ra.id === newRiskAnalysis.id ? newRiskAnalysis : ra
  );

  return {
    ...eservice,
    riskAnalysis: updatedRiskAnalysis,
  };
};

async function parseAndCheckAttributesOfKind(
  attributesSeedForKind: catalogApi.AttributeSeed[][],
  kind: AttributeKind,
  readModelService: ReadModelServiceSQL
): Promise<EServiceAttribute[][]> {
  const parsedAttributesSeed = attributesSeedForKind.map((group) => {
    const groupAttributesIdsFound: Set<AttributeId> = new Set();
    return group.map((att) => {
      const id = unsafeBrandId<AttributeId>(att.id);
      if (groupAttributesIdsFound.has(id)) {
        throw attributeDuplicatedInGroup(id);
      }

      groupAttributesIdsFound.add(id);
      return {
        ...att,
        id,
      };
    });
  });

  const attributesSeedIds: AttributeId[] = parsedAttributesSeed
    .flat()
    .map(({ id }) => id);

  const attributes =
    kind === attributeKind.certified
      ? [
          ...(await readModelService.getAttributesByIds(
            attributesSeedIds,
            attributeKind.certified
          )),
          ...(await readModelService.getAttributesByIds(
            attributesSeedIds,
            attributeKind.certifiedDiscrete
          )),
        ]
      : await readModelService.getAttributesByIds(attributesSeedIds, kind);

  const attributesIds = attributes.map((attr) => attr.id);
  attributesSeedIds.forEach((attributeId) => {
    if (!attributesIds.includes(attributeId)) {
      throw attributeNotFound(attributeId);
    }
  });

  if (kind === attributeKind.certified) {
    const hasCertifiedDiscreteConfig = parsedAttributesSeed
      .flat()
      .some((seedAttribute) => seedAttribute.discreteConfig !== undefined);
    const hasCertifiedDiscreteAttribute = attributes.some(
      (attribute) => attribute.kind === attributeKind.certifiedDiscrete
    );

    if (hasCertifiedDiscreteConfig || hasCertifiedDiscreteAttribute) {
      assertFeatureFlagEnabled(config, "featureFlagAttributeCertifiedDiscrete");
    }

    const attributesById = new Map(
      attributes.map((attribute) => [attribute.id, attribute])
    );

    parsedAttributesSeed.flat().forEach((seedAttribute) => {
      const attribute = attributesById.get(seedAttribute.id);

      if (
        (attribute?.kind === attributeKind.certifiedDiscrete &&
          seedAttribute.discreteConfig === undefined) ||
        (attribute?.kind === attributeKind.certified &&
          seedAttribute.discreteConfig !== undefined)
      ) {
        throw attributeNotFound(seedAttribute.id);
      }
    });
  }

  return parsedAttributesSeed;
}

export async function parseAndCheckAttributes(
  attributesSeed: catalogApi.AttributesSeed,
  readModelService: ReadModelServiceSQL
): Promise<EserviceAttributes> {
  const [certifiedAttributes, declaredAttributes, verifiedAttributes] =
    await Promise.all([
      parseAndCheckAttributesOfKind(
        attributesSeed.certified,
        attributeKind.certified,
        readModelService
      ),
      parseAndCheckAttributesOfKind(
        attributesSeed.declared,
        attributeKind.declared,
        readModelService
      ),
      parseAndCheckAttributesOfKind(
        attributesSeed.verified,
        attributeKind.verified,
        readModelService
      ),
    ]);

  return {
    certified: certifiedAttributes,
    declared: declaredAttributes,
    verified: verifiedAttributes,
  };
}

async function innerCreateEService(
  {
    seed,
    template,
    instanceLabel,
  }: {
    seed: catalogApi.EServiceSeed;
    template:
      | {
          id: EServiceTemplateId;
          versionId: EServiceTemplateVersionId;
          attributes: EserviceAttributes;
          riskAnalysis: RiskAnalysis[] | undefined;
          asyncExchangeProperties?: AsyncExchangeProperties;
        }
      | undefined;
    instanceLabel?: string | undefined;
  },
  readModelService: ReadModelServiceSQL,
  {
    authData,
    correlationId,
  }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
): Promise<{
  eService: EService;
  events: Array<CreateEvent<EServiceEvent>>;
}> {
  validateNoHyperlinksSafe(seed.name);
  validateNoHyperlinksSafe(seed.description);

  const origin = await retrieveOriginFromAuthData(
    authData,
    readModelService,
    retrieveTenant
  );

  if (!config.producerAllowedOrigins.includes(origin)) {
    throw originNotCompliant(origin);
  }

  const eserviceId = generateId<EServiceId>();
  assertValidDelegationFlags(
    seed.isConsumerDelegable,
    seed.isClientAccessDelegable
  );

  const creationDate = new Date();
  const newEService: EService = {
    id: eserviceId,
    producerId: authData.organizationId,
    name: seed.name,
    description: seed.description,
    technology: apiTechnologyToTechnology(seed.technology),
    mode: apiEServiceModeToEServiceMode(seed.mode),
    descriptors: [],
    createdAt: creationDate,
    riskAnalysis: template?.riskAnalysis ?? [],
    isSignalHubEnabled: seed.isSignalHubEnabled,
    isConsumerDelegable: seed.isConsumerDelegable,
    isClientAccessDelegable: match(seed.isConsumerDelegable)
      .with(P.nullish, () => undefined)
      .with(false, () => false)
      .with(true, () => seed.isClientAccessDelegable)
      .exhaustive(),
    templateId: template?.id,
    personalData: seed.personalData,
    instanceLabel: instanceLabel,
    ...(isFeatureFlagEnabled(config, "featureFlagAsyncExchange")
      ? { asyncExchange: seed.asyncExchange }
      : {}),
  };

  if (
    isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
    newEService.asyncExchange === true &&
    newEService.mode === eserviceMode.receive
  ) {
    throw asyncExchangeNotAllowedForReceiveMode(eserviceId);
  }

  const eserviceCreationEvent = toCreateEventEServiceAdded(
    newEService,
    correlationId
  );

  assertConsistentDailyCalls(seed.descriptor);

  const templateVersionId = template?.versionId;

  const draftDescriptor: Descriptor = {
    id: generateId(),
    description: seed.descriptor.description,
    version: "1",
    interface: undefined,
    docs: [],
    state: descriptorState.draft,
    voucherLifespan: seed.descriptor.voucherLifespan,
    audience: seed.descriptor.audience,
    dailyCallsPerConsumer: seed.descriptor.dailyCallsPerConsumer,
    dailyCallsTotal: seed.descriptor.dailyCallsTotal,
    agreementApprovalPolicy:
      apiAgreementApprovalPolicyToAgreementApprovalPolicy(
        seed.descriptor.agreementApprovalPolicy
      ),
    serverUrls: [],
    serverUrlsDescriptions: [],
    publishedAt: undefined,
    suspendedAt: undefined,
    deprecatedAt: undefined,
    archivedAt: undefined,
    createdAt: creationDate,
    attributes: template?.attributes ?? {
      certified: [],
      declared: [],
      verified: [],
    },
    rejectionReasons: undefined,
    templateVersionRef: templateVersionId
      ? { id: templateVersionId }
      : undefined,
    asyncExchangeProperties: template?.asyncExchangeProperties,
  };

  const eserviceWithDescriptor: EService = {
    ...newEService,
    descriptors: [draftDescriptor],
  };

  const descriptorCreationEvent = toCreateEventEServiceDescriptorAdded(
    eserviceWithDescriptor,
    0,
    draftDescriptor.id,
    correlationId
  );

  return {
    eService: eserviceWithDescriptor,
    events: [eserviceCreationEvent, descriptorCreationEvent],
  };
}

// eslint-disable-next-line sonarjs/cognitive-complexity
async function innerAddDocumentToEserviceEvent(
  eService: WithMetadata<EService>,
  descriptorId: DescriptorId,
  documentSeed: catalogApi.CreateEServiceDescriptorDocumentSeed,
  ctx: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
): Promise<{
  eService: EService;
  descriptor: Descriptor;
  createdDocument: Document;
  event: CreateEvent<EServiceEvent>;
}> {
  const descriptor = retrieveDescriptor(descriptorId, eService);

  const isInterface = documentSeed.kind === "INTERFACE";
  const isDocument = documentSeed.kind === "DOCUMENT";
  const isAsyncExchangeCallbackInterface =
    documentSeed.kind === "ASYNC_EXCHANGE_CALLBACK_INTERFACE";

  if (
    isInterface &&
    descriptorStatesNotAllowingInterfaceOperations(descriptor)
  ) {
    throw notValidDescriptorState(descriptor.id, descriptor.state);
  }

  if (isInterface && descriptor.interface !== undefined) {
    throw interfaceAlreadyExists(descriptor.id);
  }

  if (isDocument && descriptorStatesNotAllowingDocumentOperations(descriptor)) {
    throw notValidDescriptorState(descriptor.id, descriptor.state);
  }

  if (
    isDocument &&
    descriptor.docs.some(
      (d) =>
        d.prettyName.toLowerCase() === documentSeed.prettyName.toLowerCase()
    )
  ) {
    throw documentPrettyNameDuplicate(descriptor.id);
  }

  if (
    isDocument &&
    descriptor.docs.some((d) => d.checksum === documentSeed.checksum)
  ) {
    throw checksumDuplicate(eService.data.id, descriptor.id);
  }

  if (isAsyncExchangeCallbackInterface) {
    assertFeatureFlagEnabled(config, "featureFlagAsyncExchange");

    if (descriptorStatesNotAllowingInterfaceOperations(descriptor)) {
      throw notValidDescriptorState(descriptor.id, descriptor.state);
    }

    if (eService.data.asyncExchange !== true) {
      throw eServiceAsyncExchangeNotEnabled(eService.data.id);
    }

    if (descriptor.asyncExchangeCallbackInterface !== undefined) {
      throw asyncExchangeCallbackInterfaceAlreadyExists(descriptor.id);
    }
  }

  const createdDocument: Document = {
    id: unsafeBrandId(documentSeed.documentId),
    name: documentSeed.fileName,
    contentType: documentSeed.contentType,
    prettyName: documentSeed.prettyName,
    path: documentSeed.filePath,
    checksum: documentSeed.checksum,
    uploadDate: new Date(),
  };

  const updatedDescriptor: Descriptor = {
    ...descriptor,
    interface: isInterface ? createdDocument : descriptor.interface,
    docs: isDocument ? [...descriptor.docs, createdDocument] : descriptor.docs,
    serverUrls: isInterface ? documentSeed.serverUrls : descriptor.serverUrls,
    serverUrlsDescriptions: isInterface
      ? (documentSeed.serverUrlsDescriptions ?? [])
      : descriptor.serverUrlsDescriptions,
    templateVersionRef: evaluateTemplateVersionRef(descriptor, documentSeed),
    asyncExchangeCallbackInterface: isAsyncExchangeCallbackInterface
      ? createdDocument
      : descriptor.asyncExchangeCallbackInterface,
  };

  const updatedEService: EService = replaceDescriptor(
    eService.data,
    updatedDescriptor
  );

  const eventPayload = {
    descriptorId,
    documentId: unsafeBrandId<EServiceDocumentId>(documentSeed.documentId),
    eservice: updatedEService,
  };

  const event = isInterface
    ? toCreateEventEServiceInterfaceAdded(
        eService.data.id,
        eService.metadata.version,
        eventPayload,
        ctx.correlationId
      )
    : isAsyncExchangeCallbackInterface
      ? toCreateEventEServiceAsyncExchangeCallbackInterfaceAdded(
          eService.data.id,
          eService.metadata.version,
          eventPayload,
          ctx.correlationId
        )
      : toCreateEventEServiceDocumentAdded(
          eService.metadata.version,
          eventPayload,
          ctx.correlationId
        );

  return {
    eService: updatedEService,
    descriptor: updatedDescriptor,
    createdDocument,
    event,
  };
}

function createNextDescriptor(
  eservice: EService,
  seed: Pick<
    Descriptor,
    | "description"
    | "voucherLifespan"
    | "audience"
    | "dailyCallsPerConsumer"
    | "dailyCallsTotal"
    | "agreementApprovalPolicy"
    | "attributes"
    | "docs"
    | "asyncExchangeProperties"
  > & {
    templateVersionId: EServiceTemplateVersionId | undefined;
  }
): Descriptor {
  return {
    id: generateId<DescriptorId>(),
    description: seed.description,
    version: nextDescriptorVersion(eservice),
    interface: undefined,
    docs: seed.docs,
    state: descriptorState.draft,
    voucherLifespan: seed.voucherLifespan,
    audience: seed.audience,
    dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
    dailyCallsTotal: seed.dailyCallsTotal,
    agreementApprovalPolicy: seed.agreementApprovalPolicy,
    serverUrls: [],
    serverUrlsDescriptions: [],
    publishedAt: undefined,
    suspendedAt: undefined,
    deprecatedAt: undefined,
    archivedAt: undefined,
    createdAt: new Date(),
    attributes: seed.attributes,
    rejectionReasons: undefined,
    templateVersionRef: seed.templateVersionId
      ? { id: seed.templateVersionId }
      : undefined,
    asyncExchangeProperties: seed.asyncExchangeProperties,
  };
}

async function cloneDocumentWithNewId(
  document: Document,
  fileManager: FileManager,
  logger: Logger
): Promise<Document> {
  const clonedDocumentId = generateId<EServiceDocumentId>();
  const clonedDocumentPath = await fileManager.copy(
    config.s3Bucket,
    document.path,
    config.eserviceDocumentsPath,
    clonedDocumentId,
    document.name,
    logger
  );

  return {
    ...document,
    id: clonedDocumentId,
    path: clonedDocumentPath,
    uploadDate: new Date(),
  };
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function catalogServiceBuilder(
  dbInstance: DB,
  readModelService: ReadModelServiceSQL,
  fileManager: FileManager,
  personalDataPrevention: PersonalDataPrevention
) {
  const repository = eventRepository(dbInstance, catalogEventToBinaryData);
  return {
    async getProducerDashboardEServices({
      authData,
      logger,
    }: WithLogger<
      AppContext<UIAuthData>
    >): Promise<ProducerDashboardEServices> {
      logger.info(`Getting producer dashboard for ${authData.organizationId}`);

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      return readModelService.getProducerDashboardEServices(
        authData.organizationId
      );
    },

    async getEServiceById(
      eserviceId: EServiceId,
      {
        authData,
        logger,
      }: WithLogger<
        AppContext<
          UIAuthData | M2MAuthData | M2MAdminAuthData | InternalAuthData
        >
      >
    ): Promise<WithMetadata<EService>> {
      logger.info(`Retrieving EService ${eserviceId}`);
      const eservice = await retrieveEService(eserviceId, readModelService);

      const data = await applyVisibilityToEService(
        eservice.data,
        authData,
        readModelService
      );
      return {
        data,
        metadata: {
          version: eservice.metadata.version,
        },
      };
    },

    async getEServices(
      filters: ApiGetEServicesFilters,
      offset: number,
      limit: number,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<ListResult<EService>> {
      logger.info(
        `Getting EServices with name = ${filters.name}, ids = ${filters.eservicesIds}, producers = ${filters.producersIds}, consumers = ${filters.consumersIds}, states = ${filters.states}, agreementStates = ${filters.agreementStates}, technology = ${filters.technology}, mode = ${filters.mode}, isSignalHubEnabled = ${filters.isSignalHubEnabled}, isConsumerDelegable = ${filters.isConsumerDelegable}, isClientAccessDelegable = ${filters.isClientAccessDelegable}, personalData = ${filters.personalData} limit = ${limit}, offset = ${offset}`
      );
      const eservicesList = await readModelService.getEServices(
        authData,
        filters,
        offset,
        limit
      );

      const eservicesToReturn = await Promise.all(
        eservicesList.results.map((eservice) =>
          applyVisibilityToEService(eservice, authData, readModelService)
        )
      );

      return {
        results: eservicesToReturn,
        totalCount: eservicesList.totalCount,
      };
    },

    async getProducerDashboardArchiving(
      { offset, limit }: { offset: number; limit: number },
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ListResult<ArchivingRow>> {
      logger.info(
        `Retrieving producer dashboard archiving for ${authData.organizationId}, offset ${offset}, limit ${limit}`
      );

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      return await readModelService.getArchivingRows(
        authData.organizationId,
        { collapseEServiceScope: true },
        { offset, limit }
      );
    },

    async queryEServices(
      filters: catalogApi.EServicesFilterPayload,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<ListResult<CatalogQueryResult>> {
      const sortBy = filters.sortBy ?? defaultEServiceSortBy;
      const trimmedKeyword = filters.keyword?.trim();
      const keyword = trimmedKeyword === "" ? undefined : trimmedKeyword;
      const producersIds = (filters.producersIds ?? []).map<TenantId>(
        unsafeBrandId
      );
      const availableForRequester = filters.availableForRequester;
      const producerCategories = filters.producerCategories ?? [];
      logger.info(
        `Querying EServices, limit = ${filters.limit}, offset = ${filters.offset}, sortBy = ${sortBy}, keyword = ${keyword}, producersIds = ${producersIds}, onlyActiveEservices = ${filters.onlyActiveEservices}, subscribedByRequester = ${filters.subscribedByRequester}, onlyTemplateInstances = ${filters.onlyTemplateInstances}, templateId = ${filters.templateId}, hasLinkedPurposeTemplates = ${filters.hasLinkedPurposeTemplates}, producerCategories = ${producerCategories}, availableForRequester = ${availableForRequester}, isConsumerDelegable = ${filters.isConsumerDelegable}, groupByTemplate = ${filters.groupByTemplate}`
      );
      const certifiedDiscreteEnabled = isFeatureFlagEnabled(
        config,
        "featureFlagAttributeCertifiedDiscrete"
      );

      const queryResults = await readModelService.queryEServices(
        authData,
        {
          offset: filters.offset,
          limit: filters.limit,
          sortBy,
          keyword,
          producersIds,
          onlyActiveEservices: filters.onlyActiveEservices,
          subscribedByRequester: filters.subscribedByRequester,
          onlyTemplateInstances: filters.onlyTemplateInstances,
          templateId: filters.templateId
            ? unsafeBrandId<EServiceTemplateId>(filters.templateId)
            : undefined,
          hasLinkedPurposeTemplates: filters.hasLinkedPurposeTemplates,
          producerCategories,
          availableForRequester,
          mode: filters.mode
            ? apiEServiceModeToEServiceMode(filters.mode)
            : undefined,
          onlySignalHubEnabled: filters.onlySignalHubEnabled,
          asyncExchange: filters.asyncExchange,
          isConsumerDelegable: filters.isConsumerDelegable,
          groupByTemplate: filters.groupByTemplate,
        },
        certifiedDiscreteEnabled
      );

      const results = await Promise.all(
        queryResults.results.map(
          async (result): Promise<CatalogQueryResult> =>
            match(result)
              .with({ resultType: "eservice" }, async (eservice) => ({
                ...(await applyVisibilityToEService(
                  eservice,
                  authData,
                  readModelService
                )),
                resultType: "eservice" as const,
              }))
              .with({ resultType: "template" }, (eserviceTemplate) => ({
                id: eserviceTemplate.id,
                name: eserviceTemplate.name,
                description: eserviceTemplate.description,
                numInstances: eserviceTemplate.numInstances,
                resultType: "template" as const,
              }))
              .exhaustive()
        )
      );

      return {
        results,
        totalCount: queryResults.totalCount,
      };
    },

    async getProducerDashboardConsumer(
      consumerId: TenantId,
      {
        q,
        sortBy,
        offset,
        limit,
      }: {
        q?: string | undefined;
        sortBy?: ConsumerEServicesSortBy | undefined;
        offset: number;
        limit: number;
      },
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ProducerDashboardConsumerResult> {
      logger.info(
        `Retrieving producer dashboard consumer ${consumerId} for ${authData.organizationId}, q ${q}, sortBy ${sortBy}, offset ${offset}, limit ${limit}`
      );

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      return readModelService.getProducerDashboardConsumer(
        authData.organizationId,
        consumerId,
        { q: q || undefined, sortBy: sortBy ?? defaultConsumerEServicesSortBy },
        { offset, limit }
      );
    },

    async getProducerEServiceMonitoringArchivingAgreements(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        offset,
        limit,
        q,
        sortBy = defaultDateNameSortBy,
      }: {
        offset: number;
        limit: number;
        q?: string;
        sortBy?: DateNameSortBy;
      },
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ProducerEServiceMonitoringArchivingAgreements> {
      logger.info(
        `Retrieving archiving agreements for e-service ${eserviceId}, descriptor ${descriptorId}, q ${q}, sortBy ${sortBy}, offset ${offset}, limit ${limit}`
      );

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      const now = new Date();
      const isBeingArchived = (d: Descriptor): boolean =>
        (d.state === descriptorState.archiving ||
          d.state === descriptorState.archivingSuspended) &&
        d.archivingSchedule !== undefined &&
        d.archivingSchedule.archivableOn > now;

      const archivingSchedule = isBeingArchived(descriptor)
        ? descriptor.archivingSchedule
        : undefined;
      if (!archivingSchedule) {
        throw notValidDescriptorState(descriptor.id, descriptor.state);
      }

      const { results, totalCount } =
        await readModelService.getDescriptorArchivingAgreements(
          descriptorId,
          { q, sortBy },
          { offset, limit }
        );

      return {
        eservice: { id: eservice.data.id, name: eservice.data.name },
        version: descriptor.version,
        otherVersions: eservice.data.descriptors
          .filter((d) => d.id !== descriptor.id && isBeingArchived(d))
          .sort((a, b) => Number(a.version) - Number(b.version))
          .map((d) => ({ descriptorId: d.id, version: d.version })),
        archivableOn: archivingSchedule.archivableOn.toJSON(),
        results: results.map((r) => ({
          agreement: {
            id: r.agreementId,
            state: agreementStateToApiAgreementState(r.agreementState),
          },
          consumer: {
            id: r.consumerId,
            name: r.consumerName,
            kind: r.consumerKind,
          },
          submittedAt: r.submittedAt.toJSON(),
        })),
        pagination: { offset, limit, totalCount },
      };
    },

    async getEServiceConsumers(
      eserviceId: EServiceId,
      offset: number,
      limit: number,
      { logger }: WithLogger<AppContext>
    ): Promise<ListResult<Consumer>> {
      logger.info(`Retrieving consumers for EService ${eserviceId}`);
      return await readModelService.getEServiceConsumers(
        eserviceId,
        offset,
        limit
      );
    },

    async getProducerEServiceMonitoringAgreements(
      eserviceId: EServiceId,
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ProducerEServiceMonitoringAgreements> {
      logger.info(
        `Retrieving agreements monitoring for e-service ${eserviceId}`
      );

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const {
        versions,
        consumersByKind,
        medianUpgradeDays,
        pendingAgreements,
      } =
        await readModelService.getProducerEServiceMonitoringAgreements(
          eserviceId
        );

      const hasOlderVersions = versions.length > 3;
      return {
        consumersByVersion: {
          total: consumersByKind.total,
          versions: hasOlderVersions ? versions.slice(0, 2) : versions,
          olderVersionsConsumersCount: hasOlderVersions
            ? versions.slice(2).reduce((acc, v) => acc + v.consumersCount, 0)
            : undefined,
          medianUpgradeDays,
        },
        consumersByKind,
        pendingAgreements,
      };
    },

    async getProducerEServiceMonitoringArchiving(
      eserviceId: EServiceId,
      { offset, limit }: { offset: number; limit: number },
      { authData, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<ListResult<ArchivingRow>> {
      logger.info(
        `Retrieving archiving monitoring for e-service ${eserviceId}, offset ${offset}, limit ${limit}`
      );

      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      return await readModelService.getArchivingRows(
        authData.organizationId,
        { eserviceId, collapseEServiceScope: false },
        { offset, limit }
      );
    },

    async getDocumentById(
      {
        eserviceId,
        descriptorId,
        documentId,
      }: {
        eserviceId: EServiceId;
        descriptorId: DescriptorId;
        documentId: EServiceDocumentId;
      },
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAuthData | M2MAdminAuthData>>
    ): Promise<Document> {
      logger.info(
        `Retrieving EService document ${documentId} for EService ${eserviceId} and descriptor ${descriptorId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);
      const document = retrieveDocument(eserviceId, descriptor, documentId);
      const checkedEService = await applyVisibilityToEService(
        eservice.data,
        authData,
        readModelService
      );
      if (!checkedEService.descriptors.find((d) => d.id === descriptorId)) {
        throw eServiceDocumentNotFound(eserviceId, descriptorId, documentId);
      }
      return document;
    },

    async getDocuments(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { offset, limit }: catalogApi.GetEServiceDocumentsQueryParams,
      {
        authData,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData | M2MAuthData>>
    ): Promise<ListResult<Document>> {
      logger.info(
        `Retrieving EService documents for EService ${eserviceId} and descriptor ${descriptorId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const checkedEService = await applyVisibilityToEService(
        eservice.data,
        authData,
        readModelService
      );

      retrieveDescriptorFromEService(descriptorId, checkedEService);
      // ^ to check that descriptor exists

      return readModelService.getEServiceDescriptorDocuments(
        eserviceId,
        descriptorId,
        offset,
        limit
      );
    },

    async createEService(
      seed: catalogApi.EServiceSeed,
      ctx: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      ctx.logger.info(`Creating EService`);

      await assertEServiceNameAvailableForProducer(
        seed.name,
        ctx.authData.organizationId,
        readModelService
      );
      await assertEServiceNameNotConflictingWithTemplate(
        seed.name,
        readModelService
      );

      const { eService, events } = await innerCreateEService(
        { seed, template: undefined },
        readModelService,
        ctx
      );

      await assertPersonalDataAllowed(
        [
          { fieldId: "name", text: seed.name },
          { fieldId: "description", text: seed.description },
          {
            fieldId: "descriptor.description",
            text: seed.descriptor.description,
          },
        ],
        { personalDataPrevention, config },
        ctx
      );

      const createdEvents = await repository.createEvents(events);

      return {
        data: eService,
        metadata: {
          version: createdEvents.latestNewVersions.get(eService.id) ?? 0,
        },
      };
    },

    async updateEService(
      eserviceId: EServiceId,
      eserviceSeed: catalogApi.UpdateEServiceSeed,
      ctx: WithLogger<AppContext<UIAuthData>>
    ): Promise<WithMetadata<EService>> {
      ctx.logger.info(`Updating EService ${eserviceId}`);
      return updateDraftEService(
        eserviceId,
        { type: "put", seed: eserviceSeed },
        personalDataPrevention,
        readModelService,
        fileManager,
        repository,
        ctx
      );
    },

    async patchUpdateEService(
      eserviceId: EServiceId,
      eserviceSeed: catalogApi.PatchUpdateEServiceSeed,
      ctx: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      ctx.logger.info(`Partially updating EService ${eserviceId}`);

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        ctx.authData,
        readModelService
      );
      assertEServiceNotTemplateInstance(eserviceId, eservice.data.templateId);

      const { name, description, ...operationalSeed } = eserviceSeed;
      const seedIncludesOperationalFields = Object.values(operationalSeed).some(
        (value) => value !== undefined
      );

      const isDraft = isDraftEservice(eservice.data);

      /**
       * Ensure that operational fields (mode, technology, ...)
       * can only be updated if the EService is in draft state.
       */
      if (seedIncludesOperationalFields && !isDraft) {
        throw eserviceNotInDraftState(eservice.data.id);
      }

      await validateNewEserviceDescriptionAndName(
        eservice.data,
        { name, description },
        readModelService
      );

      const updatedDraftEservice = isDraft
        ? prepareDraftEServiceUpdate(eservice.data, {
            type: "patch",
            seed: eserviceSeed,
          })
        : undefined;

      await assertPersonalDataAllowed(
        [
          { fieldId: "name", text: name },
          { fieldId: "description", text: description },
        ],
        { personalDataPrevention, config },
        ctx
      );

      if (updatedDraftEservice !== undefined) {
        const updatedEservice = updatedDraftEservice;

        const interfacePathsToDelete =
          getEServiceInterfacePathsOnTechnologyChange(
            eservice.data,
            updatedEservice
          );
        const updateEvent = toCreateEventEServiceUpdated(
          eserviceId,
          eservice.metadata.version,
          updatedEservice,
          ctx.correlationId
        );

        const event = await repository.createEvent(updateEvent);
        await deleteFiles({
          fileManager,
          bucket: config.s3Bucket,
          paths: interfacePathsToDelete,
          logger: ctx.logger,
        });

        return {
          data: updatedEservice,
          metadata: { version: event.newVersion },
        };
      }

      const descriptionUpdatedEservice: EService = {
        ...eservice.data,
        description: description ?? eservice.data.description,
      };
      const updatedEservice: EService = {
        ...descriptionUpdatedEservice,
        name: name ?? eservice.data.name,
      };

      const events = [
        ...(description !== undefined
          ? [
              toCreateEventEServiceDescriptionUpdated(
                eservice.metadata.version,
                descriptionUpdatedEservice,
                ctx.correlationId
              ),
            ]
          : []),
        ...(name !== undefined
          ? [
              toCreateEventEServiceNameUpdated(
                eservice.metadata.version,
                updatedEservice,
                eservice.data.name,
                ctx.correlationId
              ),
            ]
          : []),
      ].map((event, index) => ({
        ...event,
        version: eservice.metadata.version + index,
      }));

      const createdEvents = await repository.createEvents(events);

      return {
        data: updatedEservice,
        metadata: {
          version: createdEvents.latestNewVersions.get(eservice.data.id) ?? 0,
        },
      };
    },

    async updateEServiceTemplateInstance(
      eserviceId: EServiceId,
      eserviceSeed: catalogApi.UpdateEServiceTemplateInstanceSeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      logger.info(`Updating EService ${eserviceId} template instance`);

      validateNoHyperlinksSafe(eserviceSeed.instanceLabel);

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceIsTemplateInstance(eservice.data);
      assertIsDraftEservice(eservice.data);

      const template = await retrieveEServiceTemplate(
        eservice.data.templateId,
        readModelService
      );

      const parsedInstanceLabel = parseEServiceInstanceLabel(
        eserviceSeed.instanceLabel
      );
      const updatedInstanceName = buildEServiceInstanceName({
        templateName: template.name,
        instanceLabel: parsedInstanceLabel,
      });

      if (updatedInstanceName !== eservice.data.name) {
        await assertEServiceNameAvailableForProducer(
          updatedInstanceName,
          eservice.data.producerId,
          readModelService
        );
      }

      assertValidDelegationFlags(
        eserviceSeed.isConsumerDelegable,
        eserviceSeed.isClientAccessDelegable
      );

      const updatedEService: EService = {
        ...eservice.data,
        name: updatedInstanceName,
        instanceLabel: parsedInstanceLabel,
        isSignalHubEnabled: eserviceSeed.isSignalHubEnabled,
        isConsumerDelegable: eserviceSeed.isConsumerDelegable,
        isClientAccessDelegable: match(eserviceSeed.isConsumerDelegable)
          .with(P.nullish, () => undefined)
          .with(false, () => false)
          .with(true, () => eserviceSeed.isClientAccessDelegable)
          .exhaustive(),
      };

      // The label is sent again when only the delegation or Signal Hub
      // settings change: only a changed label is checked.
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "instanceLabel",
            text:
              parsedInstanceLabel !== eservice.data.instanceLabel
                ? parsedInstanceLabel
                : undefined,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = toCreateEventEServiceUpdated(
        eserviceId,
        eservice.metadata.version,
        updatedEService,
        correlationId
      );
      await repository.createEvent(event);

      return updatedEService;
    },

    async deleteEService(
      eserviceId: EServiceId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<void> {
      logger.info(`Deleting EService ${eserviceId}`);

      const eservice = await retrieveEService(eserviceId, readModelService);
      assertRequesterIsProducer(eservice.data.producerId, authData);
      assertIsDraftEservice(eservice.data);

      await assertNoExistingProducerDelegationInActiveOrPendingState(
        eserviceId,
        readModelService
      );

      if (eservice.data.descriptors.length === 0) {
        const eserviceDeletionEvent = toCreateEventEServiceDeleted(
          eservice.metadata.version,
          eservice.data,
          correlationId
        );
        await repository.createEvent(eserviceDeletionEvent);
      } else {
        const eserviceWithoutDescriptors = removeDescriptor(
          eservice.data,
          eservice.data.descriptors[0]
        );
        const descriptorDeletionEvent =
          toCreateEventEServiceDraftDescriptorDeleted(
            eservice.metadata.version,
            eserviceWithoutDescriptors,
            eservice.data.descriptors[0].id,
            correlationId
          );
        const eserviceDeletionEvent = toCreateEventEServiceDeleted(
          eservice.metadata.version + 1,
          eserviceWithoutDescriptors,
          correlationId
        );
        const documentPathsToDelete = getDescriptorDocumentPaths(
          eservice.data.descriptors[0]
        );
        const deletionEvents = [descriptorDeletionEvent, eserviceDeletionEvent];

        await repository.createEvents(deletionEvents);
        await deleteFiles({
          fileManager,
          bucket: config.s3Bucket,
          paths: documentPathsToDelete,
          logger,
        });
      }
    },

    async scheduleEServiceArchiving(
      eserviceId: EServiceId,
      body: catalogApi.EServiceArchivingSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Archiving EService ${eserviceId}`);

      validateNoHyperlinksSafe(body.archivingReason);

      const eservice = await retrieveEService(eserviceId, readModelService);
      const requestDate = new Date();

      assertRequesterIsProducer(eservice.data.producerId, authData);

      await assertNoExistingProducerDelegationForEServiceArchiving(
        eserviceId,
        readModelService
      );

      assertEServiceArchivable(eservice.data);

      assertEServiceGracePeriodIsNotLowerThanDescriptors(
        requestDate,
        eservice.data,
        body.gracePeriodDays
      );

      const { eservice: updatedEService, documentPathsToDelete } =
        await processEserviceArchiving(requestDate, eservice.data, body);

      await assertPersonalDataAllowed(
        [{ fieldId: "archivingReason", text: body.archivingReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = toCreateEventEServiceArchivingScheduled(
        eservice.metadata.version,
        updatedEService,
        correlationId
      );
      const createdEvent = await repository.createEvent(event);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: documentPathsToDelete,
        logger,
      });

      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async approveDelegatedEServiceArchiving(
      eserviceId: EServiceId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);
      assertDelegatedEserviceHasAtLeastOneArchivingRequests(eservice.data);
      assertDelegatedEserviceHasActiveArchivingRequests(eservice.data);
      assertEServiceArchivable(eservice.data);

      const latestActiveRequest = getLatestActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest,
        eserviceId
      );
      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );
      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        latestActiveRequest,
        eserviceId
      );
      assertEServiceGracePeriodIsNotLowerThanDescriptors(
        latestActiveRequest.requestedAt,
        eservice.data,
        latestActiveRequest.gracePeriodDays
      );

      const now = new Date();

      const updatedRequests = updateLatestActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest ?? [],
        {
          acceptedAt: now,
        },
        eserviceId
      );

      const updatedEService: EService = {
        ...eservice.data,
        delegatedArchivingRequest: updatedRequests,
      };

      const lastRequest = getLatestArchivingRequest(
        updatedRequests,
        eserviceId
      );

      const { eservice: archivableEservice, documentPathsToDelete } =
        await processEserviceArchiving(now, updatedEService, {
          gracePeriodDays: lastRequest.gracePeriodDays,
          archivingReason: lastRequest.archivingReason,
        });

      const approvalEvent =
        toCreateEventEServiceArchivingRequestApprovedByDelegator(
          eservice.metadata.version,
          archivableEservice,
          correlationId
        );

      const event = await repository.createEvent(approvalEvent);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: documentPathsToDelete,
        logger,
      });
      return {
        data: archivableEservice,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async rejectDelegatedEServiceArchiving(
      eserviceId: EServiceId,
      body: catalogApi.RejectDelegatedEServiceArchivingSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Rejecting delegated archiving request for EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);
      assertDelegatedEserviceHasAtLeastOneArchivingRequests(eservice.data);

      assertDelegatedEserviceHasActiveArchivingRequests(eservice.data);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      const latestActiveRequest = getLatestActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest,
        eserviceId
      );

      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        latestActiveRequest,
        eserviceId
      );

      const updatedRequests = updateLatestActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest ?? [],
        {
          rejectedAt: new Date(),
          rejectionReason: body.rejectionReason,
        },
        eserviceId
      );

      const updatedEService: EService = {
        ...eservice.data,
        delegatedArchivingRequest: updatedRequests,
      };

      await assertPersonalDataAllowed(
        [{ fieldId: "rejectionReason", text: body.rejectionReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceArchivingRequestRejectedByDelegator(
          eservice.metadata.version,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async uploadDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      document: catalogApi.CreateEServiceDescriptorDocumentSeed,
      ctx: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<Document>> {
      ctx.logger.info(
        `Creating EService Document ${document.documentId} of kind ${document.kind} for EService ${eserviceId} and Descriptor ${descriptorId}`
      );

      validateNoHyperlinksSafe(document.fileName);
      validateNoHyperlinksSafe(document.prettyName);

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        ctx.authData,
        readModelService
      );

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      const { createdDocument, event } = await innerAddDocumentToEserviceEvent(
        eservice,
        descriptorId,
        document,
        ctx
      );

      await assertPersonalDataAllowed(
        [
          { fieldId: "prettyName", text: document.prettyName },
          { fieldId: "fileName", text: document.fileName },
        ],
        { personalDataPrevention, config },
        ctx
      );

      const createdEvent = await repository.createEvent(event);

      return {
        data: createdDocument,
        metadata: {
          version: createdEvent.newVersion,
        },
      };
    },

    async deleteDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Deleting Document ${documentId} of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      const document = retrieveDocument(eserviceId, descriptor, documentId);
      const isInterface = document.id === descriptor?.interface?.id;
      const isAsyncExchangeCallbackInterface =
        document.id === descriptor?.asyncExchangeCallbackInterface?.id;

      if (isInterface || isAsyncExchangeCallbackInterface) {
        assertInterfaceDeletableDescriptorState(descriptor);
      } else {
        assertEServiceNotTemplateInstance(
          eservice.data.id,
          eservice.data.templateId
        );
        assertDocumentDeletableDescriptorState(descriptor);
      }

      const newEservice: EService = {
        ...eservice.data,
        descriptors: eservice.data.descriptors.map((d: Descriptor) =>
          d.id === descriptorId
            ? {
                ...d,
                interface:
                  d.interface?.id === documentId ? undefined : d.interface,
                serverUrls: isInterface ? [] : d.serverUrls,
                serverUrlsDescriptions: isInterface
                  ? []
                  : d.serverUrlsDescriptions,
                docs: d.docs.filter((doc) => doc.id !== documentId),
                asyncExchangeCallbackInterface:
                  d.asyncExchangeCallbackInterface?.id === documentId
                    ? undefined
                    : d.asyncExchangeCallbackInterface,
              }
            : d
        ),
      };

      const eventPayload = {
        descriptorId,
        documentId,
        eservice: newEservice,
      };

      const event = isInterface
        ? toCreateEventEServiceInterfaceDeleted(
            eserviceId,
            eservice.metadata.version,
            eventPayload,
            correlationId
          )
        : isAsyncExchangeCallbackInterface
          ? toCreateEventEServiceAsyncExchangeCallbackInterfaceDeleted(
              eserviceId,
              eservice.metadata.version,
              eventPayload,
              correlationId
            )
          : toCreateEventEServiceDocumentDeleted(
              eserviceId,
              eservice.metadata.version,
              eventPayload,
              correlationId
            );

      const createdEvent = await repository.createEvent(event);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: [document.path],
        logger,
      });

      return {
        data: newEservice,
        metadata: {
          version: createdEvent.newVersion,
        },
      };
    },

    // eslint-disable-next-line max-params
    async updateDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      apiEServiceDescriptorDocumentUpdateSeed: catalogApi.UpdateEServiceDescriptorDocumentSeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<Document> {
      logger.info(
        `Updating Document ${documentId} of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      validateNoHyperlinksSafe(
        apiEServiceDescriptorDocumentUpdateSeed.prettyName
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptorStatesNotAllowingDocumentOperations(descriptor)) {
        throw notValidDescriptorState(descriptor.id, descriptor.state);
      }

      const document = retrieveDocument(eserviceId, descriptor, documentId);

      // The interface and the async exchange callback interface cannot be
      // updated: only regular documents are updatable through this operation.
      if (
        document.id === descriptor.interface?.id ||
        document.id === descriptor.asyncExchangeCallbackInterface?.id
      ) {
        throw interfaceDocumentNotUpdatable(descriptor.id, documentId);
      }

      if (
        descriptor.docs.some(
          (d) =>
            d.id !== documentId &&
            d.prettyName.toLowerCase() ===
              apiEServiceDescriptorDocumentUpdateSeed.prettyName.toLowerCase()
        )
      ) {
        throw documentPrettyNameDuplicate(descriptor.id);
      }

      // Only a changed name is checked, so a name saved before the check does
      // not block a rename that keeps it.
      const prettyNameChanged =
        apiEServiceDescriptorDocumentUpdateSeed.prettyName !==
        document.prettyName;
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "prettyName",
            text: prettyNameChanged
              ? apiEServiceDescriptorDocumentUpdateSeed.prettyName
              : undefined,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const updatedDocument = {
        ...document,
        prettyName: apiEServiceDescriptorDocumentUpdateSeed.prettyName,
      };

      const newEservice: EService = {
        ...eservice.data,
        descriptors: eservice.data.descriptors.map((d: Descriptor) =>
          d.id === descriptorId
            ? {
                ...d,
                docs: d.docs.map((doc) =>
                  doc.id === documentId ? updatedDocument : doc
                ),
              }
            : d
        ),
      };

      const eventPayload = {
        descriptorId,
        documentId,
        eservice: newEservice,
      };

      const event = toCreateEventEServiceDocumentUpdated(
        eserviceId,
        eservice.metadata.version,
        eventPayload,
        correlationId
      );

      await repository.createEvent(event);
      return updatedDocument;
    },

    async createDescriptor(
      eserviceId: EServiceId,
      eserviceDescriptorSeed: catalogApi.EServiceDescriptorSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<
      WithMetadata<{
        eservice: EService;
        createdDescriptorId: DescriptorId;
      }>
    > {
      logger.info(`Creating Descriptor for EService ${eserviceId}`);

      validateNoHyperlinksSafe(eserviceDescriptorSeed.description);
      eserviceDescriptorSeed.docs.forEach((doc) => {
        validateNoHyperlinksSafe(doc.fileName);
        validateNoHyperlinksSafe(doc.prettyName);
      });

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEserviceIsNotInArchivingOrArchivedState(eservice.data);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );
      assertHasNoDraftOrWaitingForApprovalDescriptor(eservice.data);

      const parsedAttributes = await parseAndCheckAttributes(
        eserviceDescriptorSeed.attributes,
        readModelService
      );

      assertDailyCallsForCertifiedAttributesOnly(parsedAttributes);
      assertDiscreteConfigForCertifiedAttributesOnly(parsedAttributes);
      assertConsistentDailyCalls(eserviceDescriptorSeed);
      assertAttributeDailyCallsConsistentWithTotal(
        parsedAttributes,
        eserviceDescriptorSeed.dailyCallsTotal
      );

      const eserviceVersion = eservice.metadata.version;

      const asyncExchangeEnabled =
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true;

      const newDescriptor: Descriptor = createNextDescriptor(eservice.data, {
        description: eserviceDescriptorSeed.description,
        voucherLifespan: eserviceDescriptorSeed.voucherLifespan,
        audience: eserviceDescriptorSeed.audience,
        dailyCallsPerConsumer: eserviceDescriptorSeed.dailyCallsPerConsumer,
        dailyCallsTotal: eserviceDescriptorSeed.dailyCallsTotal,
        agreementApprovalPolicy:
          apiAgreementApprovalPolicyToAgreementApprovalPolicy(
            eserviceDescriptorSeed.agreementApprovalPolicy
          ),
        attributes: parsedAttributes,
        docs: [],
        templateVersionId: undefined,
        asyncExchangeProperties:
          asyncExchangeEnabled && eserviceDescriptorSeed.asyncExchangeProperties
            ? {
                responseTime:
                  eserviceDescriptorSeed.asyncExchangeProperties.responseTime,
                resourceAvailableTime:
                  eserviceDescriptorSeed.asyncExchangeProperties
                    .resourceAvailableTime,
                confirmation:
                  eserviceDescriptorSeed.asyncExchangeProperties.confirmation,
                bulk: eserviceDescriptorSeed.asyncExchangeProperties.bulk,
                maxResultSet:
                  eserviceDescriptorSeed.asyncExchangeProperties.maxResultSet,
              }
            : undefined,
      });

      assertAsyncExchangeBulkAllowedForDescriptor(
        eservice.data.technology,
        newDescriptor.asyncExchangeProperties,
        eservice.data.id,
        newDescriptor.id
      );

      const updatedEService: EService = {
        ...eservice.data,
        descriptors: [...eservice.data.descriptors, newDescriptor],
      };

      const descriptorCreationEvent = toCreateEventEServiceDescriptorAdded(
        updatedEService,
        eserviceVersion,
        newDescriptor.id,
        correlationId
      );

      const { events, updatedEServiceWithDocs } =
        eserviceDescriptorSeed.docs.reduce(
          (acc, document, index) => {
            const newDocument: Document = {
              id: unsafeBrandId(document.documentId),
              name: document.fileName,
              contentType: document.contentType,
              prettyName: document.prettyName,
              path: document.filePath,
              checksum: document.checksum,
              uploadDate: new Date(),
            };

            const currentDescriptor =
              // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
              acc.updatedEServiceWithDocs.descriptors.find(
                (d) => d.id === newDescriptor.id
              )!;

            const updatedEServiceWithDocs = replaceDescriptor(
              acc.updatedEServiceWithDocs,
              {
                ...currentDescriptor,
                docs: [...currentDescriptor.docs, newDocument],
              }
            );
            const version = eserviceVersion + index + 1;
            const documentEvent = toCreateEventEServiceDocumentAdded(
              version,
              {
                descriptorId: newDescriptor.id,
                documentId: unsafeBrandId(document.documentId),
                eservice: updatedEServiceWithDocs,
              },
              correlationId
            );
            return {
              events: [...acc.events, documentEvent],
              updatedEServiceWithDocs,
            };
          },
          {
            events: [descriptorCreationEvent],
            updatedEServiceWithDocs: updatedEService,
          }
        );

      // The BFF creates a new version by copying the description of the
      // latest one: that copy is not checked again, so data saved before the
      // check does not block the creation of a new version. A description sent
      // by an M2M client is always checked.
      const isCopiedLatestDescription =
        isUiAuthData(authData) &&
        eservice.data.descriptors.length > 0 &&
        getLatestDescriptor(eservice.data).description ===
          eserviceDescriptorSeed.description;
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "description",
            text: isCopiedLatestDescription
              ? undefined
              : eserviceDescriptorSeed.description,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const createdEvents = await repository.createEvents(events);

      return {
        data: {
          eservice: updatedEServiceWithDocs,
          createdDescriptorId: newDescriptor.id,
        },
        metadata: {
          version:
            createdEvents.latestNewVersions.get(updatedEServiceWithDocs.id) ??
            0,
        },
      };
    },

    async deleteDraftDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService> | undefined> {
      logger.info(
        `Deleting draft Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state !== descriptorState.draft) {
        throw notValidDescriptorState(descriptorId, descriptor.state);
      }

      const eserviceAfterDescriptorDeletion = removeDescriptor(
        eservice.data,
        descriptor
      );

      const descriptorDeletionEvent =
        toCreateEventEServiceDraftDescriptorDeleted(
          eservice.metadata.version,
          eserviceAfterDescriptorDeletion,
          descriptorId,
          correlationId
        );
      const documentPathsToDelete = getDescriptorDocumentPaths(descriptor);

      if (eserviceAfterDescriptorDeletion.descriptors.length === 0) {
        const eserviceDeletionEvent = toCreateEventEServiceDeleted(
          eservice.metadata.version + 1,
          eserviceAfterDescriptorDeletion,
          correlationId
        );
        const deletionEvents = [descriptorDeletionEvent, eserviceDeletionEvent];

        await repository.createEvents(deletionEvents);
        await deleteFiles({
          fileManager,
          bucket: config.s3Bucket,
          paths: documentPathsToDelete,
          logger,
        });

        return undefined;
      } else {
        const event = await repository.createEvent(descriptorDeletionEvent);
        await deleteFiles({
          fileManager,
          bucket: config.s3Bucket,
          paths: documentPathsToDelete,
          logger,
        });

        return {
          data: eserviceAfterDescriptorDeletion,
          metadata: { version: event.newVersion },
        };
      }
    },

    async updateDraftDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorSeed,
      ctx: WithLogger<AppContext<UIAuthData>>
    ): Promise<WithMetadata<EService>> {
      ctx.logger.info(
        `Updating draft Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      return updateDraftDescriptor(
        eserviceId,
        descriptorId,
        seed,
        personalDataPrevention,
        readModelService,
        repository,
        ctx
      );
    },

    async patchUpdateDraftDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.PatchUpdateEServiceDescriptorSeed,
      ctx: WithLogger<AppContext<M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      ctx.logger.info(
        `Partially updating draft Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      return updateDraftDescriptor(
        eserviceId,
        descriptorId,
        seed,
        personalDataPrevention,
        readModelService,
        repository,
        ctx
      );
    },

    async updateDraftDescriptorTemplateInstance(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorTemplateInstanceSeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      logger.info(
        `Updating draft Descriptor ${descriptorId} for EService ${eserviceId} template instance`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceIsTemplateInstance(eservice.data);

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state !== descriptorState.draft) {
        throw notValidDescriptorState(descriptorId, descriptor.state);
      }

      assertConsistentDailyCalls(seed);

      const parsedSeedAttributes = seed.attributes
        ? await parseAndCheckAttributes(seed.attributes, readModelService)
        : undefined;

      const asyncExchangeEnabled =
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true;

      if (parsedSeedAttributes) {
        assertDiscreteConfigForCertifiedAttributesOnly(parsedSeedAttributes);
        assertTemplateInstanceAttributeStructureUnchanged(
          eserviceId,
          eservice.data.templateId,
          descriptor.attributes,
          parsedSeedAttributes
        );
      }

      const updatedAttributes = parsedSeedAttributes ?? descriptor.attributes;
      assertDailyCallsForCertifiedAttributesOnly(updatedAttributes);
      assertAttributeDailyCallsConsistentWithTotal(
        updatedAttributes,
        seed.dailyCallsTotal
      );

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        audience: seed.audience,
        dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
        state: descriptorState.draft,
        dailyCallsTotal: seed.dailyCallsTotal,
        attributes: updatedAttributes,
        agreementApprovalPolicy:
          apiAgreementApprovalPolicyToAgreementApprovalPolicy(
            seed.agreementApprovalPolicy
          ),
        asyncExchangeProperties:
          asyncExchangeEnabled && descriptor.asyncExchangeProperties
            ? {
                ...descriptor.asyncExchangeProperties,
                responseTime:
                  seed.asyncExchangeProperties?.responseTime ??
                  descriptor.asyncExchangeProperties.responseTime,
                resourceAvailableTime:
                  seed.asyncExchangeProperties?.resourceAvailableTime ??
                  descriptor.asyncExchangeProperties.resourceAvailableTime,
                maxResultSet:
                  seed.asyncExchangeProperties?.maxResultSet ??
                  descriptor.asyncExchangeProperties.maxResultSet,
              }
            : descriptor.asyncExchangeProperties,
      };

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = toCreateEventEServiceDraftDescriptorUpdated(
        eserviceId,
        eservice.metadata.version,
        descriptorId,
        updatedEService,
        correlationId
      );
      await repository.createEvent(event);

      return updatedEService;
    },

    async publishDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Publishing Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      assertRequesterCanPublish(producerDelegation, eservice.data, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      if (descriptor.state !== descriptorState.draft) {
        throw notValidDescriptorState(descriptor.id, descriptor.state);
      }

      if (descriptor.interface === undefined) {
        throw eServiceDescriptorWithoutInterface(descriptor.id);
      }

      if (eservice.data.mode === eserviceMode.receive) {
        const tenant = await retrieveTenant(
          eservice.data.producerId,
          readModelService
        );
        assertTenantKindExists(tenant);
        assertRiskAnalysisIsValidForPublication(eservice.data, tenant.kind);
      }

      if (descriptor.audience.length === 0) {
        throw audienceCannotBeEmpty(descriptor.id);
      }

      if (eservice.data.personalData === undefined) {
        throw missingPersonalDataFlag(eserviceId, descriptorId);
      }

      if (
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true
      ) {
        assertAsyncExchangeReadyForPublication(
          descriptor,
          eserviceId,
          descriptorId
        );
      }

      if (producerDelegation) {
        const eserviceWithWaitingForApprovalDescriptor = replaceDescriptor(
          eservice.data,
          updateDescriptorState(descriptor, descriptorState.waitingForApproval)
        );
        const event = await repository.createEvent(
          toCreateEventEServiceDescriptorSubmittedByDelegate(
            eservice.metadata.version,
            descriptor.id,
            eserviceWithWaitingForApprovalDescriptor,
            correlationId
          )
        );
        return {
          data: eserviceWithWaitingForApprovalDescriptor,
          metadata: {
            version: event.newVersion,
          },
        };
      } else {
        const updatedEService = await processDescriptorPublication(
          eservice.data,
          descriptor,
          readModelService,
          logger
        );

        const event = await repository.createEvent(
          toCreateEventEServiceDescriptorPublished(
            eserviceId,
            eservice.metadata.version,
            descriptorId,
            updatedEService,
            correlationId
          )
        );
        return {
          data: updatedEService,
          metadata: {
            version: event.newVersion,
          },
        };
      }
    },

    async suspendDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Suspending Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDescriptorInRequiredStates(descriptor, [
        descriptorState.deprecated,
        descriptorState.published,
        descriptorState.archiving,
      ]);

      const updatedDescriptor = updateDescriptorState(
        descriptor,
        descriptor.state === descriptorState.archiving
          ? descriptorState.archivingSuspended
          : descriptorState.suspended
      );

      const newEservice = replaceDescriptor(eservice.data, updatedDescriptor);

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorSuspended(
          eserviceId,
          eservice.metadata.version,
          descriptorId,
          newEservice,
          correlationId
        )
      );

      return {
        data: newEservice,
        metadata: {
          version: event.newVersion,
        },
      };
    },

    async activateDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Activating descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDescriptorInRequiredStates(descriptor, [
        descriptorState.suspended, // --> to published or deprecated
        descriptorState.archivingSuspended, // --> to archiving
      ]);

      const resolveTargetState = () => {
        if (descriptor.state === descriptorState.archivingSuspended) {
          return descriptorState.archiving;
        }
        const isMostRecent = isLatestActiveDescriptorVersion(
          descriptor,
          eservice.data.descriptors
        );
        return isMostRecent
          ? descriptorState.published
          : descriptorState.deprecated;
      };

      const updatedDescriptor = updateDescriptorState(
        descriptor,
        resolveTargetState()
      );

      const updatedEserviceData = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorActivated(
          eserviceId,
          eservice.metadata.version,
          descriptorId,
          updatedEserviceData,
          correlationId
        )
      );

      return {
        data: updatedEserviceData,
        metadata: { version: event.newVersion },
      };
    },

    async cloneDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      logger.info(
        `Cloning Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      assertRequesterIsProducer(eservice.data.producerId, authData);

      const currentDate = new Date();
      const suffix = ` - clone - ${dateAtRomeZone(currentDate)} ${timeAtRomeZone(currentDate)}`;
      const dots = "...";
      const maxNameLength = 60; // same value as in the api spec (EServiceSeed)
      const prefixLengthAllowance = maxNameLength - suffix.length - dots.length;
      const clonedEServiceName =
        eservice.data.name.length + suffix.length <= maxNameLength
          ? `${eservice.data.name}${suffix}`
          : `${eservice.data.name.slice(0, prefixLengthAllowance)}${dots}${suffix}`;

      await assertEServiceNameAvailableForProducer(
        clonedEServiceName,
        eservice.data.producerId,
        readModelService
      );

      await assertEServiceNameNotConflictingWithTemplate(
        clonedEServiceName,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      const clonedInterfaceDocument = descriptor.interface
        ? await cloneDocumentWithNewId(
            descriptor.interface,
            fileManager,
            logger
          )
        : undefined;

      const clonedAsyncExchangeCallbackInterfaceDocument =
        descriptor.asyncExchangeCallbackInterface
          ? await cloneDocumentWithNewId(
              descriptor.asyncExchangeCallbackInterface,
              fileManager,
              logger
            )
          : undefined;

      const clonedDocuments = await Promise.all(
        descriptor.docs.map((doc) =>
          cloneDocumentWithNewId(doc, fileManager, logger)
        )
      );

      const newDescriptor = explicitPropertiesChecker<Descriptor>({
        id: generateId(),
        version: "1",
        interface: clonedInterfaceDocument,
        asyncExchangeCallbackInterface:
          clonedAsyncExchangeCallbackInterfaceDocument,
        docs: clonedDocuments,
        state: descriptorState.draft,
        createdAt: new Date(),
        publishedAt: undefined,
        suspendedAt: undefined,
        deprecatedAt: undefined,
        archivedAt: undefined,
        archivingSchedule: undefined,
        attributes: descriptor.attributes,
        dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
        audience: descriptor.audience,
        voucherLifespan: descriptor.voucherLifespan,
        dailyCallsTotal: descriptor.dailyCallsTotal,
        serverUrls: descriptor.serverUrls,
        description: descriptor.description,
        serverUrlsDescriptions: descriptor.serverUrlsDescriptions,
        agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
        asyncExchangeProperties: descriptor.asyncExchangeProperties,
        rejectionReasons: undefined,
        templateVersionRef: descriptor.templateVersionRef,
        delegatedArchivingRequest: undefined,
      });

      const clonedEservice: EService = {
        id: generateId(),
        producerId: eservice.data.producerId,
        name: clonedEServiceName,
        description: eservice.data.description,
        technology: eservice.data.technology,
        createdAt: new Date(),
        riskAnalysis: eservice.data.riskAnalysis,
        mode: eservice.data.mode,
        descriptors: [newDescriptor],
        personalData: eservice.data.personalData,
        asyncExchange: eservice.data.asyncExchange,
        delegatedArchivingRequest: undefined,
      };
      const event = toCreateEventClonedEServiceAdded(
        descriptorId,
        eservice.data,
        clonedEservice,
        correlationId
      );
      await repository.createEvent(event);

      return clonedEservice;
    },

    async archiveDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      archivingKindSeed: catalogApi.ArchivingKindSeed,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Archiving Descriptor ${descriptorId} for EService ${eserviceId} with kind ${archivingKindSeed.kind}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDescriptorIsNotAlreadyArchived(descriptor);

      const descriptorAfterCleanup =
        deletePendingDescriptorArchivingRequests(descriptor);

      const updatedDescriptor = updateDescriptorState(
        descriptorAfterCleanup,
        descriptorState.archived
      );

      const newEservice = replaceDescriptor(eservice.data, updatedDescriptor);

      const event =
        archivingKindSeed.kind === "AUTOMATIC"
          ? toCreateEventEServiceDescriptorArchived(
              eserviceId,
              eservice.metadata.version,
              descriptorId,
              newEservice,
              correlationId
            )
          : toCreateEventEServiceDescriptorArchivingCompleted(
              eserviceId,
              eservice.metadata.version,
              descriptorId,
              newEservice,
              correlationId
            );

      await repository.createEvent(event);
    },
    async internalRestoreDraftDescriptorAfterDelegationRevoke(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Internal restoring delegated waitingForApproval descriptor ${descriptorId} for EService ${eserviceId} to draft state`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state !== descriptorState.waitingForApproval) {
        logger.info(
          `Skipping delegated descriptor draft restore for EService ${eserviceId}, descriptor ${descriptorId}: state is ${descriptor.state}, expected ${descriptorState.waitingForApproval}`
        );
        return;
      }

      const updatedDescriptor = updateDescriptorState(
        descriptor,
        descriptorState.draft
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const delegatedDescriptorRevokedEvent =
        toCreateEventEServiceDescriptorRestoredToDraftByRevokedDelegation(
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        );

      await repository.createEvent(delegatedDescriptorRevokedEvent);
    },
    async internalDeleteDelegatedArchivingRequest(
      eserviceId: EServiceId,
      seed: catalogApi.InternalDeleteDelegatedArchivingRequestSeed,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(
        `Internal deleting delegated archiving request for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      if (seed.descriptorId) {
        const descriptorId = unsafeBrandId<DescriptorId>(seed.descriptorId);
        const descriptor = retrieveDescriptor(descriptorId, eservice);

        if (!hasActiveArchivingRequest(descriptor.delegatedArchivingRequest)) {
          logger.info(
            `No active delegated descriptor archiving request found for descriptor ${descriptorId} of EService ${eserviceId}`
          );
          return;
        }

        const updatedRequests = removeActiveArchivingRequest(
          descriptor.delegatedArchivingRequest
        );

        const updatedEService = replaceDescriptor(eservice.data, {
          ...descriptor,
          delegatedArchivingRequest: updatedRequests,
        });

        await repository.createEvent(
          toCreateEventEServiceDescriptorArchivingRequestCanceledByRevokedDelegation(
            eservice.metadata.version,
            descriptorId,
            updatedEService,
            correlationId
          )
        );
        return;
      }

      if (!hasActiveArchivingRequest(eservice.data.delegatedArchivingRequest)) {
        logger.info(
          `No active delegated eService archiving request found for EService ${eserviceId}`
        );
        return;
      }

      const updatedRequests = removeActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest
      );

      const updatedEService: EService = {
        ...eservice.data,
        delegatedArchivingRequest: updatedRequests,
      };

      await repository.createEvent(
        toCreateEventEServiceArchivingRequestCanceledByRevokedDelegation(
          eservice.metadata.version,
          updatedEService,
          correlationId
        )
      );
    },
    async archiveEService(
      eserviceId: EServiceId,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<void> {
      logger.info(`Archiving EService ${eserviceId}`);

      const { data: eservice, metadata } = await retrieveEService(
        eserviceId,
        readModelService
      );

      assertEServiceIsNotAlreadyArchived(eservice);

      const descriptors = eservice.descriptors.map((d) =>
        d.state === descriptorState.archived
          ? d
          : updateDescriptorState(d, descriptorState.archived)
      );
      const updatedEservice: EService = {
        ...eservice,
        descriptors,
      };

      const event = toCreateEventEServiceArchivingCompleted(
        metadata.version,
        updatedEservice,
        correlationId
      );
      await repository.createEvent(event);
    },

    async unarchiveDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      payload: catalogApi.ForceTargetState,
      { correlationId, logger }: WithLogger<AppContext<MaintenanceAuthData>>
    ): Promise<void> {
      logger.info(
        `Unarchiving Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDescriptorInRequiredStates(descriptor, [descriptorState.archived]);

      const latestDescriptor = getLatestDescriptor(eservice.data);
      const isLatestDescriptor = latestDescriptor.id === descriptor.id;

      const restoredState =
        payload.forceTargetState === "SUSPENDED"
          ? descriptorState.suspended
          : isLatestDescriptor
            ? descriptorState.published
            : descriptorState.deprecated;

      const updatedDescriptor = updateDescriptorState(
        { ...descriptor, archivingSchedule: undefined },
        restoredState
      );
      const newEservice = replaceDescriptor(eservice.data, updatedDescriptor);

      const event = toCreateEventMaintenanceEServiceDescriptorUnarchived(
        eserviceId,
        eservice.metadata.version,
        descriptorId,
        newEservice,
        correlationId
      );

      await repository.createEvent(event);
    },

    async updateDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorQuotasSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Updating Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDescriptorUpdatableAfterPublish(descriptor);
      assertConsistentDailyCalls(seed);

      const updatedAttributes = seed.attributes
        ? await parseAndCheckAttributes(seed.attributes, readModelService)
        : descriptor.attributes;

      assertDailyCallsForCertifiedAttributesOnly(updatedAttributes);
      assertDiscreteConfigForCertifiedAttributesOnly(updatedAttributes);
      assertCertifiedDiscreteConfigUnchanged(descriptor, updatedAttributes);

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        voucherLifespan: seed.voucherLifespan,
        dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
        dailyCallsTotal: seed.dailyCallsTotal,
        attributes: updatedAttributes,
      };

      assertAttributeDailyCallsConsistentWithTotal(
        updatedDescriptor.attributes,
        seed.dailyCallsTotal
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorQuotasUpdated(
          eserviceId,
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        )
      );

      return {
        data: updatedEService,
        metadata: { version: event.newVersion },
      };
    },
    async scheduleEServiceDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      body: catalogApi.GracePeriodDaysSeed,
      {
        authData,
        correlationId,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      await assertNoExistingProducerDelegationForDescriptorArchiving(
        eserviceId,
        descriptorId,
        readModelService
      );

      assertDescriptorArchivable(descriptor, eservice.data);

      const newState =
        descriptor.state === descriptorState.suspended
          ? descriptorState.archivingSuspended
          : descriptorState.archiving;

      const updatedDescriptor = await processDescriptorArchiving(
        descriptor,
        newState,
        body.gracePeriodDays
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = toCreateEventEServiceDescriptorArchivingScheduled(
        eservice.metadata.version,
        updatedEService,
        descriptorId,
        correlationId
      );

      const createdEvent = await repository.createEvent(event);
      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async updateTemplateInstanceDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceTemplateInstanceDescriptorQuotasSeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      logger.info(
        `Updating Descriptor ${descriptorId} for EService ${eserviceId} template instance`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceIsTemplateInstance(eservice.data);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDescriptorUpdatableAfterPublish(descriptor);
      assertConsistentDailyCalls(seed);

      const parsedSeedAttributes = seed.attributes
        ? await parseAndCheckAttributes(seed.attributes, readModelService)
        : undefined;

      if (parsedSeedAttributes) {
        assertDiscreteConfigForCertifiedAttributesOnly(parsedSeedAttributes);
        assertTemplateInstanceAttributeStructureUnchanged(
          eserviceId,
          eservice.data.templateId,
          descriptor.attributes,
          parsedSeedAttributes
        );
      }

      const updatedAttributes = parsedSeedAttributes ?? descriptor.attributes;

      assertDailyCallsForCertifiedAttributesOnly(updatedAttributes);

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
        dailyCallsTotal: seed.dailyCallsTotal,
        attributes: updatedAttributes,
      };

      assertAttributeDailyCallsConsistentWithTotal(
        updatedDescriptor.attributes,
        seed.dailyCallsTotal
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = toCreateEventEServiceDescriptorQuotasUpdated(
        eserviceId,
        eservice.metadata.version,
        descriptorId,
        updatedEService,
        correlationId
      );
      await repository.createEvent(event);

      return updatedEService;
    },
    async updateAgreementApprovalPolicy(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorAgreementApprovalPolicySeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      assertFeatureFlagEnabled(
        config,
        "featureFlagAgreementApprovalPolicyUpdate"
      );

      logger.info(
        `Updating Agreement approval policy of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDescriptorUpdatableAfterPublish(descriptor);

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        agreementApprovalPolicy:
          apiAgreementApprovalPolicyToAgreementApprovalPolicy(
            seed.agreementApprovalPolicy
          ),
      };

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event =
        toCreateEventEServiceDescriptorAgreementApprovalPolicyUpdated(
          eserviceId,
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        );
      await repository.createEvent(event);

      return updatedEService;
    },
    async createRiskAnalysis(
      eserviceId: EServiceId,
      eserviceRiskAnalysisSeed: catalogApi.EServiceRiskAnalysisSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<
      WithMetadata<{
        eservice: EService;
        createdRiskAnalysisId: RiskAnalysisId;
      }>
    > {
      logger.info(`Creating Risk Analysis for EService ${eserviceId}`);

      validateNoHyperlinksSafe(eserviceRiskAnalysisSeed.name);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );
      assertIsDraftEservice(eservice.data);
      assertIsReceiveEservice(eservice.data);

      const tenant = await retrieveTenant(
        eservice.data.producerId,
        readModelService
      );
      assertTenantKindExists(tenant);

      const isDuplicateRiskAnalysis = eservice.data.riskAnalysis.some(
        (ra: RiskAnalysis) =>
          ra.name.toLowerCase() === eserviceRiskAnalysisSeed.name.toLowerCase()
      );

      if (isDuplicateRiskAnalysis) {
        throw riskAnalysisDuplicated(eservice.data.id);
      }

      const formToValidate: RiskAnalysisFormToValidate = {
        ...eserviceRiskAnalysisSeed.riskAnalysisForm,
        tenantKind: tenant.kind,
      };

      const validatedRiskAnalysisForm = validateRiskAnalysisSchemaOrThrow(
        formToValidate,
        tenant.kind,
        new Date(), // drawback: the date of the risk analysis is set below in the function riskAnalysisValidatedFormToNewRiskAnalysis
        eservice.data.personalData
      );

      const newRiskAnalysis: RiskAnalysis =
        riskAnalysisValidatedFormToNewRiskAnalysis(
          validatedRiskAnalysisForm,
          eserviceRiskAnalysisSeed.name
        );

      const newEservice: EService = {
        ...eservice.data,
        riskAnalysis: [...eservice.data.riskAnalysis, newRiskAnalysis],
      };

      await assertPersonalDataAllowed(
        [
          { fieldId: "name", text: eserviceRiskAnalysisSeed.name },
          ...riskAnalysisFreeTextFields(validatedRiskAnalysisForm),
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = toCreateEventEServiceRiskAnalysisAdded(
        eservice.data.id,
        eservice.metadata.version,
        newRiskAnalysis.id,
        newEservice,
        correlationId
      );

      const createdEvent = await repository.createEvent(event);

      return {
        data: {
          eservice: newEservice,
          createdRiskAnalysisId: newRiskAnalysis.id,
        },
        metadata: { version: createdEvent.newVersion },
      };
    },
    async updateRiskAnalysis(
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysis["id"],
      eserviceRiskAnalysisSeed: catalogApi.EServiceRiskAnalysisSeed,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<void> {
      logger.info(
        `Updating Risk Analysis ${riskAnalysisId} for EService ${eserviceId}`
      );

      validateNoHyperlinksSafe(eserviceRiskAnalysisSeed.name);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );
      assertIsDraftEservice(eservice.data);
      assertIsReceiveEservice(eservice.data);

      const tenant = await retrieveTenant(
        eservice.data.producerId,
        readModelService
      );
      assertTenantKindExists(tenant);

      const riskAnalysisToUpdate = retrieveRiskAnalysis(
        riskAnalysisId,
        eservice
      );

      const isDuplicateRiskAnalysis = eservice.data.riskAnalysis.some(
        (ra: RiskAnalysis) =>
          ra.id !== riskAnalysisId &&
          ra.name.toLowerCase() === eserviceRiskAnalysisSeed.name.toLowerCase()
      );

      if (isDuplicateRiskAnalysis) {
        throw riskAnalysisDuplicated(eservice.data.id);
      }

      const formToValidate: RiskAnalysisFormToValidate = {
        ...eserviceRiskAnalysisSeed.riskAnalysisForm,
        tenantKind: tenant.kind,
      };

      const validatedRiskAnalysisForm = validateRiskAnalysisSchemaOrThrow(
        formToValidate,
        tenant.kind,
        new Date(), // drawback: the date of the risk analysis is replaced below in the function riskAnalysisValidatedFormToNewRiskAnalysis
        eservice.data.personalData
      );

      const updatedRiskAnalysis: RiskAnalysis = {
        ...riskAnalysisToUpdate,
        name: eserviceRiskAnalysisSeed.name,
        riskAnalysisForm: riskAnalysisValidatedFormToNewRiskAnalysisForm(
          validatedRiskAnalysisForm
        ),
      };

      const newEservice = replaceRiskAnalysis(
        eservice.data,
        updatedRiskAnalysis
      );

      // The whole form is sent on each update: only the name and the answers
      // that changed are checked.
      const currentAnswers = new Map(
        riskAnalysisToUpdate.riskAnalysisForm.singleAnswers.map(
          ({ key, value }) => [key, value]
        )
      );
      await assertPersonalDataAllowed(
        [
          {
            fieldId: "name",
            text:
              eserviceRiskAnalysisSeed.name !== riskAnalysisToUpdate.name
                ? eserviceRiskAnalysisSeed.name
                : undefined,
          },
          ...riskAnalysisFreeTextFields({
            ...validatedRiskAnalysisForm,
            singleAnswers: validatedRiskAnalysisForm.singleAnswers.filter(
              ({ key, value }) => value !== currentAnswers.get(key)
            ),
          }),
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = toCreateEventEServiceRiskAnalysisUpdated(
        eservice.data.id,
        eservice.metadata.version,
        updatedRiskAnalysis.id,
        newEservice,
        correlationId
      );

      await repository.createEvent(event);
    },
    async deleteRiskAnalysis(
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysisId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Deleting Risk Analysis ${riskAnalysisId} for EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertIsDraftEservice(eservice.data);
      assertIsReceiveEservice(eservice.data);

      retrieveRiskAnalysis(riskAnalysisId, eservice);

      const eserviceWithRiskAnalysisDeleted: EService = {
        ...eservice.data,
        riskAnalysis: eservice.data.riskAnalysis.filter(
          (r) => r.id !== riskAnalysisId
        ),
      };

      const event = await repository.createEvent(
        toCreateEventEServiceRiskAnalysisDeleted(
          eservice.data.id,
          eservice.metadata.version,
          riskAnalysisId,
          eserviceWithRiskAnalysisDeleted,
          correlationId
        )
      );

      return {
        data: eserviceWithRiskAnalysisDeleted,
        metadata: { version: event.newVersion },
      };
    },
    async fixEServiceRiskAnalysisTenantKind(
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysisId,
      { correlationId, logger }: WithLogger<AppContext<InternalAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Fixing Risk Analysis ${riskAnalysisId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const riskAnalysisToFix = retrieveRiskAnalysis(riskAnalysisId, eservice);

      const historyKind = await readModelService.getTenantKindAt(
        eservice.data.producerId,
        riskAnalysisToFix.createdAt
      );
      if (!historyKind) {
        throw tenantKindNotFound(eservice.data.producerId);
      }

      const fixedRiskAnalysis: RiskAnalysis = {
        ...riskAnalysisToFix,
        riskAnalysisForm: {
          ...riskAnalysisToFix.riskAnalysisForm,
          tenantKind: historyKind,
        },
      };

      const updatedEService = replaceRiskAnalysis(
        eservice.data,
        fixedRiskAnalysis
      );

      const event = toCreateEventMaintenanceEServiceRiskAnalysisSetTenantKind(
        eservice.data.id,
        eservice.metadata.version,
        fixedRiskAnalysis.id,
        updatedEService,
        correlationId
      );

      const createdEvent = await repository.createEvent(event);

      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async updateEServiceDescription(
      eserviceId: EServiceId,
      description: string,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Updating EService ${eserviceId} description`);

      validateNoHyperlinksSafe(description);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceUpdatableAfterPublish(eservice.data);

      const updatedEservice: EService = {
        ...eservice.data,
        description,
      };

      assertUpdatedDescriptionDiffersFromCurrent(description, eservice.data);

      await assertPersonalDataAllowed(
        [{ fieldId: "description", text: description }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptionUpdated(
          eservice.metadata.version,
          updatedEservice,
          correlationId
        )
      );
      return {
        data: updatedEservice,
        metadata: { version: event.newVersion },
      };
    },
    async updateEServiceDelegationFlags(
      eserviceId: EServiceId,
      {
        isConsumerDelegable,
        isClientAccessDelegable,
      }: {
        isConsumerDelegable: boolean;
        isClientAccessDelegable: boolean;
      },
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Updating EService ${eserviceId} delegation flags`);
      const eservice = await retrieveEService(eserviceId, readModelService);
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceUpdatableAfterPublish(eservice.data);

      assertValidDelegationFlags(isConsumerDelegable, isClientAccessDelegable);

      const oldIsConsumerDelegable = eservice.data.isConsumerDelegable || false;
      const oldIsClientAccessDelegable =
        eservice.data.isClientAccessDelegable || false;

      if (
        oldIsConsumerDelegable === isConsumerDelegable &&
        oldIsClientAccessDelegable === isClientAccessDelegable
      ) {
        return eservice;
      }

      const updatedEservice: EService = {
        ...eservice.data,
        isConsumerDelegable,
        isClientAccessDelegable,
      };

      const consumerDelegableEvent =
        oldIsConsumerDelegable === isConsumerDelegable
          ? undefined
          : isConsumerDelegable
            ? toCreateEventEServiceIsConsumerDelegableEnabled(
                eservice.metadata.version,
                updatedEservice,
                correlationId
              )
            : toCreateEventEServiceIsConsumerDelegableDisabled(
                eservice.metadata.version,
                updatedEservice,
                correlationId
              );

      const clientAccessEventVersion =
        eservice.metadata.version + (consumerDelegableEvent ? 1 : 0);

      const clientAccessDelegableEvent =
        oldIsClientAccessDelegable === isClientAccessDelegable
          ? undefined
          : isClientAccessDelegable
            ? toCreateEventEServiceIsClientAccessDelegableEnabled(
                clientAccessEventVersion,
                updatedEservice,
                correlationId
              )
            : toCreateEventEServiceIsClientAccessDelegableDisabled(
                clientAccessEventVersion,
                updatedEservice,
                correlationId
              );

      const events = [
        consumerDelegableEvent,
        clientAccessDelegableEvent,
      ].filter(
        (event): event is CreateEvent<EServiceEvent> => event !== undefined
      );
      const createdEvents = await repository.createEvents(events);
      return {
        data: updatedEservice,
        metadata: {
          version: createdEvents.latestNewVersions.get(updatedEservice.id) ?? 0,
        },
      };
    },
    async updateEServiceName(
      eserviceId: EServiceId,
      name: string,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Updating name of EService ${eserviceId}`);

      validateNoHyperlinksSafe(name);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertUpdatedNameDiffersFromCurrent(name, eservice.data);
      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );
      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceUpdatableAfterPublish(eservice.data);

      if (name !== eservice.data.name) {
        await assertEServiceNameAvailableForProducer(
          name,
          eservice.data.producerId,
          readModelService
        );

        await assertEServiceNameNotConflictingWithTemplate(
          name,
          readModelService
        );
      }

      const updatedEservice: EService = {
        ...eservice.data,
        name,
      };

      await assertPersonalDataAllowed(
        [{ fieldId: "name", text: name }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceNameUpdated(
          eservice.metadata.version,
          updatedEservice,
          eservice.data.name,
          correlationId
        )
      );
      return {
        data: updatedEservice,
        metadata: {
          version: event.newVersion,
        },
      };
    },

    async updateEServiceSignalHubFlag(
      eserviceId: EServiceId,
      isSignalHubEnabled: boolean,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Updating Signalhub flag for E-Service ${eserviceId} to ${isSignalHubEnabled}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceUpdatableAfterPublish(eservice.data);

      const updatedEservice: EService = {
        ...eservice.data,
        isSignalHubEnabled,
      };

      const event = match({
        newisSignalHubEnabled: isSignalHubEnabled,
        oldSignalHubEnabled: eservice.data.isSignalHubEnabled || false,
      })
        .with(
          {
            oldSignalHubEnabled: false,
            newisSignalHubEnabled: true,
          },
          () =>
            toCreateEventEServiceSignalhubFlagEnabled(
              eservice.metadata.version,
              updatedEservice,
              correlationId
            )
        )
        .with(
          {
            oldSignalHubEnabled: true,
            newisSignalHubEnabled: false,
          },
          () =>
            toCreateEventEServiceSignalhubFlagDisabled(
              eservice.metadata.version,
              updatedEservice,
              correlationId
            )
        )
        .with(
          {
            oldSignalHubEnabled: true,
            newisSignalHubEnabled: true,
          },
          {
            oldSignalHubEnabled: false,
            newisSignalHubEnabled: false,
          },
          () => null
        )
        .exhaustive();

      if (event) {
        const createdEvent = await repository.createEvent(event);

        return {
          data: updatedEservice,
          metadata: {
            version: createdEvent.newVersion,
          },
        };
      }
      return eservice;
    },
    async approveDelegatedEServiceDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Approving EService ${eserviceId} version ${descriptorId}`);
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state !== descriptorState.waitingForApproval) {
        throw notValidDescriptorState(descriptor.id, descriptor.state);
      }

      if (eservice.data.personalData === undefined) {
        throw missingPersonalDataFlag(eserviceId, descriptorId);
      }

      if (
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true
      ) {
        assertAsyncExchangeReadyForPublication(
          descriptor,
          eserviceId,
          descriptorId
        );
      }

      const updatedEService = await processDescriptorPublication(
        eservice.data,
        descriptor,
        readModelService,
        logger
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorApprovedByDelegator(
          eservice.metadata.version,
          descriptor.id,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async rejectDelegatedEServiceDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      body: catalogApi.RejectDelegatedEServiceDescriptorSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Rejecting EService ${eserviceId} version ${descriptorId}`);

      validateNoHyperlinksSafe(body.rejectionReason);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state !== descriptorState.waitingForApproval) {
        throw notValidDescriptorState(descriptor.id, descriptor.state);
      }

      const newRejectionReason: DescriptorRejectionReason = {
        rejectionReason: body.rejectionReason,
        rejectedAt: new Date(),
      };

      const updatedDescriptor = updateDescriptorState(
        {
          ...descriptor,
          rejectionReasons: [
            ...(descriptor.rejectionReasons ?? []),
            newRejectionReason,
          ],
        },
        descriptorState.draft
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      await assertPersonalDataAllowed(
        [{ fieldId: "rejectionReason", text: body.rejectionReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorRejectedByDelegator(
          eservice.metadata.version,
          descriptor.id,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    // Delegated archiving requests
    async submitDelegatedEServiceArchiving(
      eserviceId: EServiceId,
      seed: catalogApi.EServiceArchivingSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Submitting delegated archiving request for EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      if (!producerDelegation) {
        throw noDelegationForArchivingRequest(eserviceId);
      }

      assertRequesterIsDelegateForArchiving(producerDelegation, authData);

      assertEServiceArchivable(eservice.data);
      assertDelegatedEserviceHasNoActiveArchivingRequests(eservice.data);
      assertEServiceGracePeriodIsNotLowerThanDescriptors(
        new Date(),
        eservice.data,
        seed.gracePeriodDays
      );

      const updatedRequests = appendArchivingRequest(
        eservice.data.delegatedArchivingRequest,
        {
          requestedAt: new Date(),
          requesterId: authData.organizationId,
          gracePeriodDays: seed.gracePeriodDays,
          archivingReason: seed.archivingReason,
        }
      );

      const updatedEService: EService = {
        ...eservice.data,
        delegatedArchivingRequest: updatedRequests,
      };

      await assertPersonalDataAllowed(
        [{ fieldId: "archivingReason", text: seed.archivingReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceArchivingRequestedByDelegate(
          eservice.metadata.version,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async submitDelegatedDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.GracePeriodDaysSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Submitting delegated archiving request for Descriptor ${descriptorId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      if (!producerDelegation) {
        throw noDelegationForArchivingRequest(eserviceId);
      }

      assertRequesterIsDelegateForArchiving(producerDelegation, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDescriptorArchivable(descriptor, eservice.data);
      assertDelegatedEserviceHasNoActiveArchivingRequests(eservice.data);

      const updatedRequests = appendArchivingRequest(
        descriptor.delegatedArchivingRequest,
        {
          requestedAt: new Date(),
          requesterId: authData.organizationId,
          gracePeriodDays: seed.gracePeriodDays,
        }
      );

      const updatedEService = replaceDescriptor(eservice.data, {
        ...descriptor,
        delegatedArchivingRequest: updatedRequests,
      });

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorArchivingRequestedByDelegate(
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async cancelDelegatedEServiceArchiving(
      eserviceId: EServiceId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Cancelling delegated archiving request for EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      if (!producerDelegation) {
        throw noDelegationForArchivingRequest(eserviceId);
      }

      assertRequesterIsDelegateForArchiving(producerDelegation, authData);

      assertDelegatedEserviceHasActiveArchivingRequests(eservice.data);
      const activeArchivingRequest = getLatestActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest,
        eserviceId
      );
      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        activeArchivingRequest,
        eserviceId
      );
      const updatedRequests = removeActiveArchivingRequest(
        eservice.data.delegatedArchivingRequest
      );

      const updatedEService: EService = {
        ...eservice.data,
        delegatedArchivingRequest: updatedRequests,
      };

      const event = await repository.createEvent(
        toCreateEventEServiceArchivingRequestCanceledByDelegate(
          eservice.metadata.version,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async cancelDelegatedDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Cancelling delegated archiving request for Descriptor ${descriptorId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      if (!producerDelegation) {
        throw noDelegationForArchivingRequest(eserviceId);
      }

      assertRequesterIsDelegateForArchiving(producerDelegation, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);

      assertDelegatedDescriptorHasAtLeastOneArchivingRequests(
        descriptor,
        eserviceId
      );

      const activeArchivingRequest = getLatestActiveArchivingRequest(
        descriptor.delegatedArchivingRequest,
        eserviceId,
        descriptorId
      );

      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        activeArchivingRequest,
        eserviceId,
        descriptorId
      );

      const updatedRequests = removeActiveArchivingRequest(
        descriptor.delegatedArchivingRequest
      );

      const updatedEService = replaceDescriptor(eservice.data, {
        ...descriptor,
        delegatedArchivingRequest: updatedRequests,
      });

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorArchivingRequestCanceledByDelegate(
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async rejectDelegatedDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      body: catalogApi.RejectDelegatedDescriptorArchivingSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Rejecting delegated archiving request for Descriptor ${descriptorId} of EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDelegatedDescriptorHasAtLeastOneArchivingRequests(
        descriptor,
        eserviceId
      );

      assertDelegatedDescriptorHasActiveArchivingRequests(
        descriptor,
        eserviceId
      );

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      const latestActiveRequest = getLatestActiveArchivingRequest(
        descriptor.delegatedArchivingRequest,
        eserviceId,
        descriptorId
      );

      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        latestActiveRequest,
        eserviceId,
        descriptorId
      );

      const updatedRequests = updateLatestActiveArchivingRequest(
        descriptor.delegatedArchivingRequest ?? [],
        {
          rejectedAt: new Date(),
          rejectionReason: body.rejectionReason,
        },
        eserviceId,
        descriptorId
      );

      const updatedEService = replaceDescriptor(eservice.data, {
        ...descriptor,
        delegatedArchivingRequest: updatedRequests,
      });

      await assertPersonalDataAllowed(
        [{ fieldId: "rejectionReason", text: body.rejectionReason }],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorArchivingRequestRejectedByDelegator(
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async approveDelegatedDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Approving delegated archiving request for Descriptor ${descriptorId} of EService ${eserviceId}`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDelegatedDescriptorHasAtLeastOneArchivingRequests(
        descriptor,
        eserviceId
      );

      assertDelegatedDescriptorHasActiveArchivingRequests(
        descriptor,
        eserviceId
      );

      const producerDelegation = await retrieveActiveProducerDelegation(
        eservice.data,
        readModelService
      );

      const latestActiveRequest = getLatestActiveArchivingRequest(
        descriptor.delegatedArchivingRequest,
        eserviceId,
        descriptorId
      );

      assertDelegatedArchivingRequestDelegationIsStillValid(
        producerDelegation,
        latestActiveRequest,
        eserviceId,
        descriptorId
      );

      assertDescriptorArchivable(descriptor, eservice.data);

      const updatedRequests = updateLatestActiveArchivingRequest(
        descriptor.delegatedArchivingRequest ?? [],
        {
          acceptedAt: new Date(),
        },
        eserviceId,
        descriptorId
      );

      const acceptedRequest = getLatestArchivingRequest(
        updatedRequests,
        eserviceId,
        descriptorId
      );

      const newState =
        descriptor.state === descriptorState.suspended
          ? descriptorState.archivingSuspended
          : descriptorState.archiving;

      const archivedDescriptor = await processDescriptorArchiving(
        { ...descriptor, delegatedArchivingRequest: updatedRequests },
        newState,
        acceptedRequest.gracePeriodDays
      );

      const updatedEService = replaceDescriptor(
        eservice.data,
        archivedDescriptor
      );

      const event = await repository.createEvent(
        toCreateEventEServiceDescriptorArchivingRequestApprovedByDelegator(
          eservice.metadata.version,
          descriptorId,
          updatedEService,
          correlationId
        )
      );
      return {
        data: updatedEService,
        metadata: {
          version: event.newVersion,
        },
      };
    },
    async updateDescriptorAttributes(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.AttributesSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Updating attributes of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eserviceId,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      assertDescriptorUpdatableAfterPublish(descriptor);

      const newAttributes = updateEServiceDescriptorAttributeInAdd(
        eserviceId,
        descriptor,
        seed
      );

      const hasConfigurationChanged = hasCertifiedAttributeConfigurationChanged(
        eserviceId,
        descriptor,
        seed
      );

      const parsedAttributes = await parseAndCheckAttributes(
        seed,
        readModelService
      );

      assertDailyCallsForCertifiedAttributesOnly(parsedAttributes);
      assertDiscreteConfigForCertifiedAttributesOnly(parsedAttributes);
      assertCertifiedDiscreteConfigUnchanged(descriptor, parsedAttributes);
      assertAttributeDailyCallsConsistentWithTotal(
        parsedAttributes,
        descriptor.dailyCallsTotal
      );

      if (newAttributes.length === 0 && !hasConfigurationChanged) {
        throw unchangedAttributes(eserviceId, descriptorId);
      }

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        attributes: parsedAttributes,
      };

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const createdEvent = await repository.createEvent(
        toCreateEventEServiceDescriptorAttributesUpdated(
          eservice.metadata.version,
          descriptor.id,
          newAttributes,
          updatedEService,
          correlationId
        )
      );

      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async updateDescriptorCertifiedAttribute(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      groupIndex: number,
      attributeId: AttributeId,
      seed: catalogApi.EServiceDescriptorAttributeSeed,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Updating certified attribute ${attributeId} of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertEServiceNotTemplateInstance(
        eservice.data.id,
        eservice.data.templateId
      );

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eserviceId,
        authData,
        readModelService
      );

      const descriptor = retrieveDescriptor(descriptorId, eservice);
      if (descriptor.state !== descriptorState.draft) {
        assertDescriptorUpdatableAfterPublish(descriptor);
      }

      const certifiedAttributes = descriptor.attributes.certified;
      const attributeGroup = certifiedAttributes.at(groupIndex);
      if (attributeGroup === undefined) {
        throw certifiedAttributeGroupNotFoundInSeed(eserviceId, descriptorId);
      }

      const attributeIndex = attributeGroup.findIndex(
        (attribute) => attribute.id === attributeId
      );
      if (attributeIndex === -1) {
        throw attributeNotFound(attributeId);
      }

      const currentAttribute = attributeGroup[attributeIndex];

      if (
        seed.dailyCallsPerConsumer === undefined ||
        seed.dailyCallsPerConsumer === currentAttribute.dailyCallsPerConsumer
      ) {
        throw unchangedAttributes(eserviceId, descriptorId);
      }

      assertConsistentDailyCalls({
        dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
        dailyCallsTotal: descriptor.dailyCallsTotal,
      });

      const updatedAttribute = {
        ...currentAttribute,
        dailyCallsPerConsumer: seed.dailyCallsPerConsumer,
      };

      const updatedAttributeGroup = [
        ...attributeGroup.slice(0, attributeIndex),
        updatedAttribute,
        ...attributeGroup.slice(attributeIndex + 1),
      ];

      const updatedCertifiedAttributes = [
        ...certifiedAttributes.slice(0, groupIndex),
        updatedAttributeGroup,
        ...certifiedAttributes.slice(groupIndex + 1),
      ];

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        attributes: {
          ...descriptor.attributes,
          certified: updatedCertifiedAttributes,
        },
      };

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const createdEvents = await repository.createEvents([
        toCreateEventEServiceDescriptorAttributeDailyCallsPerConsumerUpdated(
          eservice.metadata.version,
          descriptor.id,
          attributeId,
          seed.dailyCallsPerConsumer,
          updatedEService,
          correlationId
        ),
      ]);

      return {
        data: updatedEService,
        metadata: {
          version:
            createdEvents.latestNewVersions.get(updatedEService.id) ??
            eservice.metadata.version,
        },
      };
    },
    async internalUpdateTemplateInstanceName(
      eserviceId: EServiceId,
      updatedTemplateName: string,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(`Internal updating name of EService ${eserviceId}`);

      const eservice = await retrieveEService(eserviceId, readModelService);

      const updatedInstanceName = buildEServiceInstanceName({
        templateName: updatedTemplateName,
        instanceLabel: eservice.data.instanceLabel,
      });

      if (updatedInstanceName === eservice.data.name) {
        return;
      }

      await assertEServiceNameAvailableForProducer(
        updatedInstanceName,
        eservice.data.producerId,
        readModelService
      );

      const updatedEservice: EService = {
        ...eservice.data,
        name: updatedInstanceName,
      };

      await repository.createEvent(
        toCreateEventEServiceNameUpdatedByTemplateUpdate(
          eservice.metadata.version,
          updatedEservice,
          eservice.data.name,
          correlationId
        )
      );
    },
    async internalUpdateTemplateInstanceDescription(
      eserviceId: EServiceId,
      description: string,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(`Internal updating EService ${eserviceId} description`);
      const eservice = await retrieveEService(eserviceId, readModelService);

      if (description === eservice.data.description) {
        return;
      }

      const updatedEservice: EService = {
        ...eservice.data,
        description,
      };
      await repository.createEvent(
        toCreateEventEServiceDescriptionUpdatedByTemplateUpdate(
          eservice.metadata.version,
          updatedEservice,
          correlationId
        )
      );
    },
    async internalUpdateTemplateInstancePersonalDataFlag(
      eserviceId: EServiceId,
      personalData: boolean,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(`Internal updating EService ${eserviceId} personalData`);
      const eservice = await retrieveEService(eserviceId, readModelService);

      if (eservice.data.personalData !== undefined) {
        return;
      }

      const updatedEservice: EService = {
        ...eservice.data,
        personalData,
      };
      await repository.createEvent(
        toCreateEventEServicePersonalDataFlagUpdatedByTemplateUpdate(
          eservice.metadata.version,
          updatedEservice,
          correlationId
        )
      );
    },
    async internalUpdateTemplateInstanceDescriptorVoucherLifespan(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      voucherLifespan: number,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(
        `Internal updating EService ${eserviceId} descriptor ${descriptorId} voucher lifespan`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.voucherLifespan === voucherLifespan) {
        return;
      }

      const updatedEservice: EService = replaceDescriptor(eservice.data, {
        ...descriptor,
        voucherLifespan,
      });

      await repository.createEvent(
        toCreateEventEServiceDescriptorQuotasUpdatedByTemplateUpdate(
          eservice.data.id,
          eservice.metadata.version,
          descriptorId,
          updatedEservice,
          correlationId
        )
      );
    },
    async internalUpdateTemplateInstanceDescriptorAttributes(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.AttributesSeed,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(
        `Internal updating EService ${eserviceId} descriptor ${descriptorId} attributes`
      );
      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (
        descriptor.state !== descriptorState.published &&
        descriptor.state !== descriptorState.suspended
      ) {
        return;
      }

      const newAttributes = updateEServiceDescriptorAttributeInAdd(
        eserviceId,
        descriptor,
        seed
      );
      const hasConfigurationChanged = hasCertifiedAttributeConfigurationChanged(
        eserviceId,
        descriptor,
        seed
      );

      const parsedAttributes = await parseAndCheckAttributes(
        seed,
        readModelService
      );

      const updatedAttributes = retainCurrentCertifiedDailyCalls(
        parsedAttributes,
        descriptor.attributes
      );

      if (newAttributes.length === 0 && !hasConfigurationChanged) {
        return;
      }

      const updatedDescriptor: Descriptor = {
        ...descriptor,
        attributes: updatedAttributes,
      };

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      await repository.createEvent(
        toCreateEventEServiceDescriptorAttributesUpdatedByTemplateUpdate(
          eservice.metadata.version,
          descriptor.id,
          newAttributes,
          updatedEService,
          correlationId
        )
      );
    },
    async internalCreateTemplateInstanceDescriptorDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      document: catalogApi.CreateEServiceDescriptorDocumentSeed,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(
        `Internal creating e-service document path ${document.filePath} for EService ${eserviceId} and Descriptor ${descriptorId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      if (descriptor.state === descriptorState.archived) {
        return;
      }

      if (document.kind !== "DOCUMENT") {
        throw operationForbidden;
      }

      const alreadyHasDoc = descriptor.docs.some(
        (d) => d.checksum === document.checksum
      );

      if (alreadyHasDoc) {
        return;
      }

      const newDocument: Document = {
        id: unsafeBrandId(document.documentId),
        name: document.fileName,
        contentType: document.contentType,
        prettyName: document.prettyName,
        path: document.filePath,
        checksum: document.checksum,
        uploadDate: new Date(),
      };

      const updatedEService: EService = replaceDescriptor(eservice.data, {
        ...descriptor,
        docs: [...descriptor.docs, newDocument],
      });

      await repository.createEvent(
        toCreateEventEServiceDescriptorDocumentAddedByTemplateUpdate(
          eservice.metadata.version,
          {
            descriptorId,
            documentId: unsafeBrandId(document.documentId),
            eservice: updatedEService,
          },
          correlationId
        )
      );
    },
    async internalDeleteTemplateInstanceDescriptorDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(
        `Internal deleting Document ${documentId} of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      const document = descriptor.docs.find((doc) => doc.id === documentId);

      if (!document) {
        return;
      }

      const newEservice: EService = replaceDescriptor(eservice.data, {
        ...descriptor,
        docs: descriptor.docs.filter((doc) => doc.id !== documentId),
      });

      const deletionEvent =
        toCreateEventEServiceDescriptorDocumentDeletedByTemplateUpdate(
          eserviceId,
          eservice.metadata.version,
          {
            descriptorId,
            documentId,
            eservice: newEservice,
          },
          correlationId
        );

      await repository.createEvent(deletionEvent);
      await deleteFiles({
        fileManager,
        bucket: config.s3Bucket,
        paths: [document.path],
        logger,
      });
    },

    async innerUpdateTemplateInstanceDescriptorDocument(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      { prettyName }: catalogApi.UpdateEServiceDescriptorDocumentSeed,
      { correlationId, logger }: WithLogger<AppContext>
    ): Promise<void> {
      logger.info(
        `Internal updating Document ${documentId} of Descriptor ${descriptorId} for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);

      const document = descriptor.docs.find((doc) => doc.id === documentId);

      if (document === undefined) {
        throw eServiceDocumentNotFound(eserviceId, descriptor.id, documentId);
      }

      if (descriptor.docs.some((d) => d.prettyName === prettyName)) {
        return;
      }

      const updatedDocument = {
        ...document,
        prettyName,
      };

      const newEservice: EService = replaceDescriptor(eservice.data, {
        ...descriptor,
        docs: descriptor.docs.map((doc) =>
          doc.id === documentId ? updatedDocument : doc
        ),
      });

      await repository.createEvent(
        toCreateEventEServiceDescriptorDocumentUpdatedByTemplateUpdate(
          eserviceId,
          eservice.metadata.version,
          {
            descriptorId,
            documentId,
            eservice: newEservice,
          },
          correlationId
        )
      );
    },
    async upgradeEServiceInstance(
      eserviceId: EServiceId,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<Descriptor> {
      logger.info(`Upgrading EService ${eserviceId} instance`);

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      const templateId = eservice.data.templateId;
      if (!templateId) {
        throw eServiceNotAnInstance(eserviceId);
      }
      const template = await retrieveEServiceTemplate(
        templateId,
        readModelService
      );

      const lastVersion = template.versions.reduce(
        (max, version) => (version.version > max.version ? version : max),
        template.versions[0]
      );
      if (
        eservice.data.descriptors.some(
          (d) => d.templateVersionRef?.id === lastVersion.id
        )
      ) {
        throw eServiceAlreadyUpgraded(eserviceId);
      }

      const docs = await Promise.all(
        lastVersion.docs.map((doc) =>
          cloneDocumentWithNewId(doc, fileManager, logger)
        )
      );

      const asyncExchangeEnabled =
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true;

      const clonedAsyncExchangeCallbackInterface =
        asyncExchangeEnabled && lastVersion.asyncExchangeCallbackInterface
          ? await cloneDocumentWithNewId(
              lastVersion.asyncExchangeCallbackInterface,
              fileManager,
              logger
            )
          : undefined;

      const newDescriptor: Descriptor = {
        ...createNextDescriptor(eservice.data, {
          description: lastVersion.description,
          voucherLifespan: lastVersion.voucherLifespan,
          audience: [],
          dailyCallsPerConsumer:
            lastVersion.dailyCallsPerConsumer ??
            DEFAULT_DAILY_CALLS_PER_CONSUMER,
          dailyCallsTotal:
            lastVersion.dailyCallsTotal ?? DEFAULT_DAILY_CALLS_TOTAL,
          agreementApprovalPolicy: lastVersion.agreementApprovalPolicy,
          attributes: lastVersion.attributes,
          docs,
          templateVersionId: lastVersion.id,
          asyncExchangeProperties: asyncExchangeEnabled
            ? lastVersion.asyncExchangeProperties
            : undefined,
        }),
        asyncExchangeCallbackInterface: clonedAsyncExchangeCallbackInterface,
      };

      const upgradedEService: EService = {
        ...eservice.data,
        descriptors: [...eservice.data.descriptors, newDescriptor],
      };

      await repository.createEvent(
        toCreateEventEServiceDescriptorAdded(
          upgradedEService,
          eservice.metadata.version,
          newDescriptor.id,
          correlationId
        )
      );

      return newDescriptor;
    },
    async createEServiceInstanceFromTemplate(
      templateId: EServiceTemplateId,
      seed: catalogApi.InstanceEServiceSeed,
      ctx: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      ctx.logger.info(`Creating EService from template ${templateId}`);

      const template =
        await readModelService.getEServiceTemplateById(templateId);

      if (!template) {
        throw eServiceTemplateNotFound(templateId);
      }

      const publishedVersion = template.versions.find(
        (version) => version.state === eserviceTemplateVersionState.published
      );

      if (!publishedVersion) {
        throw eServiceTemplateWithoutPublishedVersion(templateId);
      }

      const riskAnalysis = await match(template)
        .with({ mode: eserviceMode.receive }, (template) =>
          extractEServiceRiskAnalysisFromTemplate(
            template,
            ctx.authData.organizationId,
            readModelService
          )
        )
        .with({ mode: eserviceMode.deliver }, () => Promise.resolve([]))
        .exhaustive();

      const parsedInstanceLabel = parseEServiceInstanceLabel(
        seed.instanceLabel
      );
      const instanceName = buildEServiceInstanceName({
        templateName: template.name,
        instanceLabel: parsedInstanceLabel,
      });

      const instanceAsyncExchange =
        template.mode === eserviceMode.receive
          ? undefined
          : template.asyncExchange;

      await assertEServiceNameAvailableForProducer(
        instanceName,
        ctx.authData.organizationId,
        readModelService
      );

      if (template.personalData === undefined) {
        throw eServiceTemplateWithoutPersonalDataFlag(
          template.id,
          publishedVersion.id
        );
      }

      if (
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        template.asyncExchange === true &&
        !publishedVersion.asyncExchangeProperties
      ) {
        throw templateVersionMissingAsyncExchangeProperties(
          template.id,
          publishedVersion.id
        );
      }

      const { eService: createdEService, events } = await innerCreateEService(
        {
          seed: {
            name: instanceName,
            description: template.description,
            technology: technologyToApiTechnology(template.technology),
            mode: eServiceModeToApiEServiceMode(template.mode),
            descriptor: {
              description: publishedVersion.description,
              audience: [],
              voucherLifespan: publishedVersion.voucherLifespan,
              dailyCallsPerConsumer:
                publishedVersion.dailyCallsPerConsumer ??
                DEFAULT_DAILY_CALLS_PER_CONSUMER,
              dailyCallsTotal:
                publishedVersion.dailyCallsTotal ?? DEFAULT_DAILY_CALLS_TOTAL,
              agreementApprovalPolicy:
                agreementApprovalPolicyToApiAgreementApprovalPolicy(
                  publishedVersion.agreementApprovalPolicy
                ),
            },
            isSignalHubEnabled:
              seed.isSignalHubEnabled ?? template.isSignalHubEnabled,
            isConsumerDelegable: seed.isConsumerDelegable ?? false,
            isClientAccessDelegable: seed.isClientAccessDelegable ?? false,
            personalData: template.personalData,
            ...(isFeatureFlagEnabled(config, "featureFlagAsyncExchange")
              ? { asyncExchange: instanceAsyncExchange }
              : {}),
          },
          template: {
            id: template.id,
            versionId: publishedVersion.id,
            attributes: publishedVersion.attributes,
            riskAnalysis,
            asyncExchangeProperties:
              isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
              template.asyncExchange === true &&
              publishedVersion.asyncExchangeProperties
                ? {
                    ...publishedVersion.asyncExchangeProperties,
                    responseTime:
                      seed.asyncExchangeProperties?.responseTime ??
                      publishedVersion.asyncExchangeProperties.responseTime,
                    resourceAvailableTime:
                      seed.asyncExchangeProperties?.resourceAvailableTime ??
                      publishedVersion.asyncExchangeProperties
                        .resourceAvailableTime,
                    maxResultSet:
                      seed.asyncExchangeProperties?.maxResultSet ??
                      publishedVersion.asyncExchangeProperties.maxResultSet,
                  }
                : undefined,
          },
          instanceLabel: parsedInstanceLabel,
        },
        readModelService,
        ctx
      );

      await assertPersonalDataAllowed(
        [{ fieldId: "instanceLabel", text: parsedInstanceLabel }],
        { personalDataPrevention, config },
        ctx
      );

      const docEvents = [];
      // eslint-disable-next-line functional/no-let
      let lastEService = createdEService;
      for (const [index, doc] of publishedVersion.docs.entries()) {
        const clonedDocumentId = generateId<EServiceDocumentId>();
        const clonedDocumentPath = await fileManager.copy(
          config.s3Bucket,
          doc.path,
          config.eserviceDocumentsPath,
          clonedDocumentId,
          doc.name,
          ctx.logger
        );
        const { eService, event } = await innerAddDocumentToEserviceEvent(
          { data: lastEService, metadata: { version: index + 1 } },
          createdEService.descriptors[0].id,
          {
            documentId: clonedDocumentId,
            kind: "DOCUMENT",
            prettyName: doc.prettyName,
            filePath: clonedDocumentPath,
            fileName: doc.name,
            contentType: doc.contentType,
            checksum: doc.checksum,
            serverUrls: [], // not used in case of kind == "DOCUMENT"
          },
          ctx
        );
        // eslint-disable-next-line functional/immutable-data
        docEvents.push(event);
        lastEService = eService;
      }

      if (
        publishedVersion.asyncExchangeCallbackInterface &&
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange")
      ) {
        const callbackDoc = publishedVersion.asyncExchangeCallbackInterface;
        const clonedCallbackDocId = generateId<EServiceDocumentId>();
        const clonedCallbackDocPath = await fileManager.copy(
          config.s3Bucket,
          callbackDoc.path,
          config.eserviceDocumentsPath,
          clonedCallbackDocId,
          callbackDoc.name,
          ctx.logger
        );
        const { eService, event } = await innerAddDocumentToEserviceEvent(
          {
            data: lastEService,
            metadata: { version: docEvents.length + 1 },
          },
          createdEService.descriptors[0].id,
          {
            documentId: clonedCallbackDocId,
            kind: "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
            prettyName: callbackDoc.prettyName,
            filePath: clonedCallbackDocPath,
            fileName: callbackDoc.name,
            contentType: callbackDoc.contentType,
            checksum: callbackDoc.checksum,
            serverUrls: [],
          },
          ctx
        );
        // eslint-disable-next-line functional/immutable-data
        docEvents.push(event);
        lastEService = eService;
      }

      await repository.createEvents([...events, ...docEvents]);

      return lastEService;
    },
    async addEServiceTemplateInstanceInterface(
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      interfaceTechnology: Technology,
      eserviceInstanceInterfaceData:
        | catalogApi.TemplateInstanceInterfaceRESTSeed
        | catalogApi.TemplateInstanceInterfaceSOAPSeed,
      ctx: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      const { logger, authData } = ctx;
      logger.info(
        `Adding interface to EService template instance ${eServiceId} with descriptor ${descriptorId}`
      );

      const eserviceWithMetadata = await retrieveEService(
        eServiceId,
        readModelService
      );

      const eservice = eserviceWithMetadata.data;
      const descriptor = retrieveDescriptor(descriptorId, eserviceWithMetadata);
      assertIsDraftDescriptor(descriptor);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.producerId,
        eservice.id,
        authData,
        readModelService
      );

      const { eserviceTemplateId, eserviceTemplateVersionId } =
        getTemplateDataFromEservice(eservice, descriptor);

      const eserviceTemplate = await retrieveEServiceTemplate(
        eserviceTemplateId,
        readModelService
      );

      if (eserviceTemplate.technology !== interfaceTechnology) {
        throw eserviceTemplateInterfaceTechnologyMismatch(
          eserviceTemplate.id,
          eserviceTemplate.technology,
          interfaceTechnology
        );
      }

      const contactDataRestApi = match(eserviceInstanceInterfaceData)
        .with({ contactEmail: P.string, contactName: P.string }, (data) => data)
        .otherwise(() => undefined);

      const eserviceTemplateVersion = eserviceTemplate.versions.find(
        (v) => v.id === eserviceTemplateVersionId
      );
      const templateInterface = eserviceTemplateVersion?.interface;
      if (!templateInterface) {
        throw eserviceTemplateInterfaceNotFound(
          eserviceTemplateId,
          eserviceTemplateVersionId
        );
      }

      const { eService: updatedEService, event: addDocumentEvent } =
        await createOpenApiInterfaceByTemplate(
          eserviceWithMetadata,
          descriptor.id,
          templateInterface,
          eserviceInstanceInterfaceData.serverUrls,
          contactDataRestApi,
          config.eserviceTemplateDocumentsContainer,
          fileManager,
          ctx
        );

      await repository.createEvent(addDocumentEvent);

      return updatedEService;
    },
    async createTemplateInstanceDescriptor(
      eserviceId: EServiceId,
      eserviceInstanceDescriptorSeed: catalogApi.EServiceInstanceDescriptorSeed,
      ctx: WithLogger<AppContext<UIAuthData>>
    ): Promise<Descriptor> {
      ctx.logger.info(
        `Creating Instance Descriptor for EService ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        ctx.authData,
        readModelService
      );

      assertHasNoDraftOrWaitingForApprovalDescriptor(eservice.data);
      assertEServiceIsTemplateInstance(eservice.data);

      const template = await retrieveEServiceTemplate(
        eservice.data.templateId,
        readModelService
      );

      const latestDescriptor = getLatestDescriptor(eservice.data);

      const templateVersion = template.versions.find(
        (v) => v.id === latestDescriptor.templateVersionRef?.id
      );

      if (!templateVersion) {
        throw descriptorTemplateVersionNotFound(
          latestDescriptor.id,
          eservice.data.id,
          template.id
        );
      }

      const agreementApprovalPolicySeed =
        eserviceInstanceDescriptorSeed.agreementApprovalPolicy
          ? apiAgreementApprovalPolicyToAgreementApprovalPolicy(
              eserviceInstanceDescriptorSeed.agreementApprovalPolicy
            )
          : undefined;

      assertConsistentDailyCalls(eserviceInstanceDescriptorSeed);

      const asyncExchangeEnabled =
        isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
        eservice.data.asyncExchange === true;

      const asyncExchangeProperties =
        asyncExchangeEnabled && templateVersion.asyncExchangeProperties
          ? {
              ...templateVersion.asyncExchangeProperties,
              responseTime:
                latestDescriptor.asyncExchangeProperties?.responseTime ??
                templateVersion.asyncExchangeProperties.responseTime,
              resourceAvailableTime:
                latestDescriptor.asyncExchangeProperties
                  ?.resourceAvailableTime ??
                templateVersion.asyncExchangeProperties.resourceAvailableTime,
              maxResultSet:
                latestDescriptor.asyncExchangeProperties?.maxResultSet ??
                templateVersion.asyncExchangeProperties.maxResultSet,
            }
          : undefined;

      const clonedAsyncExchangeCallbackInterface =
        asyncExchangeEnabled && templateVersion.asyncExchangeCallbackInterface
          ? await cloneDocumentWithNewId(
              templateVersion.asyncExchangeCallbackInterface,
              fileManager,
              ctx.logger
            )
          : undefined;

      const newDescriptor: Descriptor = {
        ...createNextDescriptor(eservice.data, {
          description: templateVersion.description,
          voucherLifespan: templateVersion.voucherLifespan,
          audience: eserviceInstanceDescriptorSeed.audience,
          dailyCallsPerConsumer:
            eserviceInstanceDescriptorSeed.dailyCallsPerConsumer,
          dailyCallsTotal: eserviceInstanceDescriptorSeed.dailyCallsTotal,
          agreementApprovalPolicy:
            agreementApprovalPolicySeed ??
            templateVersion.agreementApprovalPolicy ??
            agreementApprovalPolicy.automatic,
          docs: [],
          attributes: templateVersion.attributes,
          templateVersionId: templateVersion.id,
          asyncExchangeProperties,
        }),
        asyncExchangeCallbackInterface: clonedAsyncExchangeCallbackInterface,
      };

      const eserviceVersion = eservice.metadata.version;

      const updatedEservice: EService = {
        ...eservice.data,
        descriptors: [...eservice.data.descriptors, newDescriptor],
      };

      const descriptorCreationEvent = toCreateEventEServiceDescriptorAdded(
        updatedEservice,
        eserviceVersion,
        newDescriptor.id,
        ctx.correlationId
      );

      const { updatedDescriptor, events } = await templateVersion.docs.reduce(
        async (accPromise, doc, index) => {
          const acc = await accPromise;

          const clonedDocumentId = generateId<EServiceDocumentId>();
          const clonedDocumentPath = await fileManager.copy(
            config.s3Bucket,
            doc.path,
            config.eserviceDocumentsPath,
            clonedDocumentId,
            doc.name,
            ctx.logger
          );

          const { eService, descriptor, event } =
            await innerAddDocumentToEserviceEvent(
              { data: acc.lastEService, metadata: { version: index + 1 } },
              acc.updatedDescriptor.id,
              {
                documentId: clonedDocumentId,
                kind: "DOCUMENT",
                prettyName: doc.prettyName,
                filePath: clonedDocumentPath,
                fileName: doc.name,
                contentType: doc.contentType,
                checksum: doc.checksum,
                serverUrls: [],
              },
              ctx
            );

          return {
            lastEService: eService,
            updatedDescriptor: descriptor,
            events: [...acc.events, event],
          };
        },
        Promise.resolve({
          lastEService: updatedEservice,
          updatedDescriptor: newDescriptor,
          events: [descriptorCreationEvent],
        })
      );

      await repository.createEvents(events);

      return updatedDescriptor;
    },
    async updateEServicePersonalDataFlagAfterPublication(
      eserviceId: EServiceId,
      personalData: boolean,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Setting personalData flag for E-Service ${eserviceId} to ${personalData}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceNotTemplateInstance(eserviceId, eservice.data.templateId);

      assertEServiceUpdatableAfterPublish(eservice.data);

      if (eservice.data.personalData !== undefined) {
        throw eservicePersonalDataFlagCanOnlyBeSetOnce(eserviceId);
      }

      const updatedEservice: EService = {
        ...eservice.data,
        personalData,
      };

      const event =
        toCreateEventEServicePersonalDataFlagUpdatedAfterPublication(
          eservice.metadata.version,
          updatedEservice,
          correlationId
        );

      const createdEvent = await repository.createEvent(event);

      return {
        data: updatedEservice,
        metadata: {
          version: createdEvent.newVersion,
        },
      };
    },
    async updateEServiceInstanceLabelAfterPublication(
      eserviceId: EServiceId,
      instanceLabel: string | undefined,
      { authData, correlationId, logger }: WithLogger<AppContext<UIAuthData>>
    ): Promise<EService> {
      logger.info(`Updating instance label for E-Service ${eserviceId}`);

      validateNoHyperlinksSafe(instanceLabel);

      const eservice = await retrieveEService(eserviceId, readModelService);

      await assertRequesterIsDelegateProducerOrProducer(
        eservice.data.producerId,
        eservice.data.id,
        authData,
        readModelService
      );

      assertEServiceIsTemplateInstance(eservice.data);

      const template = await retrieveEServiceTemplate(
        eservice.data.templateId,
        readModelService
      );

      assertEServiceUpdatableAfterPublish(eservice.data);

      const parsedInstanceLabel = parseEServiceInstanceLabel(instanceLabel);
      const updatedInstanceName = buildEServiceInstanceName({
        templateName: template.name,
        instanceLabel: parsedInstanceLabel,
      });

      if (updatedInstanceName !== eservice.data.name) {
        await assertEServiceNameAvailableForProducer(
          updatedInstanceName,
          eservice.data.producerId,
          readModelService
        );
      }

      const updatedEservice: EService = {
        ...eservice.data,
        name: updatedInstanceName,
        instanceLabel: parsedInstanceLabel,
      };

      await assertPersonalDataAllowed(
        [
          {
            fieldId: "instanceLabel",
            text:
              parsedInstanceLabel !== eservice.data.instanceLabel
                ? parsedInstanceLabel
                : undefined,
          },
        ],
        { personalDataPrevention, config },
        { correlationId, logger }
      );

      const event = toCreateEventEServiceInstanceLabelUpdated(
        eservice.metadata.version,
        updatedEservice,
        correlationId
      );

      await repository.createEvent(event);

      return updatedEservice;
    },
    async cancelEServiceDescriptorArchiving(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(
        `Cancel archiving schedule for EService ${eserviceId} Descriptor ${descriptorId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);
      const descriptor = retrieveDescriptor(descriptorId, eservice);
      const latestDescriptor = getLatestDescriptor(eservice.data);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      assertDescriptorArchivingIsNotEserviceScoped(descriptor);

      assertDescriptorCancelArchivable(descriptor, latestDescriptor);

      const updatedDescriptor =
        latestDescriptor.archivingSchedule?.scope === archivingScope.eservice
          ? {
              ...descriptor,
              archivingSchedule: latestDescriptor.archivingSchedule,
            }
          : updateDescriptorState(
              { ...descriptor, archivingSchedule: undefined },
              descriptor.state === descriptorState.archivingSuspended
                ? descriptorState.suspended
                : descriptorState.deprecated
            );

      const updatedEService = replaceDescriptor(
        eservice.data,
        updatedDescriptor
      );

      const event = toCreateEventEServiceDescriptorArchivingCanceled(
        eservice.metadata.version,
        updatedEService,
        descriptorId,
        correlationId
      );

      const createdEvent = await repository.createEvent(event);
      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },
    async cancelEServiceArchiving(
      eserviceId: EServiceId,
      {
        authData,
        correlationId,
        logger,
      }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
    ): Promise<WithMetadata<EService>> {
      logger.info(`Canceling archiving for EService ${eserviceId}`);

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertRequesterIsProducer(eservice.data.producerId, authData);

      assertEServiceIsInArchiving(eservice.data);

      const latestDescriptor = getLatestDescriptor(eservice.data);

      const updatedDescriptors = eservice.data.descriptors.map((descriptor) => {
        if (
          descriptor.archivingSchedule?.scope === archivingScope.descriptor ||
          descriptor.state === descriptorState.archived
        ) {
          return descriptor;
        }

        const isLatest = descriptor.id === latestDescriptor.id;

        const newState: DescriptorState =
          descriptor.state === descriptorState.archivingSuspended
            ? descriptorState.suspended
            : isLatest
              ? descriptorState.published
              : descriptorState.deprecated;

        return updateDescriptorState(
          { ...descriptor, archivingSchedule: undefined },
          newState
        );
      });

      const updatedEService: EService = {
        ...eservice.data,
        descriptors: updatedDescriptors,
        archivingReason: undefined,
      };

      const event = toCreateEventEServiceArchivingCanceled(
        eservice.metadata.version,
        updatedEService,
        correlationId
      );

      const createdEvent = await repository.createEvent(event);
      return {
        data: updatedEService,
        metadata: { version: createdEvent.newVersion },
      };
    },

    async maintenanceResetEServicePersonalDataFlag(
      eserviceId: EServiceId,
      currentVersion: number,
      reason: string,
      { logger, correlationId }: WithLogger<AppContext<MaintenanceAuthData>>
    ): Promise<void> {
      logger.info(
        `Maintenance reset personalData flag for E-Service ${eserviceId}`
      );

      const eservice = await retrieveEService(eserviceId, readModelService);

      assertIsNotDraftEservice(eservice.data);

      const updatedEservice: EService = {
        ...eservice.data,
        personalData: undefined,
      };

      await repository.createEvent(
        toCreateEventMaintenanceEServicePersonalDataFlagReset(
          currentVersion,
          updatedEservice,
          reason,
          correlationId
        )
      );
    },
  };
}

async function processEserviceArchiving(
  requestDate: Date,
  eservice: EService,
  body: catalogApi.EServiceArchivingSeed
): Promise<{ eservice: EService; documentPathsToDelete: string[] }> {
  const draftOrWaiting = eservice.descriptors.find(
    (d) =>
      d.state === descriptorState.draft ||
      d.state === descriptorState.waitingForApproval
  );

  const eserviceAfterCleanup = draftOrWaiting
    ? removeDescriptor(eservice, draftOrWaiting)
    : eservice;

  const descriptors = await Promise.all(
    eserviceAfterCleanup.descriptors.map((descriptor) =>
      match(descriptor.state)
        .with(
          descriptorState.archived,
          descriptorState.archivingSuspended,
          descriptorState.archiving,
          () => descriptor
        )
        .with(descriptorState.published, descriptorState.deprecated, () =>
          processDescriptorArchiving(
            descriptor,
            descriptorState.archiving,
            body.gracePeriodDays,
            archivingScope.eservice,
            requestDate
          )
        )
        .with(descriptorState.suspended, () =>
          processDescriptorArchiving(
            descriptor,
            descriptorState.archivingSuspended,
            body.gracePeriodDays,
            archivingScope.eservice,
            requestDate
          )
        )
        .with(descriptorState.draft, descriptorState.waitingForApproval, () => {
          throw notValidDescriptorState(descriptor.id, descriptor.state);
        })
        .exhaustive()
    )
  );

  return {
    eservice: {
      ...eservice,
      archivingReason: body.archivingReason,
      descriptors,
    },
    documentPathsToDelete: draftOrWaiting
      ? getDescriptorDocumentPaths(draftOrWaiting)
      : [],
  };
}

function removeDescriptor(
  eservice: EService,
  descriptor: Descriptor
): EService {
  return {
    ...eservice,
    descriptors: eservice.descriptors.filter(
      (d: Descriptor) => d.id !== descriptor.id
    ),
  };
}

async function processDescriptorArchiving(
  descriptor: Descriptor,
  newState: DescriptorState,
  gracePeriodDays: GracePeriodDays,
  scope: ArchivingScope = archivingScope.descriptor,
  requestDate: Date = new Date()
): Promise<Descriptor> {
  const archivingSchedule = {
    ...calculateArchivableOn(requestDate, gracePeriodDays),
    scope,
    gracePeriodDays,
  };

  return updateDescriptorState({ ...descriptor, archivingSchedule }, newState);
}

async function createOpenApiInterfaceByTemplate(
  eserviceWithMetadata: WithMetadata<EService>,
  descriptorId: DescriptorId,
  eserviceTemplateInterface: Document,
  serverUrls: Array<{ url: string; description?: string }>,
  eserviceInstanceInterfaceRestData:
    | {
        contactEmail: string;
        contactName: string;
        contactUrl?: string;
        termsAndConditionsUrl?: string;
      }
    | undefined,
  bucket: string,
  fileManager: FileManager,
  ctx: WithLogger<AppContext<UIAuthData>>
): Promise<{ eService: EService; event: CreateEvent<EServiceEvent> }> {
  const eservice = eserviceWithMetadata.data;
  const interfaceTemplate = await fileManager.get(
    bucket,
    eserviceTemplateInterface.path,
    ctx.logger
  );

  if (serverUrls.length < 1) {
    throw eserviceInterfaceDataNotValid();
  }

  const documentId = unsafeBrandId<EServiceDocumentId>(randomUUID());
  const newInterfaceFile = await interpolateTemplateApiSpec(
    eservice,
    Buffer.from(interfaceTemplate).toString(),
    eserviceTemplateInterface,
    serverUrls,
    eserviceInstanceInterfaceRestData
  );

  return await verifyAndCreateDocument(
    fileManager,
    { id: eservice.id, isEserviceTemplate: true },
    eservice.technology,
    "INTERFACE",
    newInterfaceFile,
    documentId,
    config.eserviceTemplateDocumentsContainer,
    config.eserviceDocumentsPath,
    eserviceTemplateInterface.prettyName,
    async (
      documentId,
      fileName,
      filePath,
      prettyName,
      kind,
      extractedServerUrls,
      contentType,
      checksum
    ) =>
      await innerAddDocumentToEserviceEvent(
        eserviceWithMetadata,
        descriptorId,
        {
          documentId,
          kind,
          prettyName,
          filePath,
          fileName,
          contentType,
          checksum,
          serverUrls: extractedServerUrls,
          serverUrlsDescriptions: extractedServerUrls.map(
            (_, index) => serverUrls[index]?.description ?? ""
          ),
          interfaceTemplateMetadata: eserviceInstanceInterfaceRestData,
        },
        ctx
      ),
    {
      maxFileSizeBytes: config.maxFileSizeBytes,
      maxInterfaceFileSizeBytes: config.maxInterfaceFileSizeBytes,
    },
    ctx.logger
  );
}

async function applyVisibilityToEService(
  eservice: EService,
  authData: UIAuthData | M2MAuthData | M2MAdminAuthData | InternalAuthData,
  readModelService: ReadModelServiceSQL
): Promise<EService> {
  if (authData.systemRole === authRole.INTERNAL_ROLE) {
    return eservice;
  }

  if (hasRoleToAccessInactiveDescriptors(authData)) {
    /* Inactive descriptors are visible only if both conditions are met:
       1) The request is made with a role that can access inactive descriptors.
          (see the condition above)
       2) The request originates from the producer tenant or a delegate producer tenant.
          (see the following code)
    */
    if (authData.organizationId === eservice.producerId) {
      return eservice;
    }

    const producerDelegation = await readModelService.getLatestDelegation({
      eserviceId: eservice.id,
      states: [delegationState.active, delegationState.waitingForApproval],
      kind: delegationKind.delegatedProducer,
    });

    if (authData.organizationId === producerDelegation?.delegateId) {
      return eservice;
    }
  }

  /* If the conditions above are not met:
    - we filter out the draft descriptors and remove all delegated archiving requests.
    - we throw a not found error if there are no active descriptors
  */
  const hasActiveDescriptors = eservice.descriptors.some(isActiveDescriptor);
  if (hasActiveDescriptors) {
    return {
      ...eservice,
      descriptors: eservice.descriptors
        .filter(isActiveDescriptor)
        .map((descriptor) => ({
          ...descriptor,
          delegatedArchivingRequest: undefined,
        })),
      delegatedArchivingRequest: undefined,
    };
  }

  throw eServiceNotFound(eservice.id);
}

const getDescriptorDocumentPaths = (descriptor: Descriptor): string[] =>
  [
    descriptor.interface,
    descriptor.asyncExchangeCallbackInterface,
    ...descriptor.docs,
  ].flatMap((document) => (document ? [document.path] : []));

const processDescriptorPublication = async (
  eservice: EService,
  descriptor: Descriptor,
  readModelService: ReadModelServiceSQL,
  logger: Logger
): Promise<EService> => {
  const currentActiveDescriptor = getPreviousDescriptorByStates(
    eservice,
    descriptor.version,
    [
      descriptorState.published,
      descriptorState.suspended, // The last active descriptor could be suspended
    ]
  );

  const publishedDescriptor = updateDescriptorState(
    descriptor,
    descriptorState.published
  );

  const eserviceWithPublishedDescriptor = replaceDescriptor(
    eservice,
    publishedDescriptor
  );

  if (!currentActiveDescriptor) {
    return eserviceWithPublishedDescriptor;
  }

  const hasAgreements =
    (
      await readModelService.listAgreements({
        eservicesIds: [eservice.id],
        consumersIds: [],
        producersIds: [],
        states: [agreementState.active, agreementState.suspended],
        limit: 1,
        descriptorId: currentActiveDescriptor.id,
      })
    ).length > 0;

  if (
    currentActiveDescriptor.state === descriptorState.suspended &&
    hasAgreements
  ) {
    // The previous active descriptor state was suspended, no state change is needed
    return eserviceWithPublishedDescriptor;
  }

  return replaceDescriptor(
    eserviceWithPublishedDescriptor,
    hasAgreements
      ? deprecateDescriptor(eservice.id, currentActiveDescriptor, logger)
      : archiveDescriptorLogic(eservice.id, currentActiveDescriptor, logger)
  );
};

function deletePendingDescriptorArchivingRequests(
  descriptor: Descriptor
): Descriptor {
  const filtered = descriptor.delegatedArchivingRequest?.filter(
    (request) => request.acceptedAt || request.rejectedAt
  );

  return {
    ...descriptor,
    delegatedArchivingRequest:
      filtered && filtered.length > 0 ? filtered : undefined,
  };
}

/**
 * Retains the existing `dailyCallsPerConsumer` value on certified attributes.
 * Used with template instances. This ensures that when a template updates and
 * propagates its attributes to its instances, any custom differentiated
 * threshold configured on the instance is preserved instead of being cleared.
 */
function retainCurrentCertifiedDailyCalls(
  incomingAttributes: EserviceAttributes,
  currentAttributes: EserviceAttributes
): EserviceAttributes {
  function isMatchingCertifiedGroup(
    incomingGroup: EServiceCertifiedAttribute[],
    currentGroup: EServiceCertifiedAttribute[]
  ): boolean {
    return currentGroup.every((currentAttribute) =>
      incomingGroup.some(
        (incomingAttribute) => incomingAttribute.id === currentAttribute.id
      )
    );
  }

  function findMatchingCertifiedGroup(
    incomingGroup: EServiceCertifiedAttribute[],
    currentGroups: EServiceCertifiedAttribute[][],
    usedCurrentGroupIndexes: Set<number>
  ): EServiceCertifiedAttribute[] | undefined {
    for (const [groupIndex, currentGroup] of currentGroups.entries()) {
      if (usedCurrentGroupIndexes.has(groupIndex)) {
        continue;
      }

      if (!isMatchingCertifiedGroup(incomingGroup, currentGroup)) {
        continue;
      }

      usedCurrentGroupIndexes.add(groupIndex);
      return currentGroup;
    }

    return undefined;
  }

  function findCurrentCertifiedAttribute(
    incomingAttribute: EServiceCertifiedAttribute,
    currentGroup: EServiceCertifiedAttribute[] | undefined
  ): EServiceCertifiedAttribute | undefined {
    return currentGroup?.find(
      (currentAttribute) => currentAttribute.id === incomingAttribute.id
    );
  }

  function retainCurrentDailyCallsPerConsumer(
    incomingAttribute: EServiceCertifiedAttribute,
    currentAttribute: EServiceCertifiedAttribute | undefined
  ): EServiceCertifiedAttribute {
    const currentDailyCalls =
      currentAttribute && "dailyCallsPerConsumer" in currentAttribute
        ? currentAttribute.dailyCallsPerConsumer
        : undefined;

    if (currentDailyCalls === undefined) {
      return incomingAttribute;
    }

    return {
      ...incomingAttribute,
      dailyCallsPerConsumer: currentDailyCalls,
    };
  }

  function retainCurrentDailyCallsInCertifiedGroup(
    incomingGroup: EServiceCertifiedAttribute[],
    currentGroup: EServiceCertifiedAttribute[] | undefined
  ): EServiceCertifiedAttribute[] {
    return incomingGroup.map((incomingAttribute) => {
      const currentAttribute = findCurrentCertifiedAttribute(
        incomingAttribute,
        currentGroup
      );

      return retainCurrentDailyCallsPerConsumer(
        incomingAttribute,
        currentAttribute
      );
    });
  }

  const usedCurrentGroupIndexes = new Set<number>();
  const updatedCertifiedAttributes = incomingAttributes.certified.map(
    (incomingGroup) => {
      const currentGroup = findMatchingCertifiedGroup(
        incomingGroup,
        currentAttributes.certified,
        usedCurrentGroupIndexes
      );

      return retainCurrentDailyCallsInCertifiedGroup(
        incomingGroup,
        currentGroup
      );
    }
  );

  return {
    certified: updatedCertifiedAttributes,
    declared: incomingAttributes.declared,
    verified: incomingAttributes.verified,
  };
}

function updateEServiceDescriptorAttributeInAdd(
  eserviceId: EServiceId,
  descriptor: Descriptor,
  seed: catalogApi.AttributesSeed
): AttributeId[] {
  /**
   * In order for the descriptor attributes to be updatable,
   * each attribute group contained in the seed must be a superset
   * of the corresponding attribute group in the descriptor,
   * meaning that each attribute group in the seed must contain all the attributes
   * of his corresponding group in the descriptor, plus, optionally, some ones.
   */
  function validateAndRetrieveNewAttributes(
    attributesDescriptor: EServiceAttribute[][],
    attributesSeed: catalogApi.Attribute[][]
  ): string[] {
    // If the seed has a different number of attribute groups than the descriptor, it's invalid
    if (attributesDescriptor.length !== attributesSeed.length) {
      throw inconsistentAttributesSeedGroupsCount(eserviceId, descriptor.id);
    }

    return attributesDescriptor.flatMap((attributeGroup) => {
      // Get the seed group that is a superset of the descriptor group
      const supersetSeed = attributesSeed.find((seedGroup) =>
        attributeGroup.every((descriptorAttribute) =>
          seedGroup.some(
            (seedAttribute) => descriptorAttribute.id === seedAttribute.id
          )
        )
      );

      if (!supersetSeed) {
        throw descriptorAttributeGroupSupersetMissingInAttributesSeed(
          eserviceId,
          descriptor.id
        );
      }

      // Return only the new attributes
      return supersetSeed
        .filter(
          (seedAttribute) =>
            !attributeGroup.some((att) => att.id === seedAttribute.id)
        )
        .flatMap((seedAttribute) => seedAttribute.id);
    });
  }

  const certifiedAttributes = validateAndRetrieveNewAttributes(
    descriptor.attributes.certified,
    seed.certified
  );

  const verifiedAttributes = validateAndRetrieveNewAttributes(
    descriptor.attributes.verified,
    seed.verified
  );

  const declaredAttributes = validateAndRetrieveNewAttributes(
    descriptor.attributes.declared,
    seed.declared
  );

  return [
    ...certifiedAttributes,
    ...verifiedAttributes,
    ...declaredAttributes,
  ].map(unsafeBrandId<AttributeId>);
}

function hasCertifiedAttributeConfigurationChanged(
  eserviceId: EServiceId,
  descriptor: Descriptor,
  seed: catalogApi.AttributesSeed
): boolean {
  return descriptor.attributes.certified.some((descriptorAttributesGroup) => {
    const seedAttrGroup = seed.certified.find((seedGroup) =>
      descriptorAttributesGroup.every((descriptorAttribute) =>
        seedGroup.some(
          (seedAttribute) => seedAttribute.id === descriptorAttribute.id
        )
      )
    );

    if (seedAttrGroup === undefined) {
      throw certifiedAttributeGroupNotFoundInSeed(eserviceId, descriptor.id);
    }

    return descriptorAttributesGroup.some((descriptorAttribute) => {
      const seedAttribute = seedAttrGroup.find(
        (attribute) => attribute.id === descriptorAttribute.id
      );

      const descriptorDiscreteConfig =
        getEServiceAttributeDiscreteConfig(descriptorAttribute);
      return (
        seedAttribute?.dailyCallsPerConsumer !==
          descriptorAttribute.dailyCallsPerConsumer ||
        seedAttribute?.discreteConfig?.threshold !==
          descriptorDiscreteConfig?.threshold ||
        seedAttribute?.discreteConfig?.comparator !==
          descriptorDiscreteConfig?.comparator
      );
    });
  });
}

function evaluateTemplateVersionRef(
  descriptor: Descriptor,
  documentSeed: catalogApi.CreateEServiceDescriptorDocumentSeed
): Descriptor["templateVersionRef"] {
  if (
    documentSeed.kind !== "INTERFACE" ||
    !descriptor.templateVersionRef ||
    !documentSeed.interfaceTemplateMetadata
  ) {
    return descriptor.templateVersionRef;
  }

  const { contactEmail, contactName, contactUrl, termsAndConditionsUrl } =
    documentSeed.interfaceTemplateMetadata;

  return {
    id: descriptor.templateVersionRef.id,
    interfaceMetadata: {
      contactEmail,
      contactName,
      contactUrl,
      termsAndConditionsUrl,
    },
  };
}

async function extractEServiceRiskAnalysisFromTemplate(
  template: EServiceTemplate & { mode: typeof eserviceMode.receive },
  requester: TenantId,
  readModelService: ReadModelServiceSQL
): Promise<RiskAnalysis[]> {
  const tenant = await retrieveTenant(requester, readModelService);

  assertTenantKindExists(tenant);

  const riskAnalysis: RiskAnalysis[] = template.riskAnalysis
    .filter((r) =>
      match(tenant.kind)
        .with(
          tenantKind.PA,
          () => r.riskAnalysisForm.tenantKind === tenantKind.PA
        )
        .with(
          tenantKind.GSP,
          tenantKind.PRIVATE,
          tenantKind.SCP,
          () =>
            r.riskAnalysisForm.tenantKind === tenantKind.GSP ||
            r.riskAnalysisForm.tenantKind === tenantKind.PRIVATE ||
            r.riskAnalysisForm.tenantKind === tenantKind.SCP
          /**
           * For now, GSP, PRIVATE, and SCP tenants share the same risk analysis.
           * This may change in the future.
           */
        )
        .exhaustive()
    )
    .map(
      (r) =>
        ({
          id: r.id,
          createdAt: r.createdAt,
          name: r.name,
          riskAnalysisForm: r.riskAnalysisForm,
        }) satisfies RiskAnalysis
    );

  if (riskAnalysis.length === 0) {
    throw templateMissingRequiredRiskAnalysis(
      template.id,
      tenant.id,
      tenant.kind
    );
  }

  return riskAnalysis;
}

async function validateNewEserviceDescriptionAndName(
  eservice: EService,
  {
    name,
    description,
  }: Pick<catalogApi.PatchUpdateEServiceSeed, "name" | "description">,
  readModelService: ReadModelServiceSQL
) {
  validateNoHyperlinksSafe(name);
  validateNoHyperlinksSafe(description);

  if (name !== undefined && name !== eservice.name) {
    await assertEServiceNameAvailableForProducer(
      name,
      eservice.producerId,
      readModelService
    );
    await assertEServiceNameNotConflictingWithTemplate(name, readModelService);
  }
}

function getEServiceInterfacePathsOnTechnologyChange(
  eservice: EService,
  updatedEService: EService
): string[] {
  if (updatedEService.technology === eservice.technology) {
    return [];
  }
  return eservice.descriptors.flatMap((descriptor) =>
    [descriptor.interface, descriptor.asyncExchangeCallbackInterface].flatMap(
      (document) => (document ? [document.path] : [])
    )
  );
}

async function updateDraftEService(
  eserviceId: EServiceId,
  typeAndSeed: { type: "put"; seed: catalogApi.UpdateEServiceSeed },
  personalDataPrevention: PersonalDataPrevention,
  readModelService: ReadModelServiceSQL,
  fileManager: FileManager,
  repository: ReturnType<typeof eventRepository<EServiceEvent>>,
  { authData, logger, correlationId }: WithLogger<AppContext<UIAuthData>>
): Promise<WithMetadata<EService>> {
  const eservice = await retrieveEService(eserviceId, readModelService);
  await assertRequesterIsDelegateProducerOrProducer(
    eservice.data.producerId,
    eservice.data.id,
    authData,
    readModelService
  );
  assertEServiceNotTemplateInstance(eservice.data.id, eservice.data.templateId);
  assertIsDraftEservice(eservice.data);

  await validateNewEserviceDescriptionAndName(
    eservice.data,
    typeAndSeed.seed,
    readModelService
  );

  const updatedEService = prepareDraftEServiceUpdate(
    eservice.data,
    typeAndSeed
  );

  await assertPersonalDataAllowed(
    [
      { fieldId: "name", text: typeAndSeed.seed.name },
      { fieldId: "description", text: typeAndSeed.seed.description },
    ],
    { personalDataPrevention, config },
    { correlationId, logger }
  );

  const interfacePathsToDelete = getEServiceInterfacePathsOnTechnologyChange(
    eservice.data,
    updatedEService
  );
  const updateEvent = toCreateEventEServiceUpdated(
    eserviceId,
    eservice.metadata.version,
    updatedEService,
    correlationId
  );

  const event = await repository.createEvent(updateEvent);
  await deleteFiles({
    fileManager,
    bucket: config.s3Bucket,
    paths: interfacePathsToDelete,
    logger,
  });
  return { data: updatedEService, metadata: { version: event.newVersion } };
}

function prepareDraftEServiceUpdate(
  eservice: EService,
  typeAndSeed:
    | { type: "put"; seed: catalogApi.UpdateEServiceSeed }
    | {
        type: "patch";
        seed: catalogApi.PatchUpdateEServiceSeed;
      }
): EService {
  const {
    name,
    description,
    technology,
    mode,
    isSignalHubEnabled,
    isConsumerDelegable,
    isClientAccessDelegable,
  } = typeAndSeed.seed;

  const updatedTechnology = technology
    ? apiTechnologyToTechnology(technology)
    : eservice.technology;

  const interfaceHasToBeDeleted = updatedTechnology !== eservice.technology;

  const updatedMode = mode
    ? apiEServiceModeToEServiceMode(mode)
    : eservice.mode;

  // delete risk analysis in one of these cases:
  // - mode is changed to "Deliver"
  // - personalData flag is changed from true to false or vice versa
  const checkedRiskAnalysis =
    updatedMode === eserviceMode.deliver ||
    (typeAndSeed.seed.personalData != null &&
      eservice.personalData != null &&
      typeAndSeed.seed.personalData !== eservice.personalData)
      ? []
      : eservice.riskAnalysis;

  const updatedIsSignalHubEnabled = match(typeAndSeed.type)
    .with("put", () => isSignalHubEnabled)
    .with("patch", () => isSignalHubEnabled ?? eservice.isSignalHubEnabled)
    .exhaustive();

  const updatedIsConsumerDelegable = match(typeAndSeed.type)
    .with("put", () => isConsumerDelegable)
    .with("patch", () => isConsumerDelegable ?? eservice.isConsumerDelegable)
    .exhaustive();

  const updatedIsClientAccessDelegable = match(typeAndSeed.type)
    .with("put", () => isClientAccessDelegable)
    .with(
      "patch",
      () => isClientAccessDelegable ?? eservice.isClientAccessDelegable
    )
    .exhaustive();

  assertValidDelegationFlags(
    updatedIsConsumerDelegable,
    updatedIsClientAccessDelegable
  );

  const updatedPersonalData = match(typeAndSeed)
    .with({ type: "put" }, ({ seed }) => seed.personalData)
    .with(
      { type: "patch" },
      ({ seed }) =>
        seed.personalData ??
        (seed.personalData === null ? undefined : eservice.personalData)
    )
    .exhaustive();

  const updatedAsyncExchange = match(typeAndSeed)
    .with({ type: "put" }, ({ seed }) => seed.asyncExchange)
    .with(
      { type: "patch" },
      ({ seed }) =>
        seed.asyncExchange ??
        (seed.asyncExchange === null ? undefined : eservice.asyncExchange)
    )
    .exhaustive();

  const updatedEService: EService = {
    ...eservice,
    description: description ?? eservice.description,
    name: name ?? eservice.name,
    technology: updatedTechnology,
    mode: updatedMode,
    riskAnalysis: checkedRiskAnalysis,
    descriptors: interfaceHasToBeDeleted
      ? eservice.descriptors.map((d) => ({
          ...d,
          interface: undefined,
          asyncExchangeCallbackInterface: undefined,
          serverUrls: [],
          serverUrlsDescriptions: [],
        }))
      : eservice.descriptors,
    isSignalHubEnabled: updatedIsSignalHubEnabled,
    isConsumerDelegable: updatedIsConsumerDelegable,
    isClientAccessDelegable: match(updatedIsConsumerDelegable)
      .with(P.nullish, () => undefined)
      .with(false, () => false)
      .with(true, () => updatedIsClientAccessDelegable)
      .exhaustive(),
    ...(isFeatureFlagEnabled(config, "featureFlagAsyncExchange")
      ? { asyncExchange: updatedAsyncExchange }
      : {}),
    personalData: updatedPersonalData,
  };

  if (
    isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
    updatedEService.asyncExchange === true &&
    updatedEService.mode === eserviceMode.receive
  ) {
    throw asyncExchangeNotAllowedForReceiveMode(eservice.id);
  }

  return updatedEService;
}

async function updateDraftDescriptor(
  eserviceId: EServiceId,
  descriptorId: DescriptorId,
  seed:
    | catalogApi.UpdateEServiceDescriptorSeed
    | catalogApi.PatchUpdateEServiceDescriptorSeed,
  personalDataPrevention: PersonalDataPrevention,
  readModelService: ReadModelServiceSQL,
  repository: ReturnType<typeof eventRepository<EServiceEvent>>,
  {
    authData,
    correlationId,
    logger,
  }: WithLogger<AppContext<UIAuthData | M2MAdminAuthData>>
): Promise<WithMetadata<EService>> {
  const eservice = await retrieveEService(eserviceId, readModelService);
  await assertRequesterIsDelegateProducerOrProducer(
    eservice.data.producerId,
    eservice.data.id,
    authData,
    readModelService
  );
  assertEServiceNotTemplateInstance(eservice.data.id, eservice.data.templateId);
  const descriptor = retrieveDescriptor(descriptorId, eservice);

  assertIsDraftDescriptor(descriptor);

  const {
    description,
    audience,
    voucherLifespan,
    dailyCallsPerConsumer,
    dailyCallsTotal,
    agreementApprovalPolicy,
    attributes,
    asyncExchangeProperties: asyncExchangeSeed,
    ...rest
  } = seed;
  void (rest satisfies Record<string, never>);
  // ^ To make sure we extract all the updated fields

  validateNoHyperlinksSafe(description);

  const updatedDailyCallsPerConsuemer =
    dailyCallsPerConsumer ?? descriptor.dailyCallsPerConsumer;
  const updatedDailyCallsTotal = dailyCallsTotal ?? descriptor.dailyCallsTotal;

  assertConsistentDailyCalls({
    dailyCallsPerConsumer: updatedDailyCallsPerConsuemer,
    dailyCallsTotal: updatedDailyCallsTotal,
  });

  const updatedAttributes = attributes
    ? await parseAndCheckAttributes(
        {
          certified: attributes.certified ?? descriptor.attributes.certified,
          declared: attributes.declared ?? descriptor.attributes.declared,
          verified: attributes.verified ?? descriptor.attributes.verified,
        },
        readModelService
      )
    : descriptor.attributes;

  assertDailyCallsForCertifiedAttributesOnly(updatedAttributes);
  assertDiscreteConfigForCertifiedAttributesOnly(updatedAttributes);
  assertAttributeDailyCallsConsistentWithTotal(
    updatedAttributes,
    updatedDailyCallsTotal
  );

  const updatedAgreementApprovalPolicy = agreementApprovalPolicy
    ? apiAgreementApprovalPolicyToAgreementApprovalPolicy(
        agreementApprovalPolicy
      )
    : descriptor.agreementApprovalPolicy;

  const asyncExchangeEnabled =
    isFeatureFlagEnabled(config, "featureFlagAsyncExchange") &&
    eservice.data.asyncExchange === true;

  const updatedDescriptor: Descriptor = {
    ...descriptor,
    description: description ?? descriptor.description,
    audience: audience ?? descriptor.audience,
    voucherLifespan: voucherLifespan ?? descriptor.voucherLifespan,
    dailyCallsPerConsumer: updatedDailyCallsPerConsuemer,
    dailyCallsTotal: updatedDailyCallsTotal,
    agreementApprovalPolicy: updatedAgreementApprovalPolicy,
    attributes: updatedAttributes,
    asyncExchangeProperties: asyncExchangeEnabled
      ? asyncExchangeSeed != null
        ? { ...asyncExchangeSeed }
        : descriptor.asyncExchangeProperties
      : descriptor.asyncExchangeProperties,
  };

  assertAsyncExchangeBulkAllowedForDescriptor(
    eservice.data.technology,
    updatedDescriptor.asyncExchangeProperties,
    eservice.data.id,
    descriptor.id
  );

  // The e-service import sends the description again when it sets the async
  // exchange properties: only a changed description is checked.
  await assertPersonalDataAllowed(
    [
      {
        fieldId: "description",
        text: description !== descriptor.description ? description : undefined,
      },
    ],
    { personalDataPrevention, config },
    { correlationId, logger }
  );

  const updatedEService = replaceDescriptor(eservice.data, updatedDescriptor);

  const event = await repository.createEvent(
    toCreateEventEServiceDraftDescriptorUpdated(
      eserviceId,
      eservice.metadata.version,
      descriptorId,
      updatedEService,
      correlationId
    )
  );
  return {
    data: updatedEService,
    metadata: { version: event.newVersion },
  };
}

export type CatalogService = ReturnType<typeof catalogServiceBuilder>;
