import AdmZip from "adm-zip";
/* eslint-disable max-params */
/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable functional/immutable-data */
import { isAxiosError } from "axios";
import { randomUUID } from "crypto";
import {
  agreementApi,
  attributeRegistryApi,
  authorizationApi,
  bffApi,
  catalogApi,
  delegationApi,
  eserviceTemplateApi,
  inAppNotificationApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import {
  FileManager,
  WithLogger,
  createPollingByCondition,
  formatDateyyyyMMddTHHmmss,
  getAllFromPaginated,
  getRulesetExpiration,
  isDefined,
  removeDuplicates,
  retry,
  verifyAndCreateDocument,
  verifyAndCreateImportedDocument,
} from "pagopa-interop-commons";
import {
  DescriptorId,
  EServiceDocumentId,
  EServiceId,
  EServiceTemplateId,
  genericInternalError,
  Problem,
  RiskAnalysisId,
  TenantId,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  apiTechnologyToTechnology,
  toBffCatalogApiDescriptorAttributes,
  toBffCatalogApiDescriptorDoc,
  toBffCatalogApiEService,
  toBffCatalogApiEserviceRiskAnalysis,
  toBffCatalogApiEserviceRiskAnalysisSeed,
  toBffCatalogDescriptorEService,
  toBffEServiceTemplateInstance,
  toBffCatalogQueryTemplateInstancesGroup,
  toCatalogCreateEServiceSeed,
  toCompactCatalogEService,
  toCompactProducerDescriptor,
  enhanceEServiceToBffCatalogApiProducerDescriptorEService,
  enhanceEServiceRiskAnalysisArray,
} from "../api/catalogApiConverter.js";
import { toBffApiParentTenants } from "../api/tenantApiConverter.js";
import {
  AuthorizationProcessClient,
  DelegationProcessClient,
  TenantProcessClient,
} from "../clients/clientsProvider.js";
import { BffProcessConfig, config } from "../config/config.js";
import {
  ASYNC_EXCHANGE_CALLBACK_INTERFACE_FOLDER,
  CATALOG_EVENT_CONFLICT_CODE,
  EVENT_CONFLICT_MAX_ATTEMPTS,
  EVENT_CONFLICT_RETRY_DELAY_MS,
} from "../config/constants.js";
import {
  eserviceDescriptorNotFound,
  eserviceRiskNotFound,
  invalidZipStructure,
  missingDescriptorInClonedEservice,
  noDescriptorInEservice,
  tenantNotFound,
} from "../model/errors.js";
import {
  getLastArchivingRequest,
  getLatestActiveDescriptor,
} from "../model/modelMappingUtils.js";
import { ConfigurationEservice } from "../model/types.js";
import { BffAppContext, Headers } from "../utilities/context.js";
import {
  buildDescriptorDocumentFilename,
  cloneEServiceDocument,
  createDescriptorDocumentZipFile,
} from "../utilities/fileUtils.js";
import { filterUnreadNotifications } from "../utilities/filterUnreadNotifications.js";
import { getOptionalTenantContact } from "../utilities/tenantContact.js";
import { getUseCases } from "../utilities/useCasesUtils.js";
import {
  getAllAgreements,
  getLatestAgreementsOnDescriptor,
} from "./agreementService.js";
import { getAllBulkAttributes } from "./attributeService.js";
import {
  getAllDelegations,
  getTenantsFromDelegation,
} from "./delegationService.js";
import { retrieveEServiceTemplate } from "./eserviceTemplateService.js";
import {
  assertEServiceNotTemplateInstance,
  assertNotDelegatedEservice,
  assertRequesterCanActAsProducer,
  assertRequesterIsProducer,
  isAgreementSubscribed,
  isInvalidDescriptor,
} from "./validators.js";

const featuredEServicesLimit = 12;

const isCatalogEventConflict = (error: unknown): boolean =>
  isAxiosError<Problem>(error) &&
  error.response?.status === 409 &&
  error.response.data.errors?.some(
    ({ code }) => code === CATALOG_EVENT_CONFLICT_CODE
  ) === true;

const enhanceCatalogEservices = async (
  eservices: catalogApi.EService[],
  tenantProcessClient: TenantProcessClient,
  inAppNotificationManagerClient: inAppNotificationApi.InAppNotificationManagerClient,
  ctx: WithLogger<BffAppContext>,
  requesterId: TenantId
): Promise<bffApi.CatalogEService[]> => {
  const tenantsIds = new Set([
    ...eservices.map((e) => e.producerId),
    requesterId,
  ] as TenantId[]);

  const notificationsPromise = filterUnreadNotifications(
    inAppNotificationManagerClient,
    eservices.map((a) => a.id),
    ctx
  );

  const cachedTenants = new Map(
    await Promise.all(
      Array.from(tenantsIds).map(
        async (tenantId): Promise<[TenantId, tenantApi.Tenant]> => [
          tenantId,
          await tenantProcessClient.tenant.getTenant({
            headers: ctx.headers,
            params: { id: tenantId },
          }),
        ]
      )
    )
  );

  const getCachedTenant = (tenantId: TenantId): tenantApi.Tenant => {
    const tenant = cachedTenants.get(tenantId);
    if (!tenant) {
      throw tenantNotFound(tenantId);
    }
    return tenant;
  };
  const enhanceEService =
    (
      requesterId: TenantId,
      notifications: string[]
    ): ((eservice: catalogApi.EService) => Promise<bffApi.CatalogEService>) =>
    async (eservice: catalogApi.EService): Promise<bffApi.CatalogEService> => {
      const producerTenant = getCachedTenant(eservice.producerId as TenantId);

      const latestActiveDescriptor = getLatestActiveDescriptor(eservice);

      const hasNotifications = notifications.includes(eservice.id);
      const isRequesterEqProducer = requesterId === eservice.producerId;

      return toBffCatalogApiEService(
        eservice,
        producerTenant,
        isRequesterEqProducer,
        hasNotifications,
        latestActiveDescriptor
      );
    };

  const notifications = await notificationsPromise;

  return await Promise.all(
    eservices.map(enhanceEService(requesterId, notifications))
  );
};

const getUseCasesEservices = async (
  eserviceIds: EServiceId[],
  catalogProcessClient: catalogApi.CatalogProcessClient,
  agreementProcessClient: agreementApi.AgreementProcessClient,
  tenantProcessClient: TenantProcessClient,
  inAppNotificationManagerClient: inAppNotificationApi.InAppNotificationManagerClient,
  ctx: WithLogger<BffAppContext>
): Promise<{
  eservices: bffApi.CatalogEService[];
  subscribedEserviceIds: Set<string>;
}> => {
  if (eserviceIds.length === 0) {
    return { eservices: [], subscribedEserviceIds: new Set() };
  }

  const [eservices, agreements] = await Promise.all([
    getAllFromPaginated((offset, limit) =>
      catalogProcessClient.getEServices({
        headers: ctx.headers,
        queries: { offset, limit, eservicesIds: eserviceIds },
      })
    ),
    getAllAgreements(agreementProcessClient, ctx.headers, {
      consumersIds: [ctx.authData.organizationId],
      eservicesIds: eserviceIds,
    }),
  ]);

  return {
    eservices: await enhanceCatalogEservices(
      eservices,
      tenantProcessClient,
      inAppNotificationManagerClient,
      ctx,
      ctx.authData.organizationId
    ),
    subscribedEserviceIds: new Set(
      agreements
        .filter((agreement) => isAgreementSubscribed(agreement))
        .map((agreement) => agreement.eserviceId)
    ),
  };
};

const checkNewTemplateVersionAvailable = (
  eserviceTemplate: eserviceTemplateApi.EServiceTemplate,
  activeDescriptor: catalogApi.EServiceDescriptor
): boolean => {
  const eserviceTemplateVersion = eserviceTemplate?.versions.find(
    (v) => v.id === activeDescriptor?.templateVersionRef?.id
  );

  return Boolean(
    eserviceTemplateVersion &&
    eserviceTemplate?.versions.some(
      (v) =>
        v.version > eserviceTemplateVersion?.version &&
        v.state ===
          eserviceTemplateApi.EServiceTemplateVersionState.Values.PUBLISHED
    )
  );
};

const enhanceProducerEService = async (
  tenantProcessClient: TenantProcessClient,
  { headers, logger }: WithLogger<BffAppContext>,
  eservice: catalogApi.EService,
  requesterId: TenantId,
  delegations: delegationApi.Delegation[],
  delegationTenants: Map<string, tenantApi.Tenant>,
  eserviceTemplates: eserviceTemplateApi.EServiceTemplate[],
  hasNotifications: boolean
): Promise<bffApi.ProducerEService> => {
  const activeDescriptor = getLatestActiveDescriptor(eservice, true);
  const draftDescriptor = eservice.descriptors.find(isInvalidDescriptor);

  const isRequesterDelegateProducer = requesterId !== eservice.producerId;

  const delegation = delegations.find((d) => d.eserviceId === eservice.id);
  const delegator =
    delegation !== undefined
      ? delegationTenants.get(delegation.delegatorId)
      : undefined;
  const delegate =
    delegation !== undefined
      ? delegationTenants.get(delegation.delegateId)
      : undefined;

  const eserviceTemplate = eserviceTemplates.find(
    (t) => t.id === eservice.templateId
  );

  const [delegatorContactMail, delegateContactMail] =
    delegation && delegator && delegate
      ? await Promise.all(
          [delegator, delegate].map(({ id: tenantId }) =>
            getOptionalTenantContact(tenantProcessClient, tenantId, {
              headers,
              logger,
            })
          )
        )
      : [];
  return {
    id: eservice.id,
    name: eservice.name,
    mode: eservice.mode,
    activeDescriptor: activeDescriptor
      ? toCompactProducerDescriptor(
          activeDescriptor,
          isRequesterDelegateProducer
        )
      : undefined,
    draftDescriptor: draftDescriptor
      ? toCompactProducerDescriptor(
          draftDescriptor,
          isRequesterDelegateProducer
        )
      : undefined,
    delegation:
      delegation !== undefined &&
      delegator !== undefined &&
      delegate !== undefined
        ? {
            id: delegation.id,
            delegator: {
              id: delegator.id,
              name: delegator.name,
              kind: delegator.kind,
              contactMail: delegatorContactMail,
              subUnitType: delegator.subUnitType,
              parentTenants: toBffApiParentTenants(delegator.parentTenants),
            },
            delegate: {
              id: delegate.id,
              name: delegate.name,
              kind: delegate.kind,
              contactMail: delegateContactMail,
              subUnitType: delegate.subUnitType,
              parentTenants: toBffApiParentTenants(delegate.parentTenants),
            },
          }
        : undefined,
    isTemplateInstance: eserviceTemplate !== undefined,
    isNewTemplateVersionAvailable:
      eserviceTemplate !== undefined &&
      activeDescriptor !== undefined &&
      checkNewTemplateVersionAvailable(eserviceTemplate, activeDescriptor),
    hasUnreadNotifications: hasNotifications,
  };
};

export const retrieveEserviceDescriptor = (
  eservice: catalogApi.EService,
  descriptorId: DescriptorId
): catalogApi.EServiceDescriptor => {
  const descriptor = eservice.descriptors.find((e) => e.id === descriptorId);

  if (!descriptor) {
    throw eserviceDescriptorNotFound(eservice.id, descriptorId);
  }

  return descriptor;
};

const retrieveRiskAnalysis = (
  eservice: catalogApi.EService,
  riskAnalysisId: RiskAnalysisId
): catalogApi.EServiceRiskAnalysis => {
  const riskAnalysis = eservice.riskAnalysis.find(
    (ra) => ra.id === riskAnalysisId
  );

  if (!riskAnalysis) {
    throw eserviceRiskNotFound(eservice.id, riskAnalysisId);
  }
  return riskAnalysis;
};

const getAttributeIds = (
  descriptor: catalogApi.EServiceDescriptor
): string[] => [
  ...descriptor.attributes.certified.flatMap((atts) =>
    atts.map((att) => att.id)
  ),
  ...descriptor.attributes.declared.flatMap((atts) =>
    atts.map((att) => att.id)
  ),
  ...descriptor.attributes.verified.flatMap((atts) =>
    atts.map((att) => att.id)
  ),
];

const getAllEserviceConsumers = async (
  catalogProcessClient: catalogApi.CatalogProcessClient,
  headers: Headers,
  eServiceId: EServiceId
): Promise<catalogApi.EServiceConsumer[]> =>
  await getAllFromPaginated(async (offset, limit) =>
    catalogProcessClient.getEServiceConsumers({
      headers,
      params: {
        eServiceId,
      },
      queries: { offset, limit },
    })
  );

const getProducerKeychainFlagsByEService = async (
  authorizationClient: AuthorizationProcessClient,
  headers: Headers,
  eServiceId: EServiceId,
  producerId: TenantId
): Promise<authorizationApi.ProducerKeychainEServiceFlags> =>
  await authorizationClient.producerKeychain.getProducerKeychainEServiceFlags({
    headers,
    params: {
      eserviceId: eServiceId,
    },
    queries: {
      producerId,
    },
  });

// Free-text fields may contain personal data: they are left out of the logged seeds.
const freeTextSeedFields = new Set(["name", "description", "instanceLabel"]);

const toLoggableSeed = (seed: object): string =>
  JSON.stringify(seed, (key, value) =>
    freeTextSeedFields.has(key) ? undefined : value
  );

export function catalogServiceBuilder(
  catalogProcessClient: catalogApi.CatalogProcessClient,
  tenantProcessClient: TenantProcessClient,
  agreementProcessClient: agreementApi.AgreementProcessClient,
  attributeProcessClient: attributeRegistryApi.AttributeProcessClient,
  authorizationClient: AuthorizationProcessClient,
  delegationProcessClient: DelegationProcessClient,
  eserviceTemplateProcessClient: eserviceTemplateApi.EServiceTemplateProcessClient,
  inAppNotificationManagerClient: inAppNotificationApi.InAppNotificationManagerClient,
  fileManager: FileManager,
  bffConfig: BffProcessConfig
) {
  return {
    getCatalog: async (
      ctx: WithLogger<BffAppContext>,
      queries: catalogApi.GetEServicesQueryParams
    ): Promise<bffApi.CatalogEServices> => {
      const {
        offset,
        limit,
        producersIds,
        states,
        attributesIds,
        name,
        mode,
        agreementStates,
        isConsumerDelegable,
        personalData,
      } = queries;
      ctx.logger.info(
        `Retrieving EServices for name = ${name}, producersIds = ${producersIds}, attributesIds = ${attributesIds}, states = ${states}, agreementStates = ${agreementStates}, isConsumerDelegable = ${isConsumerDelegable}, mode = ${mode}, personalData = ${personalData}, offset = ${offset}, limit = ${limit}`
      );
      const requesterId = ctx.authData.organizationId;
      const eservicesResponse: catalogApi.EServices =
        await catalogProcessClient.getEServices({
          headers: ctx.headers,
          queries,
        });

      const results = await enhanceCatalogEservices(
        eservicesResponse.results,
        tenantProcessClient,
        inAppNotificationManagerClient,
        ctx,
        requesterId
      );
      const response: bffApi.CatalogEServices = {
        results,
        pagination: {
          offset,
          limit,
          totalCount: eservicesResponse.totalCount,
        },
      };
      return response;
    },
    queryCatalog: async (
      ctx: WithLogger<BffAppContext>,
      filters: bffApi.CatalogFilterPayload
    ): Promise<bffApi.CatalogQueryResults> => {
      ctx.logger.info(
        `Querying EServices catalog, offset = ${filters.offset}, limit = ${filters.limit}, groupByTemplate = ${filters.groupByTemplate}`
      );
      const requesterId = ctx.authData.organizationId;
      const queryResponse: catalogApi.CatalogQueryResults =
        await catalogProcessClient.queryEServices(filters, {
          headers: ctx.headers,
        });

      const eservices = queryResponse.results.flatMap((result) =>
        result.resultType === "eservice" ? [result] : []
      );
      const enhancedEServices = new Map(
        (
          await enhanceCatalogEservices(
            eservices,
            tenantProcessClient,
            inAppNotificationManagerClient,
            ctx,
            requesterId
          )
        ).map((eservice) => [eservice.id, eservice])
      );

      const results = queryResponse.results.flatMap(
        (result): bffApi.CatalogQueryResult[] =>
          match(result)
            .with({ resultType: "eservice" }, ({ id }) => {
              const eservice = enhancedEServices.get(id);
              return eservice
                ? [{ ...eservice, resultType: "eservice" as const }]
                : [];
            })
            .with({ resultType: "template" }, (group) => [
              toBffCatalogQueryTemplateInstancesGroup(group),
            ])
            .exhaustive()
      );

      return {
        results,
        pagination: {
          offset: filters.offset,
          limit: filters.limit,
          totalCount: queryResponse.totalCount,
        },
      };
    },
    getFeaturedCatalog: async (
      ctx: WithLogger<BffAppContext>
    ): Promise<bffApi.CatalogEService[]> => {
      ctx.logger.info("Retrieving featured EServices catalog");
      const requesterId = ctx.authData.organizationId;
      const eservicesResponse: catalogApi.CatalogQueryResults =
        await catalogProcessClient.queryEServices(
          {
            offset: 0,
            limit: featuredEServicesLimit,
            onlyActiveEservices: true,
            availableForRequester: true,
            subscribedByRequester: false,
            sortBy: "CREATED_AT_DESC",
            groupByTemplate: false,
          },
          { headers: ctx.headers }
        );

      const eservices = eservicesResponse.results.map((result) => {
        if (result.resultType !== "eservice") {
          throw genericInternalError(
            "Unexpected template group in featured catalog"
          );
        }
        return result;
      });

      return enhanceCatalogEservices(
        eservices,
        tenantProcessClient,
        inAppNotificationManagerClient,
        ctx,
        requesterId
      );
    },
    getCompactCatalogEServices: async (
      ctx: WithLogger<BffAppContext>,
      queries: catalogApi.GetEServicesQueryParams
    ): Promise<bffApi.CompactCatalogEServices> => {
      const {
        offset,
        limit,
        states,
        name,
        mode,
        agreementStates,
        isConsumerDelegable,
        personalData,
      } = queries;
      ctx.logger.info(
        `Retrieving compact catalog EServices for name = ${name}, states = ${states}, agreementStates = ${agreementStates}, isConsumerDelegable = ${isConsumerDelegable}, mode = ${mode}, personalData = ${personalData}, offset = ${offset}, limit = ${limit}`
      );

      const eservicesResponse: catalogApi.EServices =
        await catalogProcessClient.getEServices({
          headers: ctx.headers,
          queries,
        });

      const producersIds = new Set(
        eservicesResponse.results.map((e) => e.producerId)
      );
      const producers = new Map(
        await Promise.all(
          Array.from(producersIds).map(
            async (producerId): Promise<[string, tenantApi.Tenant]> => [
              producerId,
              await tenantProcessClient.tenant.getTenant({
                headers: ctx.headers,
                params: { id: producerId },
              }),
            ]
          )
        )
      );

      return {
        results: eservicesResponse.results.map((eservice) => {
          const producer = producers.get(eservice.producerId);
          if (!producer) {
            throw tenantNotFound(unsafeBrandId<TenantId>(eservice.producerId));
          }
          return toCompactCatalogEService(
            eservice,
            producer,
            getLatestActiveDescriptor(eservice)
          );
        }),
        pagination: {
          offset,
          limit,
          totalCount: eservicesResponse.totalCount,
        },
      };
    },
    getCatalogUseCases: async (
      ctx: WithLogger<BffAppContext>
    ): Promise<bffApi.CatalogUseCase[]> => {
      ctx.logger.info(`Retrieving catalog use cases, locale = ${ctx.locale}`);

      const useCases = await getUseCases(
        fileManager,
        bffConfig,
        ctx.locale,
        ctx.logger
      );
      const { eservices, subscribedEserviceIds } = await getUseCasesEservices(
        removeDuplicates(useCases.flatMap((useCase) => useCase.eserviceIds)),
        catalogProcessClient,
        agreementProcessClient,
        tenantProcessClient,
        inAppNotificationManagerClient,
        ctx
      );
      const eservicesById = new Map(
        eservices.map((eservice) => [eservice.id, eservice])
      );

      return useCases.map(({ eserviceIds, ...useCase }) => {
        const useCaseEservices = removeDuplicates(eserviceIds)
          .map((eserviceId) => eservicesById.get(eserviceId))
          .filter(isDefined);

        return {
          ...useCase,
          subscribedEservices: useCaseEservices.filter((eservice) =>
            subscribedEserviceIds.has(eservice.id)
          ),
          unsubscribedEservices: useCaseEservices.filter(
            (eservice) => !subscribedEserviceIds.has(eservice.id)
          ),
        };
      });
    },
    getProducerEServiceDescriptor: async (
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { authData, headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceDescriptor> => {
      logger.info(
        `Retrieving producer EService Descriptor for eserviceId = ${eserviceId}, descriptorId = ${descriptorId}`
      );
      const requesterId = authData.organizationId;

      const eservice: catalogApi.EService =
        await catalogProcessClient.getEServiceById({
          params: {
            eServiceId: eserviceId,
          },
          headers,
        });

      await assertRequesterCanActAsProducer(
        delegationProcessClient,
        headers,
        requesterId,
        eservice
      );

      const descriptor = retrieveEserviceDescriptor(eservice, descriptorId);

      const descriptorAttributeIds = getAttributeIds(descriptor);

      const [attributes, producerKeychainFlags] = await Promise.all([
        getAllBulkAttributes(
          attributeProcessClient,
          headers,
          descriptorAttributeIds
        ),
        getProducerKeychainFlagsByEService(
          authorizationClient,
          headers,
          eserviceId,
          requesterId
        ),
      ]);

      const { hasProducerKeychain, hasProducerKeychainKeys } =
        producerKeychainFlags;

      const descriptorAttributes = toBffCatalogApiDescriptorAttributes(
        attributes,
        descriptor.attributes
      );

      const producerTenant = await tenantProcessClient.tenant.getTenant({
        headers,
        params: {
          id: eservice.producerId,
        },
      });

      const eServiceTemplateId = eservice.templateId;

      const eserviceTemplate = eServiceTemplateId
        ? await eserviceTemplateProcessClient.getEServiceTemplateById({
            headers,
            params: {
              templateId: eServiceTemplateId,
            },
          })
        : undefined;

      const eserviceTemplateVersion = eserviceTemplate?.versions.find(
        (v) => v.id === descriptor.templateVersionRef?.id
      );

      const delegation = (
        await delegationProcessClient.delegation.getDelegations({
          headers,
          queries: {
            kind: delegationApi.DelegationKind.Values.DELEGATED_PRODUCER,
            delegationStates: [delegationApi.DelegationState.Values.ACTIVE],
            eserviceIds: [eserviceId],
            offset: 0,
            limit: 1,
          },
        })
      ).results?.at(0);

      const delegate = delegation
        ? await tenantProcessClient.tenant.getTenant({
            headers,
            params: {
              id: delegation.delegateId,
            },
          })
        : undefined;

      const [producerTenantContactMail, delegateContactMail] =
        await Promise.all([
          getOptionalTenantContact(tenantProcessClient, producerTenant.id, {
            headers,
            logger,
          }),
          delegate &&
            getOptionalTenantContact(tenantProcessClient, delegate.id, {
              headers,
              logger,
            }),
        ]);
      const producerDescriptorEService =
        await enhanceEServiceToBffCatalogApiProducerDescriptorEService(
          eservice,
          producerTenant,
          hasProducerKeychain,
          hasProducerKeychainKeys,
          producerTenantContactMail
        );

      return {
        id: descriptor.id,
        version: descriptor.version,
        description: descriptor.description,
        interface:
          descriptor.interface &&
          toBffCatalogApiDescriptorDoc(descriptor.interface),
        docs: descriptor.docs.map(toBffCatalogApiDescriptorDoc),
        state: descriptor.state,
        audience: descriptor.audience,
        voucherLifespan: descriptor.voucherLifespan,
        dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
        dailyCallsTotal: descriptor.dailyCallsTotal,
        agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
        attributes: descriptorAttributes,
        eservice: producerDescriptorEService,
        publishedAt: descriptor.publishedAt,
        deprecatedAt: descriptor.deprecatedAt,
        archivedAt: descriptor.archivedAt,
        suspendedAt: descriptor.suspendedAt,
        rejectionReasons: descriptor.rejectionReasons,
        serverUrls: descriptor.serverUrls.map((url, index) => ({
          url,
          description: descriptor.serverUrlsDescriptions?.[index] || undefined,
        })),
        templateRef: eserviceTemplate && {
          templateId: eserviceTemplate.id,
          templateName: eserviceTemplate.name,
          templateVersionId: descriptor.templateVersionRef?.id,
          templateInterface: eserviceTemplateVersion?.interface
            ? toBffCatalogApiDescriptorDoc(eserviceTemplateVersion.interface)
            : undefined,
          interfaceMetadata: descriptor.templateVersionRef?.interfaceMetadata,
          isNewTemplateVersionAvailable:
            getLatestActiveDescriptor(eservice)?.id === descriptor.id &&
            checkNewTemplateVersionAvailable(eserviceTemplate, descriptor),
          templateDailyCallsPerConsumer:
            eserviceTemplateVersion?.dailyCallsPerConsumer,
          templateDailyCallsTotal: eserviceTemplateVersion?.dailyCallsTotal,
        },
        asyncExchangeProperties: descriptor.asyncExchangeProperties,
        asyncExchangeCallbackInterface:
          descriptor.asyncExchangeCallbackInterface &&
          toBffCatalogApiDescriptorDoc(
            descriptor.asyncExchangeCallbackInterface
          ),
        delegation:
          delegation !== undefined && delegate !== undefined
            ? {
                id: delegation.id,
                delegate: {
                  id: delegate.id,
                  name: delegate.name,
                  kind: delegate.kind,
                  contactMail: delegateContactMail,
                  subUnitType: delegate.subUnitType,
                  parentTenants: toBffApiParentTenants(delegate.parentTenants),
                },
                delegator: {
                  id: producerTenant.id,
                  name: producerTenant.name,
                  kind: producerTenant.kind,
                  contactMail: producerTenantContactMail,
                  subUnitType: producerTenant.subUnitType,
                  parentTenants: toBffApiParentTenants(
                    producerTenant.parentTenants
                  ),
                },
              }
            : undefined,
        archivingSchedule: descriptor.archivingSchedule,
      };
    },
    getProducerEServiceDetails: async (
      eServiceId: EServiceId,
      { headers, authData, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceDetails> => {
      logger.info(
        `Retrieving producer EService Details for eserviceId = ${eServiceId}`
      );
      const requesterId = authData.organizationId;

      const eservice: catalogApi.EService =
        await catalogProcessClient.getEServiceById({
          params: {
            eServiceId,
          },
          headers,
        });

      await assertRequesterCanActAsProducer(
        delegationProcessClient,
        headers,
        requesterId,
        eservice
      );

      return {
        id: eservice.id,
        name: eservice.name,
        description: eservice.description,
        technology: eservice.technology,
        mode: eservice.mode,
        riskAnalysis: await enhanceEServiceRiskAnalysisArray(
          eservice.riskAnalysis
        ),
        isSignalHubEnabled: eservice.isSignalHubEnabled,
        isConsumerDelegable: eservice.isConsumerDelegable,
        isClientAccessDelegable: eservice.isClientAccessDelegable,
        personalData: eservice.personalData,
        asyncExchange: eservice.asyncExchange,
        delegatedArchivingRequest: getLastArchivingRequest(
          eservice,
          eservice.descriptors
        ),
        latestActiveDescriptorId: getLatestActiveDescriptor(eservice)?.id,
      };
    },
    updateEServiceDescription: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      updateSeed: bffApi.EServiceDescriptionUpdateSeed
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating EService Description for eserviceId = ${eServiceId}`
      );
      const updatedEservice =
        await catalogProcessClient.updateEServiceDescription(updateSeed, {
          headers,
          params: {
            eServiceId,
          },
        });

      return {
        id: updatedEservice.id,
      };
    },
    updateEServiceFlags: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      updateSeed: bffApi.EServiceDelegationFlagsUpdateSeed
    ): Promise<bffApi.CreatedResource> => {
      logger.info(`Updating EService Flags for eserviceId = ${eServiceId}`);
      const updatedEservice =
        await catalogProcessClient.updateEServiceDelegationFlags(updateSeed, {
          headers,
          params: {
            eServiceId,
          },
        });

      return {
        id: updatedEservice.id,
      };
    },
    updateEServiceName: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      nameUpdateSeed: bffApi.EServiceNameUpdateSeed
    ): Promise<void> => {
      logger.info(`Updating EService name of eservice with id = ${eServiceId}`);
      await catalogProcessClient.updateEServiceName(nameUpdateSeed, {
        headers,
        params: {
          eServiceId,
        },
      });
    },

    updateEServiceSignalHubFlag: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      signalhubActivateSeed: bffApi.EServiceSignalHubUpdateSeed
    ): Promise<void> => {
      logger.info(
        `Update signalhub flag for E-Service with id = ${eServiceId} to ${signalhubActivateSeed.isSignalHubEnabled}`
      );
      await catalogProcessClient.updateEServiceSignalHubFlag(
        signalhubActivateSeed,
        {
          headers,
          params: {
            eServiceId,
          },
        }
      );
    },

    updateEServicePersonalDataFlag: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      personalDataSeed: bffApi.EServicePersonalDataFlagUpdateSeed
    ): Promise<void> => {
      logger.info(
        `Set personal flag for E-Service with id = ${eServiceId} to ${personalDataSeed.personalData}`
      );
      await catalogProcessClient.updateEServicePersonalDataFlagAfterPublication(
        personalDataSeed,
        {
          headers,
          params: {
            eServiceId,
          },
        }
      );
    },

    createEService: async (
      eServiceSeed: bffApi.EServiceSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedEServiceDescriptor> => {
      logger.info(
        `Creating EService with seed ${toLoggableSeed(eServiceSeed)}`
      );
      const { id, descriptors } = await catalogProcessClient.createEService(
        toCatalogCreateEServiceSeed(eServiceSeed),
        {
          headers,
        }
      );
      return { id, descriptorId: descriptors[0].id };
    },
    patchUpdateEServiceById: async (
      eServiceId: EServiceId,
      seed: bffApi.PatchUpdateEServiceSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(`Partially updating EService ${eServiceId}`);
      const { id } = await catalogProcessClient.patchUpdateDraftEServiceById(
        seed,
        { headers, params: { eServiceId } }
      );
      return { id };
    },
    updateEServiceById: async (
      eServiceId: EServiceId,
      updateEServiceSeed: bffApi.UpdateEServiceSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating EService ${eServiceId} with seed ${toLoggableSeed(
          updateEServiceSeed
        )}`
      );
      const { id } = await catalogProcessClient.updateDraftEServiceById(
        updateEServiceSeed,
        {
          headers,
          params: {
            eServiceId,
          },
        }
      );
      return { id };
    },
    updateEServiceTemplateInstanceById: async (
      eServiceId: EServiceId,
      updateEServiceSeed: bffApi.UpdateEServiceTemplateInstanceSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating EService ${eServiceId} template instance with seed ${toLoggableSeed(
          updateEServiceSeed
        )}`
      );
      const { id } =
        await catalogProcessClient.updateEServiceTemplateInstanceById(
          updateEServiceSeed,
          {
            headers,
            params: {
              eServiceId,
            },
          }
        );
      return { id };
    },
    deleteEService: async (
      eServiceId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Deleting EService ${eServiceId}`);
      await catalogProcessClient.deleteEService(undefined, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    scheduleArchiveEService: async (
      eServiceId: EServiceId,
      seed: bffApi.EServiceArchivingSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Scheduling archive for EService ${eServiceId}`);
      await catalogProcessClient.scheduleEServiceArchiving(seed, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    createEServiceDocument: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      doc: bffApi.createEServiceDocument_Body,
      ctx: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      ctx.logger.info(
        `Creating EService Document for EService ${eServiceId} and Descriptor ${descriptorId}`
      );
      const eService = await catalogProcessClient.getEServiceById({
        params: { eServiceId },
        headers: ctx.headers,
      });

      retrieveEserviceDescriptor(eService, unsafeBrandId(descriptorId));

      const documentId = randomUUID();

      await verifyAndCreateDocument(
        fileManager,
        { id: eService.id, isEserviceTemplate: false },
        apiTechnologyToTechnology(eService.technology),
        doc.kind,
        doc.doc,
        documentId,
        config.eserviceDocumentsContainer,
        config.eserviceDocumentsPath,
        doc.prettyName,
        async (
          documentId,
          fileName,
          filePath,
          prettyName,
          kind,
          serverUrls,
          contentType,
          checksum
        ) => {
          await retry(
            () =>
              catalogProcessClient.createEServiceDocument(
                {
                  documentId,
                  prettyName,
                  fileName,
                  filePath,
                  kind,
                  contentType,
                  checksum,
                  serverUrls,
                },
                {
                  headers: ctx.headers,
                  params: {
                    eServiceId: eService.id,
                    descriptorId,
                  },
                }
              ),
            {
              retries: EVENT_CONFLICT_MAX_ATTEMPTS,
              delay: EVENT_CONFLICT_RETRY_DELAY_MS,
              shouldRetry: isCatalogEventConflict,
            }
          );
        },
        {
          maxFileSizeBytes: config.maxFileSizeBytes,
          maxInterfaceFileSizeBytes: config.maxInterfaceFileSizeBytes,
        },
        ctx.logger
      );

      return { id: documentId };
    },
    getProducerEServices: async (
      eserviceName: string | undefined,
      consumersIds: string[],
      delegated: boolean | undefined,
      personalData: bffApi.PersonalDataFilter | undefined,
      states: bffApi.EServiceDescriptorState[] | undefined,
      offset: number,
      limit: number,
      ctx: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServices> => {
      const { headers, authData, logger } = ctx;
      logger.info(
        `Retrieving producer EServices with name ${eserviceName}, offset ${offset}, limit ${limit}, consumersIds ${JSON.stringify(
          consumersIds
        )}`
      );
      const requesterId = authData.organizationId;

      const { results, totalCount } = await catalogProcessClient.getEServices({
        headers,
        queries: {
          name: eserviceName,
          producersIds: requesterId,
          consumersIds,
          delegated,
          personalData,
          states,
          offset,
          limit,
        },
      });

      const eserviceIds = results.map((r) => r.id);
      const eserviceTemplatesIds = Array.from(
        new Set(
          results.map((r) => r.templateId).filter((id): id is string => !!id)
        )
      );

      const [notifications, delegations, eserviceTemplates] = await Promise.all(
        [
          filterUnreadNotifications(
            inAppNotificationManagerClient,
            eserviceIds,
            ctx
          ),
          getAllDelegations(delegationProcessClient, headers, {
            delegateIds: [],
            delegationStates: [delegationApi.DelegationState.Values.ACTIVE],
            kind: delegationApi.DelegationKind.Values.DELEGATED_PRODUCER,
            eserviceIds,
          }),
          getAllFromPaginated(
            async (offset, limit) =>
              await eserviceTemplateProcessClient.getEServiceTemplates({
                headers,
                queries: {
                  eserviceTemplatesIds,
                  offset,
                  limit,
                },
              })
          ),
        ]
      );

      const delegationTenants = await getTenantsFromDelegation(
        tenantProcessClient,
        delegations,
        headers
      );

      return {
        results: await Promise.all(
          results.map((result) =>
            enhanceProducerEService(
              tenantProcessClient,
              ctx,
              result,
              requesterId,
              delegations,
              delegationTenants,
              eserviceTemplates,
              notifications.includes(result.id)
            )
          )
        ),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    getCatalogEServiceDescriptor: async (
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { authData, headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CatalogEServiceDescriptor> => {
      logger.info(
        `Retrieving Descriptor ${descriptorId} of EService ${eserviceId}`
      );
      const requesterId = authData.organizationId;

      const eservice = await catalogProcessClient.getEServiceById({
        params: {
          eServiceId: eserviceId,
        },
        headers,
      });

      const descriptor = retrieveEserviceDescriptor(eservice, descriptorId);

      const eserviceTemplate = eservice.templateId
        ? await eserviceTemplateProcessClient.getEServiceTemplateById({
            headers,
            params: {
              templateId: eservice.templateId,
            },
          })
        : undefined;

      if (eserviceTemplate && !descriptor.templateVersionRef) {
        throw genericInternalError(
          `Missing templateVersionRef for descriptor ${descriptorId} of EService ${eserviceId} instantiated from template ${eserviceTemplate.id}`
        );
      }

      const attributeIds = getAttributeIds(descriptor);
      const [attributes, producerKeychainFlags] = await Promise.all([
        getAllBulkAttributes(attributeProcessClient, headers, attributeIds),
        getProducerKeychainFlagsByEService(
          authorizationClient,
          headers,
          eserviceId,
          unsafeBrandId<TenantId>(eservice.producerId)
        ),
      ]);

      const { hasProducerKeychain, hasProducerKeychainKeys } =
        producerKeychainFlags;

      const descriptorAttributes = toBffCatalogApiDescriptorAttributes(
        attributes,
        descriptor.attributes
      );

      const requesterTenant = await tenantProcessClient.tenant.getTenant({
        headers,
        params: {
          id: requesterId,
        },
      });

      const delegationTenantsSet = await getTenantsFromDelegation(
        tenantProcessClient,
        await getAllDelegations(delegationProcessClient, headers, {
          delegateIds: [requesterId],
          delegationStates: [delegationApi.DelegationState.Values.ACTIVE],
          kind: delegationApi.DelegationKind.Values.DELEGATED_CONSUMER,
          eserviceIds: [eserviceId],
        }),
        headers
      );

      const delegationTenants = Array.from(delegationTenantsSet.values());
      const consumerDelegators = delegationTenants.filter(
        (t) => t.id !== requesterId
      );

      const producerTenant = await tenantProcessClient.tenant.getTenant({
        headers,
        params: {
          id: eservice.producerId,
        },
      });

      const agreements = await getLatestAgreementsOnDescriptor(
        agreementProcessClient,
        requesterId,
        eservice,
        descriptorId,
        headers
      );

      const producerTenantContactMail = await getOptionalTenantContact(
        tenantProcessClient,
        producerTenant.id,
        { headers, logger }
      );
      return {
        id: descriptor.id,
        version: descriptor.version,
        description: descriptor.description,
        state: descriptor.state,
        audience: descriptor.audience,
        voucherLifespan: descriptor.voucherLifespan,
        dailyCallsPerConsumer: descriptor.dailyCallsPerConsumer,
        dailyCallsTotal: descriptor.dailyCallsTotal,
        agreementApprovalPolicy: descriptor.agreementApprovalPolicy,
        attributes: descriptorAttributes,
        publishedAt: descriptor.publishedAt,
        suspendedAt: descriptor.suspendedAt,
        deprecatedAt: descriptor.deprecatedAt,
        archivedAt: descriptor.archivedAt,
        interface:
          descriptor.interface &&
          toBffCatalogApiDescriptorDoc(descriptor.interface),
        docs: descriptor.docs.map(toBffCatalogApiDescriptorDoc),
        asyncExchangeProperties: descriptor.asyncExchangeProperties,
        asyncExchangeCallbackInterface:
          descriptor.asyncExchangeCallbackInterface &&
          toBffCatalogApiDescriptorDoc(
            descriptor.asyncExchangeCallbackInterface
          ),
        eservice: await toBffCatalogDescriptorEService(
          eservice,
          descriptor,
          producerTenant,
          agreements,
          requesterTenant,
          consumerDelegators,
          hasProducerKeychain,
          hasProducerKeychainKeys,
          producerTenantContactMail
        ),
        archivingSchedule: descriptor.archivingSchedule,
        templateRef:
          eserviceTemplate && descriptor.templateVersionRef
            ? {
                templateId: eserviceTemplate.id,
                templateName: eserviceTemplate.name,
                templateVersionId: descriptor.templateVersionRef.id,
              }
            : undefined,
      };
    },
    getEServiceConsumers: async (
      eserviceId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<{
      filename: string;
      file: Buffer;
    }> => {
      logger.info(`Retrieving Consumers of EService ${eserviceId}`);
      const eservice = await catalogProcessClient.getEServiceById({
        params: {
          eServiceId: eserviceId,
        },
        headers,
      });

      const consumers = await getAllEserviceConsumers(
        catalogProcessClient,
        headers,
        eserviceId
      );

      const currentDate = formatDateyyyyMMddTHHmmss(new Date());
      const filename = `${currentDate}-lista-fruitori-${eservice.name}.csv`;

      const buildCsv = (consumers: catalogApi.EServiceConsumer[]): string =>
        [
          "versione,stato_versione,stato_richiesta_fruizione,fruitore,codice_ipa_fruitore",
          ...consumers.map((c) =>
            [
              c.descriptorVersion,
              c.descriptorState,
              c.agreementState,
              c.consumerName,
              c.consumerExternalId,
            ].join(",")
          ),
        ].join("\n");

      return {
        filename,
        file: Buffer.from(buildCsv(consumers)),
      };
    },
    updateEServiceRiskAnalysis: async (
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysisId,
      riskAnalysisSeed: bffApi.EServiceRiskAnalysisSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Updating risk analysis ${riskAnalysisId} of EService ${eserviceId}`
      );
      await catalogProcessClient.updateRiskAnalysis(riskAnalysisSeed, {
        headers,
        params: {
          eServiceId: eserviceId,
          riskAnalysisId,
        },
      });
    },
    deleteEServiceRiskAnalysis: async (
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysisId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Deleting risk analysis ${riskAnalysisId} of EService ${eserviceId}`
      );
      await catalogProcessClient.deleteRiskAnalysis(undefined, {
        headers,
        params: {
          eServiceId: eserviceId,
          riskAnalysisId,
        },
      });
    },
    addRiskAnalysisToEService: async (
      eserviceId: EServiceId,
      riskAnalysisSeed: bffApi.EServiceRiskAnalysisSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Adding risk analysis to EService ${eserviceId}`);
      await catalogProcessClient.createRiskAnalysis(
        {
          name: riskAnalysisSeed.name,
          riskAnalysisForm: riskAnalysisSeed.riskAnalysisForm,
        },
        {
          headers,
          params: {
            eServiceId: eserviceId,
          },
        }
      );
    },
    getEServiceRiskAnalysis: async (
      eserviceId: EServiceId,
      riskAnalysisId: RiskAnalysisId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.EServiceRiskAnalysis> => {
      logger.info(
        `Retrieving risk analysis ${riskAnalysisId} of EService ${eserviceId}`
      );
      const eservice: catalogApi.EService =
        await catalogProcessClient.getEServiceById({
          params: {
            eServiceId: eserviceId,
          },
          headers,
        });

      const riskAnalysis = retrieveRiskAnalysis(eservice, riskAnalysisId);

      return toBffCatalogApiEserviceRiskAnalysis(
        riskAnalysis,
        getRulesetExpiration(
          riskAnalysis.riskAnalysisForm.tenantKind,
          riskAnalysis.riskAnalysisForm.version
        )?.toJSON()
      );
    },
    getEServiceDocumentById: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<{
      contentType: string;
      document: Buffer;
      filename?: string;
      isInterface: boolean;
    }> => {
      logger.info(
        `Retrieving document ${documentId} of descriptor ${descriptorId} of EService ${eServiceId}`
      );

      const [eservice, { path, contentType, name }] = await Promise.all([
        catalogProcessClient.getEServiceById({
          params: { eServiceId },
          headers,
        }),
        catalogProcessClient.getEServiceDocumentById({
          params: {
            eServiceId,
            descriptorId,
            documentId,
          },
          headers,
        }),
      ]);

      const descriptor = retrieveEserviceDescriptor(eservice, descriptorId);

      const stream = await fileManager.get(
        config.eserviceDocumentsContainer,
        path,
        logger
      );

      const isInterface = descriptor.interface?.id === documentId;

      const output: {
        contentType: string;
        document: Buffer;
        isInterface: boolean;
        filename?: string;
      } = {
        contentType,
        document: Buffer.from(stream),
        isInterface,
      };

      if (isInterface) {
        const producerTenant = await tenantProcessClient.tenant.getTenant({
          headers,
          params: {
            id: eservice.producerId,
          },
        });

        output.filename = buildDescriptorDocumentFilename({
          eserviceName: eservice.name,
          producerName: producerTenant.name,
          descriptorVersion: descriptor.version,
          documentName: name,
        });
      }

      return output;
    },
    createDescriptor: async (
      eServiceId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(`Creating descriptor for EService ${eServiceId}`);
      const eService = await catalogProcessClient.getEServiceById({
        params: { eServiceId },
        headers,
      });

      if (eService.descriptors.length === 0) {
        throw noDescriptorInEservice(eServiceId);
      }

      const retrieveLatestDescriptor = (
        descriptors: catalogApi.EServiceDescriptor[]
      ): catalogApi.EServiceDescriptor =>
        descriptors.reduce(
          (latestDescriptor, curr) =>
            parseInt(curr.version, 10) > parseInt(latestDescriptor.version, 10)
              ? curr
              : latestDescriptor,
          descriptors[0]
        );

      const previousDescriptor = retrieveLatestDescriptor(eService.descriptors);

      if (eService.templateId) {
        const { id } =
          await catalogProcessClient.createTemplateInstanceDescriptor(
            {
              audience: [],
              dailyCallsPerConsumer: previousDescriptor.dailyCallsPerConsumer,
              dailyCallsTotal: previousDescriptor.dailyCallsTotal,
              agreementApprovalPolicy:
                previousDescriptor.agreementApprovalPolicy,
            },
            {
              headers,
              params: {
                eServiceId,
              },
            }
          );
        return { id };
      }

      const clonedDocumentsCalls = previousDescriptor.docs.map((doc) =>
        cloneEServiceDocument({
          doc,
          documentsContainer: config.eserviceDocumentsContainer,
          documentsPath: config.eserviceDocumentsPath,
          fileManager,
          logger,
        })
      );

      const clonedDocuments = await Promise.all(clonedDocumentsCalls);

      const response = await catalogProcessClient.createDescriptor(
        {
          description: previousDescriptor.description,
          audience: [],
          voucherLifespan: previousDescriptor.voucherLifespan,
          dailyCallsPerConsumer: previousDescriptor.dailyCallsPerConsumer,
          dailyCallsTotal: previousDescriptor.dailyCallsTotal,
          agreementApprovalPolicy: previousDescriptor.agreementApprovalPolicy,
          attributes: previousDescriptor.attributes,
          docs: clonedDocuments,
          asyncExchangeProperties: previousDescriptor.asyncExchangeProperties,
        },
        {
          headers,
          params: {
            eServiceId,
          },
        }
      );
      return { id: response.createdDescriptorId };
    },
    deleteDraft: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Deleting draft descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.deleteDraft(undefined, {
        headers,
        params: {
          descriptorId,
          eServiceId,
        },
      });
    },
    updateDraftDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      updateEServiceDescriptorSeed: bffApi.UpdateEServiceDescriptorSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating draft descriptor ${descriptorId} of EService ${eServiceId}`
      );
      const { id } = await catalogProcessClient.updateDraftDescriptor(
        updateEServiceDescriptorSeed,
        {
          headers,
          params: {
            descriptorId,
            eServiceId,
          },
        }
      );
      return { id };
    },
    updateDraftDescriptorTemplateInstance: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      updateEServiceDescriptorSeed: bffApi.UpdateEServiceDescriptorTemplateInstanceSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating draft descriptor ${descriptorId} of EService ${eServiceId} template instance`
      );
      const { id } =
        await catalogProcessClient.updateDraftDescriptorTemplateInstance(
          updateEServiceDescriptorSeed,
          {
            headers,
            params: {
              descriptorId,
              eServiceId,
            },
          }
        );
      return { id };
    },
    deleteEServiceDocumentById: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Deleting document ${documentId} of descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.deleteEServiceDocumentById(undefined, {
        params: {
          eServiceId,
          descriptorId,
          documentId,
        },
        headers,
      });
    },
    cloneEServiceByDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedEServiceDescriptor> => {
      logger.info(
        `Cloning EService ${eServiceId} by descriptor ${descriptorId}`
      );
      const eService = await catalogProcessClient.cloneEServiceByDescriptor(
        undefined,
        {
          params: {
            eServiceId,
            descriptorId,
          },
          headers,
        }
      );
      const eServiceDescriptorId = eService.descriptors.at(0)?.id;
      if (!eServiceDescriptorId) {
        throw missingDescriptorInClonedEservice(eService.id);
      }
      return { id: eService.id, descriptorId: eServiceDescriptorId };
    },
    activateDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Activating descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.activateDescriptor(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    updateDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorQuotasSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating descriptor ${descriptorId} of EService ${eServiceId}`
      );
      return await catalogProcessClient.updateDescriptor(seed, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },

    scheduleArchiveEserviceDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.GracePeriodDaysSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Scheduling descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.scheduleEServiceDescriptorArchiving(seed, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },

    cancelEServiceDescriptorArchiving: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Schedule interruption for descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.cancelEServiceDescriptorArchiving(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },

    cancelEServiceArchiving: async (
      eServiceId: EServiceId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Canceling archiving for EService ${eServiceId}`);
      await catalogProcessClient.cancelScheduleArchiveEservice(undefined, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    approveDelegatedEServiceArchiving: async (
      eServiceId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Approving delegated archiving request for EService ${eServiceId}`
      );
      await catalogProcessClient.approveDelegatedEServiceArchiving(undefined, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    rejectDelegatedEServiceArchiving: async (
      eServiceId: EServiceId,
      body: catalogApi.RejectDelegatedEServiceArchivingSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Rejecting delegated archiving request for EService ${eServiceId}`
      );
      await catalogProcessClient.rejectDelegatedEServiceArchiving(body, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    submitDelegatedEServiceArchiving: async (
      eServiceId: EServiceId,
      seed: catalogApi.EServiceArchivingSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Submitting delegated archiving for EService ${eServiceId}`);
      await catalogProcessClient.submitDelegatedEServiceArchiving(seed, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    cancelDelegatedEServiceArchiving: async (
      eServiceId: EServiceId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Canceling delegated archiving request for EService ${eServiceId}`
      );
      await catalogProcessClient.cancelDelegatedEServiceArchiving(undefined, {
        headers,
        params: {
          eServiceId,
        },
      });
    },
    submitDelegatedDescriptorArchiving: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.GracePeriodDaysSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Submitting delegated archiving for descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.submitDelegatedDescriptorArchiving(seed, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    cancelDelegatedDescriptorArchiving: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Canceling delegated archiving request for descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.cancelDelegatedDescriptorArchiving(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    approveDelegatedDescriptorArchiving: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Approving delegated archiving request for descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.approveDelegatedDescriptorArchiving(
        undefined,
        {
          headers,
          params: {
            eServiceId,
            descriptorId,
          },
        }
      );
    },
    rejectDelegatedDescriptorArchiving: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      body: catalogApi.RejectDelegatedDescriptorArchivingSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Rejecting delegated archiving request for descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.rejectDelegatedDescriptorArchiving(body, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    updateAgreementApprovalPolicy: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceDescriptorAgreementApprovalPolicySeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating descriptor ${descriptorId} agreementApprovalPolicy of EService ${eServiceId}`
      );

      return await catalogProcessClient.updateAgreementApprovalPolicy(seed, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    publishDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Publishing descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.publishDescriptor(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    suspendDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Suspending descriptor ${descriptorId} of EService ${eServiceId}`
      );
      await catalogProcessClient.suspendDescriptor(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    updateEServiceDocumentById: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      documentId: EServiceDocumentId,
      updateEServiceDescriptorDocumentSeed: bffApi.UpdateEServiceDescriptorDocumentSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<catalogApi.EServiceDoc> => {
      logger.info(
        `Updating document ${documentId} of descriptor ${descriptorId} of EService ${eServiceId}`
      );
      return await catalogProcessClient.updateEServiceDocumentById(
        updateEServiceDescriptorDocumentSeed,
        {
          params: {
            eServiceId,
            descriptorId,
            documentId,
          },
          headers,
        }
      );
    },
    exportEServiceDescriptor: async (
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      { authData, headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.FileResource> => {
      logger.info(
        `Exporting descriptor ${descriptorId} of EService ${eserviceId}`
      );
      const requesterId = authData.organizationId;

      const eservice = await catalogProcessClient.getEServiceById({
        params: {
          eServiceId: eserviceId,
        },
        headers,
      });

      assertEServiceNotTemplateInstance(eservice);

      assertRequesterIsProducer(requesterId, eservice);
      await assertNotDelegatedEservice(
        delegationProcessClient,
        headers,
        requesterId,
        eserviceId
      );

      const zipFolderName = `${eservice.id}_${descriptorId}`;
      const zipFile = await createDescriptorDocumentZipFile(
        bffConfig.eserviceDocumentsContainer,
        fileManager,
        logger,
        zipFolderName,
        eservice,
        descriptorId
      );

      const zipFilePath = `${bffConfig.exportEservicePath}/${requesterId}`;
      const zipFileName = `${zipFolderName}.zip`;
      await fileManager.storeBytes(
        {
          bucket: bffConfig.exportEserviceContainer,
          path: zipFilePath,
          name: zipFileName,
          content: Buffer.from(zipFile),
        },
        logger
      );

      const url = await fileManager.generateGetPresignedUrl(
        bffConfig.exportEserviceContainer,
        zipFilePath,
        zipFileName,
        bffConfig.presignedUrlGetDurationMinutes
      );

      return {
        filename: zipFileName,
        url,
      };
    },
    generatePutPresignedUrl: async (
      filename: string,
      { authData, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.PresignedUrl> => {
      logger.info(
        `Generating presigned url for file ${filename} for organization ${authData.organizationId}`
      );
      const path = `${bffConfig.importEservicePath}/${authData.organizationId}`;
      const url = await fileManager.generatePutPresignedUrl(
        bffConfig.importEserviceContainer,
        path,
        filename,
        bffConfig.presignedUrlPutDurationMinutes
      );

      return {
        url,
      };
    },
    importEService: async (
      fileResource: bffApi.FileResource,
      context: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedEServiceDescriptor> => {
      const { logger, authData, headers } = context;
      logger.info(
        `Importing EService for organization ${authData.organizationId}`
      );
      const tenantId = authData.organizationId;
      const zipFile = await fileManager.get(
        config.importEserviceContainer,
        `${config.importEservicePath}/${tenantId}/${fileResource.filename}`,
        logger
      );

      const zip = new AdmZip(Buffer.from(zipFile));

      const entries = zip.getEntries();
      const topLevelSegments = new Set(
        entries.map((e) => e.entryName.split("/")[0])
      );
      const rootFolderPrefix =
        topLevelSegments.size === 1 &&
        entries.every((e) => e.entryName.includes("/"))
          ? `${[...topLevelSegments][0]}/`
          : "";

      const entriesMap = entries.reduce((map, entry) => {
        map.set(entry.entryName.replace(rootFolderPrefix, ""), entry);
        return map;
      }, new Map<string, AdmZip.IZipEntry>());
      entriesMap.delete("");

      const configurationEntry = entriesMap.get("configuration.json");
      if (!configurationEntry) {
        throw invalidZipStructure("Error reading configuration.json");
      }

      const jsonContent = configurationEntry.getData().toString("utf8");
      const { data: importedEservice, error } = ConfigurationEservice.safeParse(
        JSON.parse(jsonContent)
      );

      if (error) {
        throw invalidZipStructure("Error decoding configuration.json");
      }
      const docsPath = importedEservice.descriptor.docs.map((doc) =>
        entriesMap.get(doc.path)?.getData()
      );
      if (docsPath.some((doc) => doc === undefined)) {
        throw invalidZipStructure("Error reading docs");
      }

      const descriptorInterface = importedEservice.descriptor.interface;
      const asyncExchangeCallbackInterface =
        importedEservice.descriptor.asyncExchangeCallbackInterface;

      if (
        descriptorInterface &&
        entriesMap.get(descriptorInterface.path) === undefined
      ) {
        throw invalidZipStructure("Error reading interface");
      }

      if (
        asyncExchangeCallbackInterface &&
        entriesMap.get(asyncExchangeCallbackInterface.path) === undefined
      ) {
        throw invalidZipStructure(
          "Error reading async exchange callback interface"
        );
      }

      const allowedFiles = [
        "configuration.json",
        "documents/",
        `${ASYNC_EXCHANGE_CALLBACK_INTERFACE_FOLDER}/`,
        importedEservice.descriptor.interface?.path,
        importedEservice.descriptor.asyncExchangeCallbackInterface?.path,
        ...importedEservice.descriptor.docs.map((doc) => doc.path),
      ].filter(
        (path: string | undefined): path is string => path !== undefined
      );

      const filePaths = Array.from(entriesMap.keys());

      const difference = filePaths.filter(
        (item) => !allowedFiles.includes(item)
      );
      if (difference.length > 0) {
        throw invalidZipStructure(
          `Not allowed files found: ${difference.join(", ")}`
        );
      }

      const eserviceSeed: catalogApi.EServiceSeed = {
        name: importedEservice.name,
        description: importedEservice.description,
        technology: importedEservice.technology,
        mode: importedEservice.mode,
        asyncExchange: importedEservice.asyncExchange,
        descriptor: {
          description: importedEservice.descriptor.description,
          audience: importedEservice.descriptor.audience,
          voucherLifespan: importedEservice.descriptor.voucherLifespan,
          dailyCallsPerConsumer:
            importedEservice.descriptor.dailyCallsPerConsumer,
          dailyCallsTotal: importedEservice.descriptor.dailyCallsTotal,
          agreementApprovalPolicy:
            importedEservice.descriptor.agreementApprovalPolicy,
        },
        isSignalHubEnabled: importedEservice.isSignalHubEnabled,
        isConsumerDelegable: importedEservice.isConsumerDelegable,
        isClientAccessDelegable: importedEservice.isClientAccessDelegable,
      };

      const pollEServiceById = createPollingByCondition(() =>
        catalogProcessClient.getEServiceById({
          params: {
            eServiceId: eservice.id,
          },
          headers,
        })
      );

      const eservice = await catalogProcessClient.createEService(eserviceSeed, {
        headers,
      });
      await pollEServiceById({
        condition: (result) => result.descriptors.length > 0,
      });

      if (importedEservice.descriptor.asyncExchangeProperties) {
        await catalogProcessClient.updateDraftDescriptor(
          {
            description: importedEservice.descriptor.description,
            audience: importedEservice.descriptor.audience,
            voucherLifespan: importedEservice.descriptor.voucherLifespan,
            dailyCallsPerConsumer:
              importedEservice.descriptor.dailyCallsPerConsumer,
            dailyCallsTotal: importedEservice.descriptor.dailyCallsTotal,
            agreementApprovalPolicy:
              importedEservice.descriptor.agreementApprovalPolicy,
            attributes: {
              certified: [],
              declared: [],
              verified: [],
            },
            asyncExchangeProperties:
              importedEservice.descriptor.asyncExchangeProperties,
          },
          {
            headers,
            params: {
              eServiceId: eservice.id,
              descriptorId: eservice.descriptors[0].id,
            },
          }
        );
        await pollEServiceById({
          condition: (result) =>
            result.descriptors.some(
              (descriptor) =>
                descriptor.id === eservice.descriptors[0].id &&
                descriptor.asyncExchangeProperties !== undefined
            ),
        });
      }

      for (const riskAnalysis of importedEservice.riskAnalysis) {
        try {
          await catalogProcessClient.createRiskAnalysis(
            toBffCatalogApiEserviceRiskAnalysisSeed(riskAnalysis),
            {
              headers,
              params: {
                eServiceId: eservice.id,
              },
            }
          );
        } catch (error) {
          await catalogProcessClient.deleteEService(undefined, {
            headers: context.headers,
            params: {
              eServiceId: eservice.id,
            },
          });
          throw error;
        }
        await pollEServiceById({
          condition: (result) => result.riskAnalysis.length > 0,
        });
      }

      const createEserviceDocumentRequest = async (
        documentId: string,
        fileName: string,
        filePath: string,
        prettyName: string,
        kind: "INTERFACE" | "DOCUMENT" | "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
        serverUrls: string[],
        contentType: string,
        checksum: string
      ) =>
        await catalogProcessClient.createEServiceDocument(
          {
            documentId,
            prettyName,
            fileName,
            filePath,
            kind,
            contentType,
            checksum,
            serverUrls,
          },
          {
            headers: context.headers,
            params: {
              eServiceId: eservice.id,
              descriptorId: descriptor.id,
            },
          }
        );

      const descriptor = eservice.descriptors[0];
      if (descriptorInterface) {
        await verifyAndCreateImportedDocument(
          fileManager,
          unsafeBrandId(eservice.id),
          apiTechnologyToTechnology(eservice.technology),
          entriesMap,
          descriptorInterface,
          "INTERFACE",
          createEserviceDocumentRequest,
          config.eserviceDocumentsContainer,
          config.eserviceDocumentsPath,
          {
            maxFileSizeBytes: config.maxFileSizeBytes,
            maxInterfaceFileSizeBytes: config.maxInterfaceFileSizeBytes,
          },
          context.logger
        );
      }
      await pollEServiceById({
        condition: (result) =>
          result.descriptors.some(
            (d) => d.id === descriptor.id && d.interface !== undefined
          ),
      });

      if (asyncExchangeCallbackInterface) {
        await verifyAndCreateImportedDocument(
          fileManager,
          unsafeBrandId(eservice.id),
          apiTechnologyToTechnology(eservice.technology),
          entriesMap,
          asyncExchangeCallbackInterface,
          "ASYNC_EXCHANGE_CALLBACK_INTERFACE",
          createEserviceDocumentRequest,
          config.eserviceDocumentsContainer,
          config.eserviceDocumentsPath,
          {
            maxFileSizeBytes: config.maxFileSizeBytes,
            maxInterfaceFileSizeBytes: config.maxInterfaceFileSizeBytes,
          },
          context.logger
        );
        await pollEServiceById({
          condition: (result) =>
            result.descriptors.some(
              (d) =>
                d.id === descriptor.id &&
                d.asyncExchangeCallbackInterface !== undefined
            ),
        });
      }

      for (const doc of importedEservice.descriptor.docs) {
        await verifyAndCreateImportedDocument(
          fileManager,
          unsafeBrandId(eservice.id),
          apiTechnologyToTechnology(eservice.technology),
          entriesMap,
          doc,
          "DOCUMENT",
          createEserviceDocumentRequest,
          config.eserviceDocumentsContainer,
          config.eserviceDocumentsPath,
          {
            maxFileSizeBytes: config.maxFileSizeBytes,
            maxInterfaceFileSizeBytes: config.maxInterfaceFileSizeBytes,
          },
          context.logger
        );
        await pollEServiceById({
          condition: (result) =>
            result.descriptors.some(
              (d) =>
                d.id === descriptor.id &&
                d.docs.some((d) => d.prettyName === doc.prettyName)
            ),
        });
      }

      return {
        id: eservice.id,
        descriptorId: eservice.descriptors[0].id,
      };
    },
    approveDelegatedEServiceDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Approving e-service ${eServiceId} version ${descriptorId}`);
      await catalogProcessClient.approveDelegatedEServiceDescriptor(undefined, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    rejectDelegatedEServiceDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: EServiceId,
      body: catalogApi.RejectDelegatedEServiceDescriptorSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(`Rejecting e-service ${eServiceId} version ${descriptorId}`);
      await catalogProcessClient.rejectDelegatedEServiceDescriptor(body, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    updateDescriptorAttributes: async (
      eServiceId: EServiceId,
      descriptorId: EServiceId,
      body: bffApi.DescriptorAttributesSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<void> => {
      logger.info(
        `Updating attributes of Descriptor ${descriptorId} for EService ${eServiceId}`
      );
      await catalogProcessClient.updateDescriptorAttributes(body, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    upgradeEServiceInstance: async (
      eServiceId: EServiceId,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Upgrading EService ${eServiceId} to latest template version `
      );
      const { id } = await catalogProcessClient.upgradeEServiceInstance(
        undefined,
        {
          headers,
          params: {
            eServiceId,
          },
        }
      );

      return { id };
    },
    createEServiceInstanceFromTemplate: async (
      templateId: EServiceTemplateId,
      seed: bffApi.InstanceEServiceSeed,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedEServiceDescriptor> => {
      logger.info(`Creating EService from template ${templateId}`);

      const eService =
        await catalogProcessClient.createEServiceInstanceFromTemplate(seed, {
          headers,
          params: {
            templateId,
          },
        });

      return {
        id: eService.id,
        descriptorId: eService.descriptors[0].id,
      };
    },
    getEServiceTemplateInstances: async (
      eServiceTemplateId: EServiceTemplateId,
      producerName: string | undefined,
      states: bffApi.EServiceDescriptorState[],
      offset: number,
      limit: number,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.EServiceTemplateInstances> => {
      logger.info(
        `Retrieving EService template ${eServiceTemplateId} instances with state=${states} producerName=${producerName} offset=${offset} limit=${limit}`
      );

      // This assures that the template exists
      await retrieveEServiceTemplate(
        eServiceTemplateId,
        eserviceTemplateProcessClient,
        headers
      );

      const tenants = producerName
        ? await getAllFromPaginated((offset, limit) =>
            tenantProcessClient.tenant.getTenants({
              queries: {
                name: producerName,
                offset,
                limit,
              },
              headers,
            })
          )
        : [];

      const tenantsMap = new Map(tenants.map((t) => [t.id, t]));
      const tenantsIds = Array.from(tenantsMap.keys());

      if (producerName && tenantsIds.length === 0) {
        return {
          results: [],
          pagination: {
            offset,
            limit,
            totalCount: 0,
          },
        };
      }

      const defaultStates: catalogApi.EServiceDescriptorState[] = [
        catalogApi.EServiceDescriptorState.Values.PUBLISHED,
        catalogApi.EServiceDescriptorState.Values.SUSPENDED,
        catalogApi.EServiceDescriptorState.Values.ARCHIVED,
        catalogApi.EServiceDescriptorState.Values.DEPRECATED,
      ];

      const { results, totalCount } = await catalogProcessClient.getEServices({
        headers,
        queries: {
          producersIds: tenantsIds,
          templatesIds: [eServiceTemplateId],
          states: states.length === 0 ? defaultStates : states,
          offset,
          limit,
        },
      });

      const enhanceTemplateInstance = async (
        eservice: catalogApi.EService
      ): Promise<bffApi.EServiceTemplateInstance> => {
        const producer =
          tenantsMap.get(eservice.producerId) ??
          (await tenantProcessClient.tenant.getTenant({
            headers,
            params: {
              id: eservice.producerId,
            },
          }));

        tenantsMap.set(eservice.producerId, producer);

        return toBffEServiceTemplateInstance(eservice, producer);
      };

      return {
        results: await Promise.all(results.map(enhanceTemplateInstance)),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    getMyEServiceTemplateInstances: async (
      eServiceTemplateId: EServiceTemplateId,
      offset: number,
      limit: number,
      { logger, headers, authData }: WithLogger<BffAppContext>
    ): Promise<bffApi.EServiceTemplateInstances> => {
      logger.info(
        `Retrieving EService template ${eServiceTemplateId} instances for the producer, with offset=${offset} limit=${limit}`
      );

      // This assures that the template exists
      await retrieveEServiceTemplate(
        eServiceTemplateId,
        eserviceTemplateProcessClient,
        headers
      );

      const { results, totalCount } = await catalogProcessClient.getEServices({
        headers,
        queries: {
          producersIds: [authData.organizationId],
          templatesIds: [eServiceTemplateId],
          offset,
          limit,
        },
      });

      const tenantsMap = new Map<string, tenantApi.Tenant>();

      const enhanceTemplateInstanceForProducer = async (
        eservice: catalogApi.EService
      ): Promise<bffApi.EServiceTemplateInstance> => {
        const producer =
          tenantsMap.get(eservice.producerId) ??
          (await tenantProcessClient.tenant.getTenant({
            headers,
            params: {
              id: eservice.producerId,
            },
          }));

        tenantsMap.set(eservice.producerId, producer);

        return toBffEServiceTemplateInstance(eservice, producer, true);
      };

      return {
        results: await Promise.all(
          results.map(enhanceTemplateInstanceForProducer)
        ),
        pagination: {
          offset,
          limit,
          totalCount,
        },
      };
    },
    addEServiceTemplateInstanceInterfaceRest: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      eserviceInstanceInterfaceData: bffApi.TemplateInstanceInterfaceRESTSeed,
      { headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      await catalogProcessClient.addEServiceTemplateInstanceInterfaceRest(
        eserviceInstanceInterfaceData,
        {
          headers,
          params: {
            eServiceId,
            descriptorId,
          },
        }
      );

      return { id: descriptorId };
    },
    addEServiceTemplateInstanceInterfaceSoap: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      eserviceInstanceInterfaceData: bffApi.TemplateInstanceInterfaceSOAPSeed,
      { headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      await catalogProcessClient.addEServiceTemplateInstanceInterfaceSoap(
        eserviceInstanceInterfaceData,
        {
          headers,
          params: {
            eServiceId,
            descriptorId,
          },
        }
      );

      return { id: descriptorId };
    },
    async isEServiceNameAvailable(
      name: string,
      { headers, logger, authData }: WithLogger<BffAppContext>
    ): Promise<boolean> {
      logger.info(
        `Checking e-service name availability ${name} for producer ${authData.organizationId}`
      );

      const eservices = await getAllFromPaginated((offset, limit) =>
        catalogProcessClient.getEServices({
          headers,
          queries: {
            limit,
            offset,
            producersIds: [authData.organizationId],
            name,
          },
        })
      );

      const eserviceTemplates = await getAllFromPaginated((offset, limit) =>
        eserviceTemplateProcessClient.getEServiceTemplates({
          headers,
          queries: {
            limit,
            offset,
            name,
          },
        })
      );

      return ![...eserviceTemplates, ...eservices].some(
        (e) => e.name.toLowerCase() === name.toLowerCase()
      );
    },
    updateTemplateInstanceDescriptor: async (
      eServiceId: EServiceId,
      descriptorId: DescriptorId,
      seed: catalogApi.UpdateEServiceTemplateInstanceDescriptorQuotasSeed,
      { logger, headers }: WithLogger<BffAppContext>
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Updating template instance descriptor ${descriptorId} of EService ${eServiceId}`
      );
      return await catalogProcessClient.updateTemplateInstanceDescriptor(seed, {
        headers,
        params: {
          eServiceId,
          descriptorId,
        },
      });
    },
    updateEServiceInstanceLabel: async (
      { headers, logger }: WithLogger<BffAppContext>,
      eServiceId: EServiceId,
      seed: bffApi.EServiceInstanceLabelUpdateSeed
    ): Promise<bffApi.CreatedResource> => {
      logger.info(
        `Update instance label for E-Service with id = ${eServiceId} to ${seed.instanceLabel}`
      );
      const eservice =
        await catalogProcessClient.updateEServiceInstanceLabelAfterPublication(
          seed,
          {
            headers,
            params: {
              eServiceId,
            },
          }
        );
      return { id: eservice.id };
    },
  };
}

export type CatalogService = ReturnType<typeof catalogServiceBuilder>;
