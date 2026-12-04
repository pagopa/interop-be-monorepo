/* eslint-disable functional/immutable-data */
/* eslint-disable max-params */
import {
  agreementApi,
  attributeRegistryApi,
  bffApi,
  catalogApi,
  tenantApi,
} from "pagopa-interop-api-clients";
import { getRulesetExpiration } from "pagopa-interop-commons";
import {
  Descriptor,
  EServiceAttribute,
  Technology,
  technology,
  unsafeBrandId,
} from "pagopa-interop-models";
import { match } from "ts-pattern";

import { attributeNotExists } from "../model/errors.js";
import {
  getLastArchivingRequest,
  getLatestActiveDescriptor,
  getLatestTenantContactEmail,
  getValidDescriptor,
} from "../model/modelMappingUtils.js";
import { ConfigurationRiskAnalysis } from "../model/types.js";
import {
  hasCertifiedAttributes,
  isAgreementSubscribed,
  isInvalidDescriptor,
  isRequesterEserviceProducer,
  isValidDescriptor,
} from "../services/validators.js";
import { toBffCompactAgreement } from "./agreementApiConverter.js";
import { toBffApiParentTenants } from "./tenantApiConverter.js";

export function toBffProducerDashboard(
  dashboard: catalogApi.ProducerDashboardEServices
): bffApi.ProducerDashboard {
  return {
    eservices: dashboard.eservices,
    pendingAgreements: dashboard.pendingAgreements,
    waitingForApprovalPurposes: dashboard.waitingForApprovalPurposes,
    activeAgreements: dashboard.activeAgreements,
    alignment: dashboard.alignment,
    averageActivePurposesPerEService:
      dashboard.averageActivePurposesPerEService,
  };
}

export function toEserviceCatalogProcessQueryParams(
  queryParams: bffApi.BffGetCatalogQueryParam
): catalogApi.GetEServicesQueryParams {
  return {
    ...queryParams,
    eservicesIds: [],
    consumersIds: [],
    name: queryParams.q,
    templatesIds: [],
  };
}

export function toCompactCatalogEServicesQueryParams(
  queryParams: bffApi.BffGetCompactCatalogEServicesQueryParam
): catalogApi.GetEServicesQueryParams {
  return {
    ...queryParams,
    name: queryParams.q,
    eservicesIds: [],
    producersIds: [],
    attributesIds: [],
    consumersIds: [],
    templatesIds: [],
  };
}

export function toCompactCatalogEService(
  eservice: catalogApi.EService,
  producerTenant: tenantApi.Tenant,
  activeDescriptor?: catalogApi.EServiceDescriptor
): bffApi.CompactCatalogEService {
  return {
    id: eservice.id,
    name: eservice.name,
    producer: {
      id: producerTenant.id,
      name: producerTenant.name,
    },
    personalData: eservice.personalData,
    activeDescriptor: activeDescriptor
      ? toCompactDescriptor(activeDescriptor)
      : undefined,
  };
}

export function toBffCatalogTenant(
  organization: tenantApi.Tenant,
  hasNotifications?: boolean
): bffApi.CatalogTenant {
  return {
    id: organization.id,
    name: organization.name,
    hasUnreadNotifications: hasNotifications || false,
    selfcareId: organization.selfcareId,
    subUnitType: organization.subUnitType,
    parentTenants: toBffApiParentTenants(organization.parentTenants),
  };
}

export const toBffCatalogQueryTemplateInstancesGroup = (
  group: catalogApi.CatalogTemplateInstancesGroupQueryResult
): bffApi.CatalogTemplateInstancesGroupQueryResult => ({
  id: group.id,
  name: group.name,
  description: group.description,
  numInstances: group.numInstances,
  resultType: "template",
});

