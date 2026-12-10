import { dateAtRomeZone } from "pagopa-interop-commons";
import {
  AgreementState,
  DelegationKind,
  DelegationState,
  DescriptorId,
  EServiceId,
  TenantId,
} from "pagopa-interop-models";

import {
  buildAgreementLink,
  buildEserviceLink,
  buildPurposeLink,
  buildReviewerRiskAnalysisLink,
  ReviewerRiskAnalysisPage,
  buildEserviceTemplateLinkToInstantiator,
  buildEserviceTemplateLinkToCreator,
  buildDelegationLink,
} from "../services/deeplinkBuilder.js";
import {
  ApprovedRiskAnalysisDigest,
  ArchivingDigest,
  ReviewerRiskAnalysisDigest,
  AttributeDigest,
  BaseDigest,
  DelegationArchivingRequestDigest,
  DelegatedEserviceDigest,
  DelegationDigest,
  ReceivedPurposeDigest,
  RejectedRiskAnalysisDigest,
} from "../services/digestDataService.js";
import {
  NewEservice,
  NewEserviceTemplate,
  PopularEserviceTemplate,
  VerifiedAssignedAttribute,
  VerifiedRevokedAttribute,
  CertifiedAssignedAttribute,
  CertifiedRevokedAttribute,
  ReadModelService,
  ReceivedAgreement,
  SentAgreement,
  SentPurpose,
  SentPurposeState,
  ReceivedPurpose,
  ReceivedPurposeState,
  ReceivedDelegation,
  WaitingForApprovalDelegatedDescriptor,
  ArchivingEservice,
  DelegatedArchivingRequest,
  ApprovedRiskAnalysisQueryResult,
  RejectedRiskAnalysisQueryResult,
  ReviewerRiskAnalysis,
} from "../services/readModelService.js";

// Module-level cache for descriptor IDs to avoid repeated readModelService calls
const descriptorIdCache = new Map<EServiceId, DescriptorId>();

/**
 * Gets the latest published descriptor IDs for e-services, using module-level cache.
 * Only calls readModelService for uncached IDs.
 */
async function getCachedDescriptorIds(
  eserviceIds: EServiceId[],
  readModelService: ReadModelService
): Promise<Map<EServiceId, DescriptorId>> {
  if (eserviceIds.length === 0) {
    return new Map();
  }

  const uncachedIds = eserviceIds.filter((id) => !descriptorIdCache.has(id));
  const cachedEntries: Array<[EServiceId, DescriptorId]> = eserviceIds
    .filter((id) => descriptorIdCache.has(id))
    .map((id) => [id, descriptorIdCache.get(id) as DescriptorId]);

  if (uncachedIds.length > 0) {
    const fetched =
      await readModelService.getLatestPublishedDescriptorIds(uncachedIds);
    fetched.forEach((value, key) => {
      descriptorIdCache.set(key, value);
    });
    return new Map([...cachedEntries, ...fetched.entries()]);
  }

  return new Map(cachedEntries);
}

type VerifiedAttribute = VerifiedAssignedAttribute | VerifiedRevokedAttribute;

type CertifiedAttribute =
  | CertifiedAssignedAttribute
  | CertifiedRevokedAttribute;

const UNKNOWN_NAME = "Unknown";

type EntityWithProducer = {
  entityProducerId: TenantId;
};

type EntityWithEService = {
  eserviceId: EServiceId;
};

type AgreementDigestReadModelService = Pick<
  ReadModelService,
  "getEServicesByIds" | "getTenantsByIds"
>;

/**
 * Enriches items with producer names by batching tenant lookups.
 */
async function enrichWithProducerNames<T extends EntityWithProducer>(
  items: T[],
  readModelService: ReadModelService
): Promise<Array<T & { entityProducerName: string }>> {
  if (items.length === 0) {
    return [];
  }

  const uniqueProducerIds = [...new Set(items.map((i) => i.entityProducerId))];
  const tenantDataMap =
    await readModelService.getTenantsByIds(uniqueProducerIds);
  return items.map((item) => ({
    ...item,
    entityProducerName:
      tenantDataMap.get(item.entityProducerId)?.name ?? UNKNOWN_NAME,
  }));
}

/**
 * Enriches items with e-service names by batching lookups.
 */