export function toBffCatalogApiEService(
  eservice: catalogApi.EService,
  producerTenant: tenantApi.Tenant,
  isRequesterEqProducer: boolean,
  hasNotifications: boolean,
  activeDescriptor?: catalogApi.EServiceDescriptor
): bffApi.CatalogEService {
  const partialEnhancedEservice = {
    id: eservice.id,
    name: eservice.name,
    description: eservice.description,
    producer: {
      id: eservice.producerId,
      name: producerTenant.name,
      selfcareId: producerTenant.selfcareId,
      subUnitType: producerTenant.subUnitType,
      parentTenants: toBffApiParentTenants(producerTenant.parentTenants),
    },
    isMine: isRequesterEqProducer,
  };

  return {
    ...partialEnhancedEservice,
    ...(activeDescriptor
      ? {
          activeDescriptor: {
            id: activeDescriptor.id,
            version: activeDescriptor.version,
            audience: activeDescriptor.audience,
            state: activeDescriptor.state,
            archivableOn: activeDescriptor.archivingSchedule?.archivableOn,
          },
        }
      : {}),
    hasUnreadNotifications: hasNotifications,
    personalData: eservice.personalData,
    asyncExchange: eservice.asyncExchange,
  };
}

export async function toBffCatalogDescriptorEService(
  eservice: catalogApi.EService,
  descriptor: catalogApi.EServiceDescriptor,
  producerTenant: tenantApi.Tenant,
  agreements: agreementApi.Agreement[],
  requesterTenant: tenantApi.Tenant,
  consumerDelegators: tenantApi.Tenant[],
  hasProducerKeychain: boolean,
  hasProducerKeychainKeys: boolean
): Promise<bffApi.CatalogDescriptorEService> {
  const activeDescriptor = getLatestActiveDescriptor(eservice);
  return {
    id: eservice.id,
    name: eservice.name,
    producer: {
      id: producerTenant.id,
      name: producerTenant.name,
      kind: producerTenant.kind,
      subUnitType: producerTenant.subUnitType,
      parentTenants: toBffApiParentTenants(producerTenant.parentTenants),
    },
    description: eservice.description,
    technology: eservice.technology,
    descriptors: getValidDescriptor(eservice).map(toCompactDescriptor),
    agreements: agreements.map((agreement) =>
      toBffCompactAgreement(agreement, eservice)
    ),
    isMine: isRequesterEserviceProducer(requesterTenant.id, eservice),
    hasCertifiedAttributes: [requesterTenant, ...consumerDelegators].some(
      (t) => hasCertifiedAttributes(descriptor, t)
      /* True in case:
      - the requester has the certified attributes required to consume the eservice, or
      - the requester is the delegated consumer for the eservice and
        the delegator has the certified attributes required to consume the eservice */
    ),
    isSubscribed: agreements.some((agreement) =>
      isAgreementSubscribed(agreement)
    ),
    activeDescriptor: activeDescriptor
      ? toCompactDescriptor(activeDescriptor)
      : undefined,
    mail: getLatestTenantContactEmail(producerTenant),
    mode: eservice.mode,
    riskAnalysis: eservice.riskAnalysis.map((ra) =>
      toBffCatalogApiEserviceRiskAnalysis(ra, undefined)
    ),
    isSignalHubEnabled: eservice.isSignalHubEnabled,
    isConsumerDelegable: eservice.isConsumerDelegable,
    isClientAccessDelegable: eservice.isClientAccessDelegable,
    personalData: eservice.personalData,
    archivingReason: eservice.archivingReason,
    asyncExchange: eservice.asyncExchange,
    hasProducerKeychain,
    hasProducerKeychainKeys,
  };
}

function toBffCatalogApiDescriptorAttribute(
  attributesById: Map<
    attributeRegistryApi.Attribute["id"],
    attributeRegistryApi.Attribute
  >,
  attribute: catalogApi.Attribute
): bffApi.DescriptorAttribute {
  const foundAttribute = attributesById.get(attribute.id);
  if (!foundAttribute) {
    throw attributeNotExists(unsafeBrandId(attribute.id));
  }

  return {
    id: attribute.id,
    name: foundAttribute.name,
    description: foundAttribute.description,
    explicitAttributeVerification: attribute.explicitAttributeVerification,
    kind: toBffAttributeKind(foundAttribute.kind),
    ...(attribute.dailyCallsPerConsumer !== undefined
      ? { dailyCallsPerConsumer: attribute.dailyCallsPerConsumer }
      : {}),
    ...(attribute.discreteConfig !== undefined
      ? { discreteConfig: attribute.discreteConfig }
      : {}),
  };
}