async function enrichWithEServiceNames<T extends EntityWithEService>(
  items: T[],
  readModelService: Pick<ReadModelService, "getEServicesByIds">
): Promise<Array<T & { eserviceName: string }>> {
  if (items.length === 0) {
    return [];
  }

  const uniqueEServiceIds = [...new Set(items.map((i) => i.eserviceId))];
  const eserviceNamesMap =
    await readModelService.getEServicesByIds(uniqueEServiceIds);
  return items.map((item) => ({
    ...item,
    eserviceName: eserviceNamesMap.get(item.eserviceId) ?? UNKNOWN_NAME,
  }));
}

/**
 * Common type for template data that can be converted to a digest.
 */
type TemplateDigestData = {
  eserviceTemplateName: string;
  totalCount: number;
};

/**
 * Generic converter for template data into a digest object.
 */
async function templateDataToBaseDigest<
  T extends TemplateDigestData & {
    eserviceTemplateId: string;
    eserviceTemplateVersionId: string;
  },
>(
  data: T[],
  readModelService: ReadModelService,
  selfcareId: string | null,
  getProducerId: (item: T) => TenantId,
  buildLink: (
    eserviceTemplateId: string,
    eserviceTemplateVersionId: string,
    selfcareId: string | null
  ) => string
): Promise<BaseDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const enrichedItems = await enrichWithProducerNames(
    data.map((item) => ({
      ...item,
      entityProducerId: getProducerId(item),
    })),
    readModelService
  );

  return {
    items: enrichedItems.map((template) => ({
      id: template.eserviceTemplateId,
      name: template.eserviceTemplateName,
      producerName: template.entityProducerName,
      link: buildLink(
        template.eserviceTemplateId,
        template.eserviceTemplateVersionId,
        selfcareId
      ),
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Transforms readmodel e-service template data into a digest object.
 */
export async function eserviceTemplateToBaseDigest(
  data: NewEserviceTemplate[],
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  return templateDataToBaseDigest(
    data,
    readModelService,
    selfcareId,
    (item) => item.eserviceTemplateProducerId,
    buildEserviceTemplateLinkToCreator
  );
}

/**
 * Transforms readmodel e-service data into a digest object.
 */
export async function eserviceToBaseDigest(
  data: NewEservice[],
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const enrichedItems = await enrichWithProducerNames(
    data.map((item) => ({
      ...item,
      entityProducerId: item.eserviceProducerId,
    })),
    readModelService
  );

  return {
    items: enrichedItems.map((eservice) => ({
      id: eservice.eserviceId,
      name: eservice.eserviceName,
      producerName: eservice.entityProducerName,
      link: buildEserviceLink(
        eservice.eserviceId,
        eservice.eserviceDescriptorId,
        selfcareId
      ),
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Transforms popular e-service template data into a digest object.
 * Note: producerName is not retrieved as the creator is the digest recipient.
 */
export async function popularEserviceTemplateToBaseDigest(
  data: PopularEserviceTemplate[],
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  return templateDataToBaseDigest(
    data,
    readModelService,
    selfcareId,
    (item) => item.eserviceTemplateCreatorId,
    buildEserviceTemplateLinkToInstantiator
  );
}

/**
 * Transforms archiving data (producer or consumer side, in-progress or imminent) into a digest object.
 */
export function archivingEservicesToDigest(
  data: ArchivingEservice[],
  selfcareId: string | null
): ArchivingDigest {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((item) => ({
      id: item.eserviceId,
      eserviceName: item.eserviceName,
      version: item.version,
      scope: item.scope,
      isEserviceScope: item.scope === "EService",
      archivableOn: dateAtRomeZone(new Date(item.archivableOn)),
      link: buildEserviceLink(item.eserviceId, item.descriptorId, selfcareId),
    })),
    totalCount: data[0].totalCount,
  };
}

export function reviewerRiskAnalysesToDigest(
  data: ReviewerRiskAnalysis[],
  selfcareId: string | null,
  page: ReviewerRiskAnalysisPage,
  descriptorIds: Map<EServiceId, DescriptorId> = new Map()
): ReviewerRiskAnalysisDigest {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((item) => {
      const descriptorId = descriptorIds.get(item.eserviceId);
      return {
        purposeTitle: item.purposeTitle,
        purposeLink: buildReviewerRiskAnalysisLink(
          item.purposeId,
          page,
          selfcareId
        ),
        eserviceName: item.eserviceName,
        eserviceLink: descriptorId
          ? buildEserviceLink(item.eserviceId, descriptorId, selfcareId)
          : undefined,
      };
    }),
    totalCount: data[0].totalCount,
  };
}

export async function reviewerRiskAnalysesWithEserviceLinkToDigest(
  data: ReviewerRiskAnalysis[],
  selfcareId: string | null,
  page: ReviewerRiskAnalysisPage,
  readModelService: ReadModelService
): Promise<ReviewerRiskAnalysisDigest> {
  const descriptorIds = await getCachedDescriptorIds(
    [...new Set(data.map((item) => item.eserviceId))],
    readModelService
  );
  return reviewerRiskAnalysesToDigest(data, selfcareId, page, descriptorIds);
}

/**
 * Common type for agreements that can be converted to digest
 */
type AgreementWithIds = EntityWithEService & {
  agreementId: string;
  consumerId: TenantId;
  producerId: TenantId;
  totalCount: number;
};

/**
 * Transforms agreements to BaseDigest with e-service names and tenant names.
 *
 * @param data - Agreement data to transform
 * @param getTenantId - Function to extract the relevant tenant ID (producer or consumer)
 * @param isProducerView - Whether links should open the producer's agreement view
 * @param readModelService - Service for fetching names
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
async function agreementsToBaseDigest<T extends AgreementWithIds>(
  data: T[],
  getTenantId: (agreement: T) => TenantId,
  isProducerView: boolean,
  readModelService: AgreementDigestReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  // Enrich with e-service names
  const withEServiceNames = await enrichWithEServiceNames(
    data,
    readModelService
  );

  // Get tenant names (the entity that performed the action or created the request)
  const uniqueTenantIds = [...new Set(data.map(getTenantId))];
  const tenantDataMap = await readModelService.getTenantsByIds(uniqueTenantIds);

  return {
    items: withEServiceNames.map((agreement) => ({
      name: agreement.eserviceName,
      producerName:
        tenantDataMap.get(getTenantId(agreement))?.name ?? UNKNOWN_NAME,
      link: buildAgreementLink(
        agreement.agreementId,
        isProducerView,
        selfcareId
      ),
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Filters sent agreements by state and transforms to BaseDigest.
 * Sent agreements are in accepted/rejected/suspended states.
 * Shows e-service name and producer name (who performed the action: accepted/rejected/suspended).
 *
 * @param data - Sent agreement data to filter and transform
 * @param state - The agreement state to filter by
 * @param readModelService - Service for fetching tenant and e-service names
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function sentAgreementsToBaseDigest(
  data: SentAgreement[],
  state: AgreementState,
  readModelService: AgreementDigestReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  const filteredData = data.filter((a) => a.state === state);
  return agreementsToBaseDigest(
    filteredData,
    (agreement) => agreement.producerId,
    false,
    readModelService,
    selfcareId
  );
}

/**
 * Transforms received agreements to BaseDigest.
 * Received agreements are in waiting for approval state.
 * Shows e-service name and consumer name (who created the request).
 *
 * @param data - Received agreement data to transform
 * @param readModelService - Service for fetching tenant and e-service names
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function receivedAgreementsToBaseDigest(
  data: ReceivedAgreement[],
  readModelService: AgreementDigestReadModelService,
  selfcareId: string | null
): Promise<BaseDigest> {
  return agreementsToBaseDigest(
    data,
    (agreement) => agreement.consumerId,
    true,
    readModelService,
    selfcareId
  );
}

/**
 * Filters sent purposes by state and transforms to BaseDigest.
 * Sent purposes are in Active/Rejected/WaitingForApproval states.
 * Shows only purpose title (no tenant name needed per Figma design).
 *
 * @param data - Sent purpose data to filter and transform
 * @param state - The purpose version state to filter by
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export function sentPurposesToBaseDigest(
  data: SentPurpose[],
  state: SentPurposeState,
  selfcareId: string | null
): BaseDigest {
  const filteredData = data.filter((p) => p.state === state);

  if (filteredData.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: filteredData.map((purpose) => ({
      name: purpose.purposeTitle,
      producerName: "",
      link: buildPurposeLink(purpose.purposeId, false, selfcareId),
    })),
    totalCount: filteredData[0].totalCount,
  };
}

/**
 * Filters received purposes by state and transforms to BaseDigest.
 * Received purposes are in Active/WaitingForApproval states.
 * Shows purpose title and consumer name (who created the purpose).
 * Consumer name is already included from the SQL join - no additional DB query needed.
 *
 * @param data - Received purpose data to filter and transform
 * @param state - The purpose version state to filter by
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export function receivedPurposesToBaseDigest(
  data: ReceivedPurpose[],
  state: ReceivedPurposeState,
  selfcareId: string | null
): ReceivedPurposeDigest {
  const filteredData = data.filter((p) => p.state === state);

  if (filteredData.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: filteredData.map((purpose) => ({
      name: purpose.purposeTitle,
      producerName: purpose.consumerName,
      consumerName: purpose.consumerName,
      link: buildPurposeLink(purpose.purposeId, true, selfcareId),
    })),
    totalCount: filteredData[0].totalCount,
  };
}

/**
 * Transforms verified attribute data (assigned or revoked) into an AttributeDigest object.
 * Works with both VerifiedAssignedAttribute and VerifiedRevokedAttribute since they share
 * the same structure with actionPerformer field.
 */
export async function verifiedAttributeToDigest(
  data: VerifiedAttribute[],
  readModelService: ReadModelService
): Promise<AttributeDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const enrichedItems = await enrichWithProducerNames(
    data.map((item) => ({
      ...item,
      entityProducerId: item.actionPerformer,
    })),
    readModelService
  );

  return {
    items: enrichedItems.map((attr) => ({
      name: attr.attributeName,
      producerName: attr.entityProducerName,
      link: "",
      attributeKind: "verified" as const,
      attributeKindLabel: "(verificato)",
      actionDate: attr.actionDate,
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Transforms certified attribute data into an AttributeDigest object.
 * Uses the certifier name resolved from the attribute's origin via the tenant_feature table.
 */
export function certifiedAttributeToDigest(
  data: CertifiedAttribute[]
): AttributeDigest {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((attr) => ({
      name: attr.attributeName,
      producerName: attr.certifierName,
      link: "#",
      attributeKind: "certified" as const,
      attributeKindLabel: "(certificato)",
      actionDate: attr.actionDate,
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Combines verified and certified attributes into a single AttributeDigest.
 * Limits the total to 5 items.
 */
export function combineAttributeDigests(
  verifiedDigest: AttributeDigest,
  certifiedDigest: AttributeDigest
): AttributeDigest {
  const combinedItems = [...verifiedDigest.items, ...certifiedDigest.items]
    .toSorted(
      (first, second) =>
        Date.parse(second.actionDate) - Date.parse(first.actionDate)
    )
    .slice(0, 5);
  const totalCount = verifiedDigest.totalCount + certifiedDigest.totalCount;

  return {
    items: combinedItems,
    totalCount,
  };
}

/**
 * Converts DelegationKind to Italian labels for the digest email.
 * - DelegatedProducer -> "erogazione"
 * - DelegatedConsumer -> "fruizione"
 */
function delegationKindToDigest(
  kind: DelegationKind
): "erogazione" | "fruizione" {
  return kind === "DelegatedProducer" ? "erogazione" : "fruizione";
}

/**
 * Common type for delegation data that can be converted to a digest.
 */
type DelegationWithIds = {
  eserviceId: EServiceId;
  delegationName: string;
  delegationKind: DelegationKind;
  state: DelegationState;
  totalCount: number;
};

/**
 * Transforms delegations to DelegationDigest with tenant names and e-service links.
 *
 * @param data - Delegation data to filter and transform
 * @param state - The delegation state to filter by
 * @param getCounterpartyId - Function to extract the relevant tenant ID (delegate or delegator)
 * @param readModelService - Service for fetching tenant names and descriptor IDs
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
async function delegationsToDigest<T extends DelegationWithIds>(
  data: T[],
  state: DelegationState,
  getCounterpartyId: (delegation: T) => TenantId,
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<DelegationDigest> {
  const filteredData = data.filter((d) => d.state === state);

  if (filteredData.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const uniqueCounterpartyIds = [
    ...new Set(filteredData.map(getCounterpartyId)),
  ];
  const tenantDataMap = await readModelService.getTenantsByIds(
    uniqueCounterpartyIds
  );

  const uniqueEServiceIds = [...new Set(filteredData.map((d) => d.eserviceId))];
  const descriptorIdsMap = await getCachedDescriptorIds(
    uniqueEServiceIds,
    readModelService
  );

  return {
    items: filteredData.map((delegation) => {
      const descriptorId = descriptorIdsMap.get(delegation.eserviceId);
      return {
        name: delegation.delegationName,
        producerName:
          tenantDataMap.get(getCounterpartyId(delegation))?.name ??
          UNKNOWN_NAME,
        link: descriptorId
          ? buildEserviceLink(delegation.eserviceId, descriptorId, selfcareId)
          : buildDelegationLink(selfcareId),
        delegationKind: delegationKindToDigest(delegation.delegationKind),
      };
    }),
    totalCount: filteredData[0].totalCount,
  };
}

/**
 * Filters received delegations by state and transforms to DelegationDigest.
 * Received delegations show e-service name with link, and delegator name as producerName.
 *
 * @param data - Received delegation data to filter and transform
 * @param state - The delegation state to filter by
 * @param readModelService - Service for fetching tenant names and descriptor IDs
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function receivedDelegationsToDigest(
  data: ReceivedDelegation[],
  state: DelegationState,
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<DelegationDigest> {
  return delegationsToDigest(
    data,
    state,
    (delegation) => delegation.delegatorId,
    readModelService,
    selfcareId
  );
}

/**
 * Filters waiting for approval delegated descriptors and transforms to DelegatedEserviceDigest.
 * Shows e-service name with link, and delegated tenant name as delegatedName.
 *
 * @param data - Waiting for approval delegated descriptor data to filter and transform
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function waitingForApprovalDelegatedEservicesToDigest(
  data: WaitingForApprovalDelegatedDescriptor[],
  selfcareId: string | null
): Promise<DelegatedEserviceDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((item) => ({
      name: item.eserviceName,
      delegatedName: item.delegatedTenantName,
      link: buildEserviceLink(item.eserviceId, item.descriptorId, selfcareId),
      id: item.eserviceId,
      producerName: item.delegatedTenantName,
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Archiving delegation request digest data structure.
 * Contains the eservice name, descriptor version, request date, and total count.
 * Used for both eservice and descriptor received delegation archiving requests.
 *
 * @param data - The list of received delegation archiving requests to transform into a digest.
 * @param readModelService - Service for fetching tenant names and descriptor IDs
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function receivedDelegationArchivingRequestsToDigest(
  data: DelegatedArchivingRequest[],
  readModelService: ReadModelService,
  selfcareId: string | null
): Promise<DelegationArchivingRequestDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  const enrichedItems = await enrichWithProducerNames(
    data.map((item) => ({
      ...item,
      entityProducerId: item.producerId,
    })),
    readModelService
  );

  return {
    items: enrichedItems.map((request) => ({
      eserviceId: request.eserviceId,
      descriptorId: request.descriptorId,
      descriptorVersion: request.descriptorVersion,
      id: request.eserviceId,
      name: request.eserviceName,
      producerName: request.entityProducerName,
      eserviceName: request.eserviceName,
      link: buildEserviceLink(
        request.eserviceId,
        request.descriptorId ?? "",
        selfcareId
      ),
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Purpose of approved Risk Analysis to digest data structure.
 * Each ordered by signedAt DESC, contains purpose name, purposeId, link and total count.
 *
 * @param data - The list of received puposes to transform into a digest, ordered by signedAt DESC.
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function approvedRiskAnalysisToDigest(
  data: ApprovedRiskAnalysisQueryResult[],
  selfcareId: string | null
): Promise<ApprovedRiskAnalysisDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((request) => ({
      id: request.purposeId,
      name: request.purposeTitle,
      producerName: "",
      signedAt: request.signedAt,
      link: buildPurposeLink(request.purposeId, false, selfcareId),
    })),
    totalCount: data[0].totalCount,
  };
}

/**
 * Purpose of approved Risk Analysis to digest data structure.
 * Each ordered by rejectedAt DESC, contains purpose name, purposeId, link and total count.
 *
 * @param data - The list of received puposes to transform into a digest, ordered by rejectedAt DESC.
 * @param selfcareId - The tenant's selfcare ID for deeplink authentication
 */
export async function rejectedRiskAnalysisToDigest(
  data: RejectedRiskAnalysisQueryResult[],
  selfcareId: string | null
): Promise<RejectedRiskAnalysisDigest> {
  if (data.length === 0) {
    return { items: [], totalCount: 0 };
  }

  return {
    items: data.map((request) => ({
      id: request.purposeId,
      name: request.purposeTitle,
      producerName: "",
      rejectedAt: request.rejectedAt,
      link: buildPurposeLink(request.purposeId, false, selfcareId),
    })),
    totalCount: data[0].totalCount,
  };
}