const toBffAttributeKind = (
  kind: attributeRegistryApi.AttributeKind
): bffApi.AttributeKind =>
  match<attributeRegistryApi.AttributeKind, bffApi.AttributeKind>(kind)
    .with("CERTIFIED", () => "CERTIFIED")
    .with("CERTIFIED_DISCRETE", () => "CERTIFIED_DISCRETE")
    .with("DECLARED", () => "DECLARED")
    .with("VERIFIED", () => "VERIFIED")
    .exhaustive();

export function toBffCatalogApiDescriptorDoc(
  document: catalogApi.EServiceDoc
): bffApi.EServiceDoc {
  return {
    id: document.id,
    name: document.name,
    contentType: document.contentType,
    prettyName: document.prettyName,
    checksum: document.checksum,
  };
}

export function toBffCatalogApiEserviceRiskAnalysis(
  riskAnalysis: catalogApi.EServiceRiskAnalysis,
  rulesetExpiration: string | undefined
): bffApi.EServiceRiskAnalysis {
  const answers: bffApi.RiskAnalysisForm["answers"] =
    riskAnalysis.riskAnalysisForm.singleAnswers
      .concat(
        riskAnalysis.riskAnalysisForm.multiAnswers.flatMap((multiAnswer) =>
          multiAnswer.values.map((answerValue) => ({
            id: multiAnswer.id,
            value: answerValue,
            key: multiAnswer.key,
          }))
        )
      )
      .reduce((answers: bffApi.RiskAnalysisForm["answers"], answer) => {
        const key = answer.key;
        if (!answers[key]) {
          answers[key] = [];
        }

        if (answer.value) {
          answers[key] = [...answers[key], answer.value];
        } else {
          answers[key] = [];
        }

        return answers;
      }, {});

  const riskAnalysisForm: bffApi.RiskAnalysisForm = {
    riskAnalysisId: riskAnalysis.id,
    version: riskAnalysis.riskAnalysisForm.version,
    answers,
  };

  return {
    id: riskAnalysis.id,
    name: riskAnalysis.name,
    createdAt: riskAnalysis.createdAt,
    riskAnalysisForm,
    rulesetExpiration,
  };
}

export function toBffCatalogApiEserviceRiskAnalysisSeed(
  riskAnalysis: ConfigurationRiskAnalysis
): bffApi.EServiceRiskAnalysisSeed {
  const answers: bffApi.RiskAnalysisForm["answers"] =
    riskAnalysis.riskAnalysisForm.singleAnswers
      .concat(
        riskAnalysis.riskAnalysisForm.multiAnswers.flatMap((multiAnswer) =>
          multiAnswer.values.map((answerValue) => ({
            value: answerValue,
            key: multiAnswer.key,
          }))
        )
      )
      // eslint-disable-next-line sonarjs/no-identical-functions
      .reduce((answers: bffApi.RiskAnalysisForm["answers"], answer) => {
        const key = answer.key;
        if (!answers[key]) {
          answers[key] = [];
        }

        if (answer.value) {
          answers[key] = [...answers[key], answer.value];
        } else {
          answers[key] = [];
        }

        return answers;
      }, {});

  const riskAnalysisForm: bffApi.RiskAnalysisForm = {
    version: riskAnalysis.riskAnalysisForm.version,
    answers,
  };

  return {
    name: riskAnalysis.name,
    riskAnalysisForm,
  };
}

export async function enhanceEServiceToBffCatalogApiProducerDescriptorEService(
  eservice: catalogApi.EService,
  producer: tenantApi.Tenant,
  hasProducerKeychain: boolean,
  hasProducerKeychainKeys: boolean
): Promise<bffApi.ProducerDescriptorEService> {
  const producerMail = getLatestTenantContactEmail(producer);

  const notDraftDecriptors = eservice.descriptors
    .filter(isValidDescriptor)
    .map(toCompactDescriptor);

  const draftDescriptor = eservice.descriptors.find(isInvalidDescriptor);

  return {
    id: eservice.id,
    name: eservice.name,
    description: eservice.description,
    technology: eservice.technology,
    producer: {
      id: producer.id,
      tenantKind: producer.kind,
    },
    mode: eservice.mode,
    mail: producerMail && {
      address: producerMail.address,
      description: producerMail.description,
    },
    draftDescriptor: draftDescriptor
      ? toCompactDescriptor(draftDescriptor)
      : undefined,
    riskAnalysis: await enhanceEServiceRiskAnalysisArray(eservice.riskAnalysis),
    descriptors: notDraftDecriptors,
    hasProducerKeychain,
    hasProducerKeychainKeys,
    isSignalHubEnabled: eservice.isSignalHubEnabled,
    isConsumerDelegable: eservice.isConsumerDelegable,
    isClientAccessDelegable: eservice.isClientAccessDelegable,
    personalData: eservice.personalData,
    instanceLabel: eservice.instanceLabel,
    asyncExchange: eservice.asyncExchange,
    delegatedArchivingRequest: getLastArchivingRequest(
      eservice,
      eservice.descriptors
    ),
  };
}

export async function enhanceEServiceRiskAnalysisArray(
  riskAnalysisArray: catalogApi.EServiceRiskAnalysis[]
): Promise<bffApi.EServiceRiskAnalysis[]> {
  return riskAnalysisArray.map((riskAnalysis) =>
    toBffCatalogApiEserviceRiskAnalysis(
      riskAnalysis,
      getRulesetExpiration(
        riskAnalysis.riskAnalysisForm.tenantKind,
        riskAnalysis.riskAnalysisForm.version
      )?.toJSON()
    )
  );
}

function toEserviceAttribute(
  attributes: catalogApi.Attribute[]
): EServiceAttribute[] {
  return attributes.map((attribute) => ({
    ...attribute,
    id: unsafeBrandId(attribute.id),
  }));
}

export function descriptorAttributesFromApi(
  catalogApiDescriptorAttributes: catalogApi.EServiceDescriptor["attributes"]
): Descriptor["attributes"] {
  return {
    certified:
      catalogApiDescriptorAttributes.certified.map(toEserviceAttribute),
    declared: catalogApiDescriptorAttributes.declared.map(toEserviceAttribute),
    verified: catalogApiDescriptorAttributes.verified.map(toEserviceAttribute),
  };
}

function toBffCatalogApiDescriptorAttributeGroups(
  attributesById: Map<
    attributeRegistryApi.Attribute["id"],
    attributeRegistryApi.Attribute
  >,
  descriptorAttributesGroups: catalogApi.Attribute[][]
): bffApi.DescriptorAttribute[][] {
  return descriptorAttributesGroups.map((attributeGroup) =>
    attributeGroup.map((attribute) =>
      toBffCatalogApiDescriptorAttribute(attributesById, attribute)
    )
  );
}

export function toBffCatalogApiDescriptorAttributes(
  attributes: attributeRegistryApi.Attribute[],
  descriptorAttributes: catalogApi.Attributes
): bffApi.DescriptorAttributes {
  const attributesById = new Map(
    attributes.map((attribute) => [attribute.id, attribute])
  );

  return {
    certified: toBffCatalogApiDescriptorAttributeGroups(
      attributesById,
      descriptorAttributes.certified
    ),
    declared: toBffCatalogApiDescriptorAttributeGroups(
      attributesById,
      descriptorAttributes.declared
    ),
    verified: toBffCatalogApiDescriptorAttributeGroups(
      attributesById,
      descriptorAttributes.verified
    ),
  };
}

export function toCatalogCreateEServiceSeed(
  eServiceSeed: bffApi.EServiceSeed
): catalogApi.EServiceSeed {
  return {
    ...eServiceSeed,
    descriptor: {
      audience: [],
      voucherLifespan: 60,
      dailyCallsPerConsumer: 1,
      dailyCallsTotal: 10,
      agreementApprovalPolicy:
        catalogApi.AgreementApprovalPolicy.Values.AUTOMATIC,
    },
  };
}

export function toCompactEservice(
  eservice: catalogApi.EService,
  producer: tenantApi.Tenant
): bffApi.CompactEService {
  return {
    id: eservice.id,
    name: eservice.name,
    producer: {
      id: producer.id,
      name: producer.name,
      kind: producer.kind,
      subUnitType: producer.subUnitType,
      parentTenants: toBffApiParentTenants(producer.parentTenants),
    },
  };
}

export function toCompactDescriptor(
  descriptor: catalogApi.EServiceDescriptor
): bffApi.CompactDescriptor {
  return {
    id: descriptor.id,
    audience: descriptor.audience,
    state: descriptor.state,
    version: descriptor.version,
    templateVersionId: descriptor.templateVersionRef?.id,
    archivableOn: descriptor.archivingSchedule?.archivableOn,
  };
}

export function toCompactProducerDescriptor(
  descriptor: catalogApi.EServiceDescriptor,
  isRequesterProducerDelegate: boolean
): bffApi.CompactProducerDescriptor {
  return {
    id: descriptor.id,
    audience: descriptor.audience,
    state: descriptor.state,
    version: descriptor.version,
    requireCorrections:
      isRequesterProducerDelegate &&
      // The WAITING_FOR_APPROVAL state is not relevant for the producer descriptor's requireCorrections field,
      // so we don't consider it when determining whether corrections are required.
      descriptor.state === catalogApi.EServiceDescriptorState.Values.DRAFT &&
      descriptor.rejectionReasons &&
      descriptor.rejectionReasons.length > 0,
    archivableOn: descriptor.archivingSchedule?.archivableOn,
  };
}

export function toBffEServiceTemplateInstance(
  eservice: catalogApi.EService,
  producer: tenantApi.Tenant,
  showAllDescriptors: boolean = false
): bffApi.EServiceTemplateInstance {
  const descriptorsToInclude = (
    showAllDescriptors
      ? [...eservice.descriptors]
      : [...eservice.descriptors].filter(isValidDescriptor)
  )
    .sort((a, b) => Number(a.version) - Number(b.version))
    .map(toCompactDescriptor);

  return {
    id: eservice.id,
    name: eservice.name,
    producerId: producer.id,
    producerName: producer.name,
    producerSubUnitType: producer.subUnitType,
    producerParentTenants: toBffApiParentTenants(producer.parentTenants),
    latestDescriptor: descriptorsToInclude.at(-1),
    descriptors: descriptorsToInclude,
    instanceLabel: eservice.instanceLabel,
  };
}

export function toBffProducerEServiceMonitoringArchivingAgreements(
  archivingAgreements: catalogApi.ProducerEServiceMonitoringArchivingAgreements
): bffApi.ProducerEServiceMonitoringArchivingAgreements {
  return {
    eservice: {
      id: archivingAgreements.eservice.id,
      name: archivingAgreements.eservice.name,
    },
    version: archivingAgreements.version,
    otherVersions: archivingAgreements.otherVersions.map((v) => ({
      descriptorId: v.descriptorId,
      version: v.version,
    })),
    archivableOn: archivingAgreements.archivableOn,
    results: archivingAgreements.results.map((r) => ({
      agreement: { id: r.agreement.id, state: r.agreement.state },
      consumer: {
        id: r.consumer.id,
        name: r.consumer.name,
        kind: r.consumer.kind,
      },
      submittedAt: r.submittedAt,
    })),
    pagination: archivingAgreements.pagination,
  };
}

export function apiTechnologyToTechnology(
  input: catalogApi.EServiceTechnology
): Technology {
  return match<catalogApi.EServiceTechnology, Technology>(input)
    .with("REST", () => technology.rest)
    .with("SOAP", () => technology.soap)
    .exhaustive();
}

export function toBffMonitoringArchiving(
  archiving: catalogApi.MonitoringArchiving
): bffApi.MonitoringArchiving {
  return {
    results: archiving.results.map((r) => ({
      eservice: { id: r.eservice.id, name: r.eservice.name },
      descriptorId: r.descriptorId,
      version: r.version,
      consumersCount: r.consumersCount,
      archivableOn: r.archivableOn,
    })),
    pagination: archiving.pagination,
  };
}

export function toBffProducerDashboardConsumer(
  dashboard: catalogApi.ProducerDashboardConsumer
): bffApi.ProducerDashboardConsumer {
  return {
    consumer: dashboard.consumer && {
      id: dashboard.consumer.id,
      name: dashboard.consumer.name,
      kind: dashboard.consumer.kind,
    },
    eservicesCount: dashboard.eservicesCount,
    results: dashboard.results.map((r) => ({
      eservice: { id: r.eservice.id, name: r.eservice.name },
      descriptorId: r.descriptorId,
      version: r.version,
      agreement: { id: r.agreement.id, state: r.agreement.state },
      activePurposesCount: r.activePurposesCount,
      approvedDailyCalls: r.approvedDailyCalls,
    })),
    pagination: dashboard.pagination,
  };
}
