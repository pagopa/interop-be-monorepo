import {
  eq,
  desc,
  asc,
  and,
  or,
  gte,
  lte,
  isNotNull,
  isNull,
  count,
  countDistinct,
  inArray,
  gt,
  ne,
  sql,
  SQL,
} from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { Logger, withTotalCount } from "pagopa-interop-commons";
import {
  TenantId,
  UserId,
  UserRole,
  unsafeBrandId,
  EServiceId,
  DescriptorId,
  AgreementId,
  AgreementState,
  agreementState,
  PurposeId,
  PurposeVersionState,
  purposeVersionState,
  DelegationId,
  DelegationKind,
  DelegationState,
  delegationState,
  descriptorState,
  riskAnalysisSigningState,
  delegationKind,
  archivingScope,
  attributeKind,
} from "pagopa-interop-models";
import {
  DrizzleReturnType,
  userNotificationConfigInReadmodelNotificationConfig,
  eserviceDescriptorInReadmodelCatalog,
  eserviceInReadmodelCatalog,
  agreementInReadmodelAgreement,
  agreementStampInReadmodelAgreement,
  eserviceDescriptorTemplateVersionRefInReadmodelCatalog,
  eserviceTemplateInReadmodelEserviceTemplate,
  eserviceTemplateVersionInReadmodelEserviceTemplate,
  tenantInReadmodelTenant,
  tenantVerifiedAttributeVerifierInReadmodelTenant,
  tenantVerifiedAttributeRevokerInReadmodelTenant,
  tenantCertifiedAttributeInReadmodelTenant,
  tenantCertifiedDiscreteAttributeInReadmodelTenant,
  tenantFeatureInReadmodelTenant,
  attributeInReadmodelAttribute,
  purposeInReadmodelPurpose,
  purposeVersionInReadmodelPurpose,
  delegationInReadmodelDelegation,
  delegationStampInReadmodelDelegation,
  eserviceDescriptorArchivingScheduleInReadmodelCatalog,
  eserviceDescriptorArchivingRequestInReadmodelCatalog,
  riskAnalysisReviewerInReadmodelPurpose,
} from "pagopa-interop-readmodel-models";

import { config } from "../config/config.js";

const SECTION_LIST_LIMIT = 5;
const SECTION_CARDS_LIMIT = 6;

export type DigestUser = {
  userId: UserId;
  tenantId: TenantId;
  userRoles: UserRole[];
};

type TenantData = {
  name: string;
  selfcareId: string | null;
};

export type NewEservice = {
  eserviceId: EServiceId;
  eserviceDescriptorId: DescriptorId;
  eserviceName: string;
  eserviceProducerId: TenantId;
  agreementCount: number;
  totalCount: number;
};

export type NewEserviceTemplate = {
  eserviceTemplateId: string;
  eserviceTemplateVersionId: string;
  eserviceTemplateName: string;
  eserviceTemplateProducerId: TenantId;
  totalCount: number;
};

type AttributeBase = {
  attributeName: string;
  actionDate: string;
  totalCount: number;
};

export type VerifiedAssignedAttribute = AttributeBase & {
  state: "assigned";
  actionPerformer: TenantId;
};

export type VerifiedRevokedAttribute = AttributeBase & {
  state: "revoked";
  actionPerformer: TenantId;
};

export type CertifiedAssignedAttribute = AttributeBase & {
  state: "assigned";
  certifierName: string;
};

export type CertifiedRevokedAttribute = AttributeBase & {
  state: "revoked";
  certifierName: string;
};

// Base type for agreement data shared between sent and received agreements
type BaseAgreement = {
  agreementId: AgreementId;
  eserviceId: EServiceId;
  consumerId: TenantId;
  producerId: TenantId;
  actionDate: string;
  totalCount: number;
};

export type SentAgreement = BaseAgreement & {
  state: AgreementState;
};

export type ReceivedAgreement = BaseAgreement;

type BaseDelegation = {
  delegationId: DelegationId;
  eserviceId: EServiceId;
  delegationName: string;
  delegationKind: DelegationKind;
  actionDate: string;
  totalCount: number;
};

type SentDelegation = BaseDelegation & {
  state: DelegationState;
  delegateId: TenantId;
};

export type ReceivedDelegation = BaseDelegation & {
  state: DelegationState;
  delegatorId: TenantId;
};

export type PopularEserviceTemplate = {
  eserviceTemplateId: string;
  eserviceTemplateVersionId: string;
  eserviceTemplateName: string;
  eserviceTemplateCreatorId: TenantId;
  instances: number;
  totalCount: number;
};

type ArchivingScope = "Descriptor" | "EService";

export type ArchivingEservice = {
  eserviceId: EServiceId;
  descriptorId: DescriptorId;
  eserviceName: string;
  version: string;
  scope: ArchivingScope;
  archivableOn: string;
  totalCount: number;
};

export type ReviewerRiskAnalysis = {
  purposeId: PurposeId;
  purposeTitle: string;
  eserviceId: EServiceId;
  eserviceName: string;
  totalCount: number;
};

// Base type for purpose data shared between sent and received purposes
type BasePurpose = {
  purposeId: PurposeId;
  purposeTitle: string;
  consumerId: TenantId;
  actionDate: string;
  totalCount: number;
};

export type WaitingForApprovalDelegatedDescriptor = {
  eserviceId: EServiceId;
  eserviceName: string;
  descriptorId: DescriptorId;
  descriptorVersion: string;
  delegatedTenantName: string;
  totalCount: number;
};

// Sent purposes: Active, Rejected, WaitingForApproval states
export type SentPurposeState =
  | typeof purposeVersionState.active
  | typeof purposeVersionState.rejected
  | typeof purposeVersionState.waitingForApproval;

export type SentPurpose = BasePurpose & {
  state: SentPurposeState;
};

// Received purposes: Active, WaitingForApproval states, includes consumerName
export type ReceivedPurposeState =
  | typeof purposeVersionState.active
  | typeof purposeVersionState.waitingForApproval;

export type ReceivedPurpose = BasePurpose & {
  state: ReceivedPurposeState;
  consumerName: string;
};

type BaseRiskAnalysisQueryResult = {
  purposeId: PurposeId;
  purposeTitle: string;
  consumerId: TenantId;
  totalCount: number;
};

export type ApprovedRiskAnalysisQueryResult = BaseRiskAnalysisQueryResult & {
  signedAt: string;
};

export type RejectedRiskAnalysisQueryResult = BaseRiskAnalysisQueryResult & {
  rejectedAt: string;
};

export type DelegatedArchivingRequest = {
  eserviceId: string;
  eserviceName: string;
  descriptorId: string | null;
  requestedAt: string;
  acceptedAt: string | null;
  rejectedAt: string | null;
  descriptorVersion: string | null;
  producerId: TenantId;
  totalCount: number;
};

/**
 * Raw purpose query result base type
 */
type BasePurposeQueryResult = {
  purposeId: string;
  purposeTitle: string;
  consumerId: string;
  state: string;
  updatedAt: string | null;
  createdAt: string;
};

/**
 * Raw purpose query result type for received purposes (includes consumer name from join)
 */
type ReceivedPurposeQueryResult = BasePurposeQueryResult & {
  consumerName: string;
};

type DelegationQueryResult<T extends string = string> = {
  delegationId: string;
  eserviceId: string;
  delegationName: string;
  state: string;
  kind: string;
  actionDate: string;
  counterpartyId: T;
};

/**
 * Groups delegation query results by state, limits to SECTION_LIST_LIMIT per state,
 * and maps to the output format with totalCount per state.
 */
function processDelegationResults<T extends string>(
  results: Array<DelegationQueryResult<T>>,
  sectionLimit: number
): Array<
  BaseDelegation & { state: DelegationState; counterpartyId: TenantId }
> {
  // Group by state
  const groupedByState = new Map<string, Array<DelegationQueryResult<T>>>();
  for (const row of results) {
    const stateResults = groupedByState.get(row.state) ?? [];
    groupedByState.set(row.state, [...stateResults, row]);
  }

  // Build final results with totalCount per state and limit per state
  return Array.from(groupedByState.entries()).flatMap(
    ([state, stateResults]) => {
      const totalCount = stateResults.length;
      return stateResults.slice(0, sectionLimit).map((row) => ({
        delegationId: unsafeBrandId<DelegationId>(row.delegationId),
        eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
        delegationName: row.delegationName,
        state: DelegationState.parse(state),
        delegationKind: DelegationKind.parse(row.kind),
        actionDate: row.actionDate,
        counterpartyId: unsafeBrandId<TenantId>(row.counterpartyId),
        totalCount,
      }));
    }
  );
}

type DelegatedDescriptorQueryResult = {
  eserviceId: string;
  eserviceName: string;
  descriptorId: string;
  descriptorVersion: string;
  delegatedTenantName: string;
};

const processDelegatedDescriptorResults = (
  results: Array<DelegatedDescriptorQueryResult>,
  limit: number
): WaitingForApprovalDelegatedDescriptor[] => {
  const uniqueResults = Array.from(
    new Map(results.map((row) => [row.eserviceId, row])).values()
  );

  const totalCount = uniqueResults.length;
  const limitedResults = uniqueResults.slice(0, limit);

  return limitedResults.map((row) => ({
    eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
    eserviceName: row.eserviceName,
    descriptorId: unsafeBrandId<DescriptorId>(row.descriptorId),
    descriptorVersion: row.descriptorVersion,
    delegatedTenantName: row.delegatedTenantName,
    totalCount,
  }));
};

/**
 * Generic helper to retrieve entities with request-scoped caching.
 * Avoids duplicate DB lookups by checking the cache first.
 */
async function getCachedEntities<K, V>(
  ids: K[],
  cache: Map<K, V>,
  fetchFn: (uncachedIds: K[]) => Promise<Map<K, V>>,
  logger: Logger,
  entityName: string
): Promise<Map<K, V>> {
  if (ids.length === 0) {
    return new Map();
  }

  const uncachedIds = ids.filter((id) => !cache.has(id));

  const cachedEntries: Array<[K, V]> = ids
    .filter((id) => cache.has(id))
    .map((id) => [id, cache.get(id) as V]);

  if (uncachedIds.length > 0) {
    logger.info(
      `Retrieving ${uncachedIds.length} ${entityName} by IDs (${
        ids.length - uncachedIds.length
      } from cache)`
    );
    const fetched = await fetchFn(uncachedIds);

    fetched.forEach((value, key) => {
      cache.set(key, value);
    });

    return new Map([...cachedEntries, ...fetched.entries()]);
  } else {
    logger.info(
      `Retrieved ${ids.length} ${entityName} from cache (no DB query needed)`
    );
  }

  return new Map(cachedEntries);
}

/**
 * Groups purpose query results by state, limits to SECTION_LIST_LIMIT per state,
 * and maps each row using the provided mapper function.
 */
function groupAndMapPurposeResults<
  TInput extends BasePurposeQueryResult,
  TOutput,
>(
  results: TInput[],
  mapRow: (row: TInput, state: string, totalCount: number) => TOutput
): TOutput[] {
  const groupedByState = results.reduce((acc, row) => {
    const stateResults = acc.get(row.state) ?? [];
    acc.set(row.state, [...stateResults, row]);
    return acc;
  }, new Map<string, TInput[]>());

  return Array.from(groupedByState.entries()).flatMap(
    ([state, stateResults]) => {
      const totalCount = stateResults.length;
      return stateResults
        .slice(0, SECTION_LIST_LIMIT)
        .map((row) => mapRow(row, state, totalCount));
    }
  );
}

function groupAndMapSentPurposeResults(
  results: BasePurposeQueryResult[]
): SentPurpose[] {
  return groupAndMapPurposeResults(results, (row, state, totalCount) => ({
    purposeId: unsafeBrandId<PurposeId>(row.purposeId),
    purposeTitle: row.purposeTitle,
    consumerId: unsafeBrandId<TenantId>(row.consumerId),
    state: PurposeVersionState.parse(state) as SentPurposeState,
    actionDate: row.updatedAt ?? row.createdAt,
    totalCount,
  }));
}

function groupAndMapReceivedPurposeResults(
  results: ReceivedPurposeQueryResult[]
): ReceivedPurpose[] {
  return groupAndMapPurposeResults(results, (row, state, totalCount) => ({
    purposeId: unsafeBrandId<PurposeId>(row.purposeId),
    purposeTitle: row.purposeTitle,
    consumerId: unsafeBrandId<TenantId>(row.consumerId),
    consumerName: row.consumerName,
    state: PurposeVersionState.parse(state) as ReceivedPurposeState,
    actionDate: row.updatedAt ?? row.createdAt,
    totalCount,
  }));
}

const archivingColumns = {
  eserviceId: eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId,
  descriptorId:
    eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId,
  eserviceName: eserviceInReadmodelCatalog.name,
  version: eserviceDescriptorInReadmodelCatalog.version,
  scope: eserviceDescriptorArchivingScheduleInReadmodelCatalog.scope,
  archivableOn:
    eserviceDescriptorArchivingScheduleInReadmodelCatalog.archivableOn,
};

/**
 * The archiving schedule row is kept after the descriptor becomes Archived,
 * so every archiving query must also check the descriptor state.
 */
const descriptorInArchivingCountdown = inArray(
  eserviceDescriptorInReadmodelCatalog.state,
  [descriptorState.archiving, descriptorState.archivingSuspended]
);

/**
 * Filter for consumer-side archiving queries: the consumer holds an Active or
 * Suspended agreement on a descriptor that is still in the archiving countdown.
 */
const consumerArchivingFilter = (consumerId: TenantId): SQL | undefined =>
  and(
    eq(agreementInReadmodelAgreement.consumerId, consumerId),
    inArray(agreementInReadmodelAgreement.state, [
      agreementState.active,
      agreementState.suspended,
    ]),
    descriptorInArchivingCountdown
  );

function toArchivingEservice(row: {
  eserviceId: string;
  descriptorId: string;
  eserviceName: string;
  version: string;
  scope: string;
  archivableOn: string;
  totalCount: number;
}): ArchivingEservice {
  return {
    eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
    descriptorId: unsafeBrandId<DescriptorId>(row.descriptorId),
    eserviceName: row.eserviceName,
    version: row.version,
    scope: row.scope as ArchivingScope,
    archivableOn: row.archivableOn,
    totalCount: row.totalCount,
  };
}

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function readModelServiceBuilder(db: DrizzleReturnType, logger: Logger) {
  const dateThreshold = new Date();
  dateThreshold.setHours(
    dateThreshold.getHours() - config.digestFrequencyHours
  );

  // Purposes of the consumer whose risk analysis is assigned to the reviewer
  const getReviewerRiskAnalyses = async (
    consumerId: TenantId,
    reviewerId: UserId,
    sectionCondition: SQL | undefined,
    orderBy: SQL
  ): Promise<ReviewerRiskAnalysis[]> => {
    const results = await db
      .select(
        withTotalCount({
          purposeId: purposeInReadmodelPurpose.id,
          purposeTitle: purposeInReadmodelPurpose.title,
          eserviceId: eserviceInReadmodelCatalog.id,
          eserviceName: eserviceInReadmodelCatalog.name,
        })
      )
      .from(purposeInReadmodelPurpose)
      .innerJoin(
        riskAnalysisReviewerInReadmodelPurpose,
        and(
          eq(
            riskAnalysisReviewerInReadmodelPurpose.purposeId,
            purposeInReadmodelPurpose.id
          ),
          eq(riskAnalysisReviewerInReadmodelPurpose.reviewerId, reviewerId)
        )
      )
      .innerJoin(
        eserviceInReadmodelCatalog,
        eq(eserviceInReadmodelCatalog.id, purposeInReadmodelPurpose.eserviceId)
      )
      .where(
        and(
          eq(purposeInReadmodelPurpose.consumerId, consumerId),
          sectionCondition
        )
      )
      .orderBy(orderBy)
      .limit(SECTION_LIST_LIMIT);

    return results.map((row) => ({
      purposeId: unsafeBrandId<PurposeId>(row.purposeId),
      purposeTitle: row.purposeTitle,
      eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
      eserviceName: row.eserviceName,
      totalCount: row.totalCount,
    }));
  };

  // Request-scoped caches to avoid duplicate DB lookups for the same IDs
  // These caches live for the lifetime of the service instance (job duration)
  const tenantDataCache = new Map<TenantId, TenantData>();
  const eserviceNameCache = new Map<EServiceId, string>();

  return {
    /**
     * Returns the list of new e-services published in the last TIME_INTERVAL_IN_DAYS days
     */
    async getNewEservices(
      priorityProducerIds: TenantId[]
    ): Promise<NewEservice[]> {
      logger.info(
        `Retrieving new e-services published since ${dateThreshold.toISOString()}`
      );
      const priorityField = inArray(
        eserviceInReadmodelCatalog.producerId,
        priorityProducerIds
      );

      const results = await db
        .select(
          withTotalCount({
            eserviceId: eserviceInReadmodelCatalog.id,
            eserviceDescriptorId: eserviceDescriptorInReadmodelCatalog.id,
            eserviceName: eserviceInReadmodelCatalog.name,
            eserviceProducerId: eserviceInReadmodelCatalog.producerId,
            agreementCount: count(agreementInReadmodelAgreement.id).as(
              "agreementCount"
            ),
          })
        )
        .from(eserviceDescriptorInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorInReadmodelCatalog.eserviceId
          )
        )
        .leftJoin(
          agreementInReadmodelAgreement,
          eq(
            eserviceInReadmodelCatalog.id,
            agreementInReadmodelAgreement.eserviceId
          )
        )
        .where(
          and(
            eq(eserviceDescriptorInReadmodelCatalog.state, "Published"),
            gte(
              eserviceDescriptorInReadmodelCatalog.publishedAt,
              dateThreshold.toISOString()
            ),
            isNotNull(eserviceDescriptorInReadmodelCatalog.publishedAt)
          )
        )
        .groupBy(
          eserviceInReadmodelCatalog.id,
          eserviceDescriptorInReadmodelCatalog.id,
          eserviceDescriptorInReadmodelCatalog.publishedAt,
          eserviceInReadmodelCatalog.name,
          eserviceInReadmodelCatalog.producerId
        )
        .orderBy(
          desc(priorityField),
          desc(count(agreementInReadmodelAgreement.id)),
          asc(eserviceDescriptorInReadmodelCatalog.publishedAt)
        )
        .limit(SECTION_CARDS_LIMIT);

      logger.info(`Retrieved ${results.length} new e-services`);

      return results.map((row) => ({
        eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
        eserviceDescriptorId: unsafeBrandId<DescriptorId>(
          row.eserviceDescriptorId
        ),
        eserviceName: row.eserviceName,
        eserviceProducerId: unsafeBrandId<TenantId>(row.eserviceProducerId),
        agreementCount: row.agreementCount,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns the new versions of the e-services the user subscribed to
     */
    async getNewVersionEservices(consumerId: TenantId): Promise<NewEservice[]> {
      logger.info(
        `Retrieving new versions of e-services for consumer ${consumerId} since ${dateThreshold.toISOString()}`
      );
      // Create proper aliases for the same table
      const agreementDesc = alias(
        eserviceDescriptorInReadmodelCatalog,
        "agreement_desc"
      );
      const newDesc = alias(eserviceDescriptorInReadmodelCatalog, "new_desc");

      const results = await db
        .selectDistinct({
          eserviceId: eserviceInReadmodelCatalog.id,
          eserviceDescriptorId: newDesc.id,
          eserviceName: eserviceInReadmodelCatalog.name,
          eserviceProducerId: eserviceInReadmodelCatalog.producerId,
          newVersion: newDesc.version,
          agreementVersion: agreementDesc.version,
          agreementCount: count(agreementInReadmodelAgreement.id).as(
            "agreementCount"
          ),
        })
        .from(agreementInReadmodelAgreement)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            agreementInReadmodelAgreement.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .innerJoin(
          agreementDesc,
          eq(agreementInReadmodelAgreement.descriptorId, agreementDesc.id)
        )
        .innerJoin(
          newDesc,
          eq(agreementInReadmodelAgreement.eserviceId, newDesc.eserviceId)
        )
        .where(
          and(
            eq(agreementInReadmodelAgreement.consumerId, consumerId),
            eq(agreementInReadmodelAgreement.state, "Active"),
            eq(newDesc.state, "Published"),
            gte(newDesc.publishedAt, dateThreshold.toISOString()),
            isNotNull(newDesc.publishedAt)
          )
        )
        .groupBy(
          eserviceInReadmodelCatalog.id,
          newDesc.id,
          newDesc.version,
          agreementDesc.version,
          eserviceInReadmodelCatalog.name,
          eserviceInReadmodelCatalog.producerId
        );

      // Filter results where newVersion > agreementVersion (as integers)
      const filteredResults = results.filter((row) => {
        const newVersionInt = parseInt(row.newVersion, 10);
        const agreementVersionInt = parseInt(row.agreementVersion, 10);
        return (
          !isNaN(newVersionInt) &&
          !isNaN(agreementVersionInt) &&
          newVersionInt > agreementVersionInt
        );
      });

      logger.info(
        `Retrieved ${filteredResults.length} new e-service versions for consumer ${consumerId}`
      );

      // Limited results before sending to digest section
      return filteredResults.slice(0, SECTION_CARDS_LIMIT).map((row) => ({
        eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
        eserviceDescriptorId: unsafeBrandId<DescriptorId>(
          row.eserviceDescriptorId
        ),
        eserviceName: row.eserviceName,
        eserviceProducerId: unsafeBrandId<TenantId>(row.eserviceProducerId),
        agreementCount: row.agreementCount,
        totalCount: filteredResults.length,
      }));
    },

    async getNewEserviceTemplates(
      consumerId: TenantId
    ): Promise<NewEserviceTemplate[]> {
      logger.info(
        `Retrieving new e-service templates for consumer ${consumerId} since ${dateThreshold.toISOString()}`
      );
      const templateVersionUsed = alias(
        eserviceTemplateVersionInReadmodelEserviceTemplate,
        "template_version_used"
      );
      const templateVersionNew = alias(
        eserviceTemplateVersionInReadmodelEserviceTemplate,
        "template_version_new"
      );
      const templateUsage = db
        .select({
          templateId: eserviceInReadmodelCatalog.templateId,
          templateUsageCount: count(eserviceInReadmodelCatalog.id).as(
            "templateUsageCount"
          ),
        })
        .from(eserviceInReadmodelCatalog)
        .where(isNotNull(eserviceInReadmodelCatalog.templateId))
        .groupBy(eserviceInReadmodelCatalog.templateId)
        .as("template_usage");

      const results = await db
        .select({
          eserviceTemplateId: eserviceTemplateInReadmodelEserviceTemplate.id,
          templateVersionId: templateVersionNew.id,
          templateVersionCreatedAt: templateVersionNew.createdAt,
          eserviceTemplateName:
            eserviceTemplateInReadmodelEserviceTemplate.name,
          eserviceTemplateProducerId:
            eserviceTemplateInReadmodelEserviceTemplate.creatorId,
          templateUsageCount: templateUsage.templateUsageCount,
        })
        .from(eserviceInReadmodelCatalog)
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .innerJoin(
          eserviceDescriptorTemplateVersionRefInReadmodelCatalog,
          eq(
            eserviceDescriptorTemplateVersionRefInReadmodelCatalog.descriptorId,
            eserviceDescriptorInReadmodelCatalog.id
          )
        )
        .innerJoin(
          eserviceTemplateInReadmodelEserviceTemplate,
          eq(
            eserviceTemplateInReadmodelEserviceTemplate.id,
            eserviceInReadmodelCatalog.templateId
          )
        )
        .innerJoin(
          templateVersionUsed,
          and(
            eq(
              templateVersionUsed.id,
              eserviceDescriptorTemplateVersionRefInReadmodelCatalog.eserviceTemplateVersionId
            ),
            eq(
              templateVersionUsed.eserviceTemplateId,
              eserviceTemplateInReadmodelEserviceTemplate.id
            )
          )
        )
        .innerJoin(
          templateVersionNew,
          eq(
            templateVersionNew.eserviceTemplateId,
            eserviceTemplateInReadmodelEserviceTemplate.id
          )
        )
        .innerJoin(
          templateUsage,
          eq(
            templateUsage.templateId,
            eserviceTemplateInReadmodelEserviceTemplate.id
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, consumerId),
            eq(templateVersionNew.state, "Published"),
            gt(templateVersionNew.version, templateVersionUsed.version),
            gte(templateVersionNew.createdAt, dateThreshold.toISOString()),
            isNotNull(templateVersionNew.createdAt)
          )
        )
        .groupBy(
          eserviceTemplateInReadmodelEserviceTemplate.id,
          eserviceTemplateInReadmodelEserviceTemplate.name,
          eserviceTemplateInReadmodelEserviceTemplate.creatorId,
          templateUsage.templateUsageCount,
          templateVersionNew.id,
          templateVersionNew.createdAt
        )
        .orderBy(
          desc(templateUsage.templateUsageCount),
          asc(templateVersionNew.createdAt)
        );

      // Apply logic to select earliest version per template
      const templateMap = new Map<string, (typeof results)[0]>();
      for (const row of results) {
        if (!templateMap.has(row.eserviceTemplateId)) {
          templateMap.set(row.eserviceTemplateId, row);
        }
      }

      logger.info(
        `Retrieved ${templateMap.size} new e-service templates for consumer ${consumerId}`
      );

      // limited to 6 templates
      const filteredResults = Array.from(templateMap.values()).slice(
        0,
        SECTION_CARDS_LIMIT
      );

      return filteredResults.map((row) => ({
        eserviceTemplateId: row.eserviceTemplateId,
        eserviceTemplateVersionId: row.templateVersionId,
        eserviceTemplateName: row.eserviceTemplateName,
        eserviceTemplateProducerId: unsafeBrandId<TenantId>(
          row.eserviceTemplateProducerId
        ),
        totalCount: templateMap.size,
      }));
    },

    /**
     * Returns the top eservice templates by the creator that have instances
     * (eservices) created in the last 7 days with published descriptors.
     * Returns the latest published template version for each template.
     */
    async getPopularEserviceTemplates(
      creatorId: TenantId
    ): Promise<PopularEserviceTemplate[]> {
      logger.info(
        `Retrieving popular eservice templates for creator ${creatorId} since ${dateThreshold.toISOString()}`
      );

      // Alias for the subquery to get the latest published template version
      const latestVersionSubquery = alias(
        eserviceTemplateVersionInReadmodelEserviceTemplate,
        "latest_version_subquery"
      );

      const results = await db
        .select(
          withTotalCount({
            eserviceTemplateId: eserviceTemplateInReadmodelEserviceTemplate.id,
            eserviceTemplateVersionId:
              eserviceTemplateVersionInReadmodelEserviceTemplate.id,
            eserviceTemplateName:
              eserviceTemplateInReadmodelEserviceTemplate.name,
            eserviceTemplateCreatorId:
              eserviceTemplateInReadmodelEserviceTemplate.creatorId,
            instances: countDistinct(eserviceInReadmodelCatalog.id).as(
              "instances"
            ),
          })
        )
        .from(eserviceTemplateInReadmodelEserviceTemplate)
        .innerJoin(
          eserviceInReadmodelCatalog,
          and(
            eq(
              eserviceTemplateInReadmodelEserviceTemplate.id,
              eserviceInReadmodelCatalog.templateId
            ),
            gte(
              eserviceInReadmodelCatalog.createdAt,
              dateThreshold.toISOString()
            )
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          and(
            eq(
              eserviceInReadmodelCatalog.id,
              eserviceDescriptorInReadmodelCatalog.eserviceId
            ),
            eq(eserviceDescriptorInReadmodelCatalog.state, "Published")
          )
        )
        .innerJoin(
          eserviceTemplateVersionInReadmodelEserviceTemplate,
          and(
            eq(
              eserviceTemplateVersionInReadmodelEserviceTemplate.eserviceTemplateId,
              eserviceTemplateInReadmodelEserviceTemplate.id
            ),
            eq(
              eserviceTemplateVersionInReadmodelEserviceTemplate.state,
              "Published"
            ),
            eq(
              eserviceTemplateVersionInReadmodelEserviceTemplate.id,
              db
                .select({ id: latestVersionSubquery.id })
                .from(latestVersionSubquery)
                .where(
                  and(
                    eq(
                      latestVersionSubquery.eserviceTemplateId,
                      eserviceTemplateInReadmodelEserviceTemplate.id
                    ),
                    eq(latestVersionSubquery.state, "Published")
                  )
                )
                .orderBy(desc(latestVersionSubquery.version))
                .limit(1)
            )
          )
        )
        .where(
          eq(eserviceTemplateInReadmodelEserviceTemplate.creatorId, creatorId)
        )
        .groupBy(
          eserviceTemplateInReadmodelEserviceTemplate.id,
          eserviceTemplateVersionInReadmodelEserviceTemplate.id,
          eserviceTemplateInReadmodelEserviceTemplate.name,
          eserviceTemplateInReadmodelEserviceTemplate.creatorId
        )
        .orderBy(desc(countDistinct(eserviceInReadmodelCatalog.id)))
        .limit(SECTION_CARDS_LIMIT);

      logger.info(
        `Retrieved ${results.length} popular eservice templates for creator ${creatorId}`
      );

      return results.map((row) => ({
        eserviceTemplateId: row.eserviceTemplateId,
        eserviceTemplateVersionId: row.eserviceTemplateVersionId,
        eserviceTemplateName: row.eserviceTemplateName,
        eserviceTemplateCreatorId: unsafeBrandId<TenantId>(
          row.eserviceTemplateCreatorId
        ),
        instances: row.instances,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns descriptors/e-services owned by the producer that are currently in the
     * "Archiving" notice-period countdown ("fase di archiviazione" snapshot, not a delta).
     * Ordered from most recently started to least recent. Limited to 5.
     */
    async getArchivingInProgressEservices(
      producerId: TenantId
    ): Promise<ArchivingEservice[]> {
      logger.info(
        `Retrieving in-progress archiving e-services for producer ${producerId}`
      );

      const results = await db
        .select(withTotalCount(archivingColumns))
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            descriptorInArchivingCountdown
          )
        )
        .orderBy(
          desc(eserviceDescriptorArchivingScheduleInReadmodelCatalog.startedAt)
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} in-progress archiving e-services for producer ${producerId}`
      );

      return results.map(toArchivingEservice);
    },

    /**
     * Returns descriptors/e-services owned by the producer whose archiving will become
     * definitive within the next 7 days ("previste a breve"), ordered from most to least
     * imminent. Limited to 5.
     */
    async getArchivingImminentEservices(
      producerId: TenantId
    ): Promise<ArchivingEservice[]> {
      const imminentCutoff = new Date();
      imminentCutoff.setDate(imminentCutoff.getDate() + 7);

      logger.info(
        `Retrieving imminent archiving e-services for producer ${producerId} (cutoff ${imminentCutoff.toISOString()})`
      );

      const results = await db
        .select(withTotalCount(archivingColumns))
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            descriptorInArchivingCountdown,
            lte(
              eserviceDescriptorArchivingScheduleInReadmodelCatalog.archivableOn,
              imminentCutoff.toISOString()
            )
          )
        )
        .orderBy(
          asc(
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.archivableOn
          )
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} imminent archiving e-services for producer ${producerId}`
      );

      return results.map(toArchivingEservice);
    },

    /**
     * Returns, for the producer's e-services currently in the archiving countdown,
     * how many are scheduled at e-service scope vs single-descriptor scope.
     * Used for the section's stat cards.
     */
    async getArchivingScopeCounts(producerId: TenantId): Promise<{
      eserviceScopeCount: number;
      descriptorScopeCount: number;
    }> {
      const results = await db
        .select({
          scope: eserviceDescriptorArchivingScheduleInReadmodelCatalog.scope,
          scopeCount: count(),
        })
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            descriptorInArchivingCountdown
          )
        )
        .groupBy(eserviceDescriptorArchivingScheduleInReadmodelCatalog.scope);

      const eserviceScopeCount =
        results.find((r) => r.scope === archivingScope.eservice)?.scopeCount ??
        0;
      const descriptorScopeCount =
        results.find((r) => r.scope === archivingScope.descriptor)
          ?.scopeCount ?? 0;

      return { eserviceScopeCount, descriptorScopeCount };
    },

    /**
     * Returns descriptors/e-services the consumer is subscribed to (Active or Suspended
     * agreement on that descriptor) that are currently in the archiving notice-period
     * countdown. Ordered from most recently started to least recent. Limited to 5.
     */
    async getConsumerArchivingInProgressEservices(
      consumerId: TenantId
    ): Promise<ArchivingEservice[]> {
      logger.info(
        `Retrieving in-progress archiving e-services for consumer ${consumerId}`
      );

      const results = await db
        .select(withTotalCount(archivingColumns))
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .innerJoin(
          agreementInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.descriptorId,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(consumerArchivingFilter(consumerId))
        .orderBy(
          desc(eserviceDescriptorArchivingScheduleInReadmodelCatalog.startedAt)
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} in-progress archiving e-services for consumer ${consumerId}`
      );

      return results.map(toArchivingEservice);
    },

    /**
     * Returns descriptors/e-services the consumer is subscribed to whose archiving will
     * become definitive within the next 7 days ("previste a breve"), ordered from most
     * to least imminent. Limited to 5.
     */
    async getConsumerArchivingImminentEservices(
      consumerId: TenantId
    ): Promise<ArchivingEservice[]> {
      const imminentCutoff = new Date();
      imminentCutoff.setDate(imminentCutoff.getDate() + 7);

      logger.info(
        `Retrieving imminent archiving e-services for consumer ${consumerId} (cutoff ${imminentCutoff.toISOString()})`
      );

      const results = await db
        .select(withTotalCount(archivingColumns))
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .innerJoin(
          agreementInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.descriptorId,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(
          and(
            consumerArchivingFilter(consumerId),
            lte(
              eserviceDescriptorArchivingScheduleInReadmodelCatalog.archivableOn,
              imminentCutoff.toISOString()
            )
          )
        )
        .orderBy(
          asc(
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.archivableOn
          )
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} imminent archiving e-services for consumer ${consumerId}`
      );

      return results.map(toArchivingEservice);
    },

    /**
     * Returns, for the e-services the consumer is subscribed to that are currently in
     * the archiving countdown, how many distinct e-services are scheduled at e-service
     * scope vs how many single descriptors are scheduled at descriptor scope.
     * Used for the section's stat cards.
     */
    async getConsumerArchivingScopeCounts(consumerId: TenantId): Promise<{
      eserviceScopeCount: number;
      descriptorScopeCount: number;
    }> {
      const results = await db
        .select({
          scope: eserviceDescriptorArchivingScheduleInReadmodelCatalog.scope,
          eserviceCount: countDistinct(
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.eserviceId
          ),
          descriptorCount: countDistinct(
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          ),
        })
        .from(eserviceDescriptorArchivingScheduleInReadmodelCatalog)
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          eq(
            eserviceDescriptorInReadmodelCatalog.id,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .innerJoin(
          agreementInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.descriptorId,
            eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
          )
        )
        .where(consumerArchivingFilter(consumerId))
        .groupBy(eserviceDescriptorArchivingScheduleInReadmodelCatalog.scope);

      const eserviceScopeCount =
        results.find((r) => r.scope === archivingScope.eservice)
          ?.eserviceCount ?? 0;
      const descriptorScopeCount =
        results.find((r) => r.scope === archivingScope.descriptor)
          ?.descriptorCount ?? 0;

      return { eserviceScopeCount, descriptorScopeCount };
    },

    /**
     * Returns agreements sent by the consumer tenant that changed to Active, Rejected, or Suspended.
     * Uses the appropriate stamp for each state's action date:
     * - Active → activation stamp
     * - Rejected → rejection stamp
     * - Suspended → suspensionByProducer stamp
     * Limited to 5 per state.
     */
    async getSentAgreements(consumerId: TenantId): Promise<SentAgreement[]> {
      logger.info(
        `Retrieving sent agreements for consumer ${consumerId} since ${dateThreshold.toISOString()}`
      );

      // Single query fetching all three states with their corresponding stamp kinds
      const results = await db
        .select({
          agreementId: agreementInReadmodelAgreement.id,
          eserviceId: agreementInReadmodelAgreement.eserviceId,
          consumerId: agreementInReadmodelAgreement.consumerId,
          producerId: agreementInReadmodelAgreement.producerId,
          state: agreementInReadmodelAgreement.state,
          actionDate: agreementStampInReadmodelAgreement.when,
        })
        .from(agreementInReadmodelAgreement)
        .innerJoin(
          agreementStampInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementStampInReadmodelAgreement.agreementId
          )
        )
        .where(
          and(
            eq(agreementInReadmodelAgreement.consumerId, consumerId),
            gte(
              agreementStampInReadmodelAgreement.when,
              dateThreshold.toISOString()
            ),
            or(
              and(
                eq(agreementInReadmodelAgreement.state, agreementState.active),
                eq(agreementStampInReadmodelAgreement.kind, "activation")
              ),
              and(
                eq(
                  agreementInReadmodelAgreement.state,
                  agreementState.rejected
                ),
                eq(agreementStampInReadmodelAgreement.kind, "rejection")
              ),
              and(
                eq(
                  agreementInReadmodelAgreement.state,
                  agreementState.suspended
                ),
                eq(
                  agreementStampInReadmodelAgreement.kind,
                  "suspensionByProducer"
                )
              )
            )
          )
        )
        .orderBy(asc(agreementStampInReadmodelAgreement.when));

      // Group by state using reduce (functional approach)
      const groupedByState = results.reduce((acc, row) => {
        const stateResults = acc.get(row.state) ?? [];
        return new Map(acc).set(row.state, [...stateResults, row]);
      }, new Map<string, typeof results>());

      // Build final results with totalCount per state and limit to 5 per state
      const allResults = Array.from(groupedByState.entries()).flatMap(
        ([state, stateResults]) => {
          const totalCount = stateResults.length;
          return stateResults.slice(0, SECTION_LIST_LIMIT).map((row) => ({
            agreementId: unsafeBrandId<AgreementId>(row.agreementId),
            eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
            consumerId: unsafeBrandId<TenantId>(row.consumerId),
            producerId: unsafeBrandId<TenantId>(row.producerId),
            state: AgreementState.parse(state),
            actionDate: row.actionDate,
            totalCount,
          }));
        }
      );

      logger.info(
        `Retrieved ${allResults.length} sent agreements for consumer ${consumerId} (up to ${SECTION_LIST_LIMIT} per state)`
      );

      return allResults;
    },

    /**
     * Returns agreements received by the producer tenant that are waiting for approval (Pending state).
     * Uses the submission stamp for the action date.
     * Limited to 5 results.
     */
    async getReceivedAgreements(
      producerId: TenantId
    ): Promise<ReceivedAgreement[]> {
      logger.info(
        `Retrieving received agreements for producer ${producerId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select({
          agreementId: agreementInReadmodelAgreement.id,
          eserviceId: agreementInReadmodelAgreement.eserviceId,
          consumerId: agreementInReadmodelAgreement.consumerId,
          producerId: agreementInReadmodelAgreement.producerId,
          actionDate: agreementStampInReadmodelAgreement.when,
        })
        .from(agreementInReadmodelAgreement)
        .innerJoin(
          agreementStampInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementStampInReadmodelAgreement.agreementId
          )
        )
        .where(
          and(
            eq(agreementInReadmodelAgreement.producerId, producerId),
            eq(agreementStampInReadmodelAgreement.kind, "submission"),
            eq(agreementInReadmodelAgreement.state, agreementState.pending),
            gte(
              agreementStampInReadmodelAgreement.when,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(asc(agreementStampInReadmodelAgreement.when));

      const totalCount = results.length;

      logger.info(
        `Retrieved ${results.length} received agreements for tenant ${producerId}`
      );

      return results.slice(0, SECTION_LIST_LIMIT).map((row) => ({
        agreementId: unsafeBrandId<AgreementId>(row.agreementId),
        eserviceId: unsafeBrandId<EServiceId>(row.eserviceId),
        consumerId: unsafeBrandId<TenantId>(row.consumerId),
        producerId: unsafeBrandId<TenantId>(row.producerId),
        actionDate: row.actionDate,
        totalCount,
      }));
    },

    /**
     * Returns delegations sent by the delegator tenant that changed to Active or Rejected.
     * Uses the appropriate stamp for each state's action date:
     * - Active → activation stamp
     * - Rejected → rejection stamp
     * Limited to 5 per state.
     */
    async getSentDelegations(delegatorId: TenantId): Promise<SentDelegation[]> {
      logger.info(
        `Retrieving sent delegations for delegator ${delegatorId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select({
          delegationId: delegationInReadmodelDelegation.id,
          eserviceId: delegationInReadmodelDelegation.eserviceId,
          delegationName: eserviceInReadmodelCatalog.name,
          state: delegationInReadmodelDelegation.state,
          kind: delegationInReadmodelDelegation.kind,
          actionDate: delegationStampInReadmodelDelegation.when,
          counterpartyId: delegationInReadmodelDelegation.delegateId,
        })
        .from(delegationInReadmodelDelegation)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            delegationInReadmodelDelegation.eserviceId
          )
        )
        .innerJoin(
          delegationStampInReadmodelDelegation,
          eq(
            delegationInReadmodelDelegation.id,
            delegationStampInReadmodelDelegation.delegationId
          )
        )
        .where(
          and(
            eq(delegationInReadmodelDelegation.delegatorId, delegatorId),
            or(
              and(
                eq(
                  delegationInReadmodelDelegation.state,
                  delegationState.active
                ),
                eq(delegationStampInReadmodelDelegation.kind, "activation")
              ),
              and(
                eq(
                  delegationInReadmodelDelegation.state,
                  delegationState.rejected
                ),
                eq(delegationStampInReadmodelDelegation.kind, "rejection")
              )
            ),
            gte(
              delegationStampInReadmodelDelegation.when,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(asc(delegationStampInReadmodelDelegation.when));

      const processedResults = processDelegationResults(
        results,
        SECTION_LIST_LIMIT
      );

      logger.info(
        `Retrieved ${processedResults.length} sent delegations for delegator ${delegatorId} (up to ${SECTION_LIST_LIMIT} per state)`
      );

      return processedResults.map((r) => ({
        delegationId: r.delegationId,
        eserviceId: r.eserviceId,
        delegationName: r.delegationName,
        state: r.state,
        delegationKind: r.delegationKind,
        actionDate: r.actionDate,
        totalCount: r.totalCount,
        delegateId: r.counterpartyId,
      }));
    },

    /**
     * Returns delegations received by the delegate tenant that are waiting for approval or revoked.
     * Uses the appropriate stamp for each state's action date:
     * - WaitingForApproval → submission stamp
     * - Revoked → revocation stamp
     * Limited to 5 per state.
     */
    async getReceivedDelegations(
      delegateId: TenantId
    ): Promise<ReceivedDelegation[]> {
      logger.info(
        `Retrieving received delegations for delegate ${delegateId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select({
          delegationId: delegationInReadmodelDelegation.id,
          eserviceId: delegationInReadmodelDelegation.eserviceId,
          delegationName: eserviceInReadmodelCatalog.name,
          state: delegationInReadmodelDelegation.state,
          kind: delegationInReadmodelDelegation.kind,
          actionDate: delegationStampInReadmodelDelegation.when,
          counterpartyId: delegationInReadmodelDelegation.delegatorId,
        })
        .from(delegationInReadmodelDelegation)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            delegationInReadmodelDelegation.eserviceId
          )
        )
        .innerJoin(
          delegationStampInReadmodelDelegation,
          eq(
            delegationInReadmodelDelegation.id,
            delegationStampInReadmodelDelegation.delegationId
          )
        )
        .where(
          and(
            eq(delegationInReadmodelDelegation.delegateId, delegateId),
            or(
              and(
                eq(
                  delegationInReadmodelDelegation.state,
                  delegationState.waitingForApproval
                ),
                eq(delegationStampInReadmodelDelegation.kind, "submission")
              ),
              and(
                eq(
                  delegationInReadmodelDelegation.state,
                  delegationState.revoked
                ),
                eq(delegationStampInReadmodelDelegation.kind, "revocation")
              )
            ),
            gte(
              delegationStampInReadmodelDelegation.when,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(asc(delegationStampInReadmodelDelegation.when));

      const processedResults = processDelegationResults(
        results,
        SECTION_LIST_LIMIT
      );

      logger.info(
        `Retrieved ${processedResults.length} received delegations for delegate ${delegateId} (up to ${SECTION_LIST_LIMIT} per state)`
      );

      return processedResults.map((r) => ({
        delegationId: r.delegationId,
        eserviceId: r.eserviceId,
        delegationName: r.delegationName,
        state: r.state,
        delegationKind: r.delegationKind,
        actionDate: r.actionDate,
        totalCount: r.totalCount,
        delegatorId: r.counterpartyId,
      }));
    },

    /**
     * Returns the list of delegated descriptors that are waiting for approval for a given delegator.
     * Limited to 5 results.
     */
    async getWaitingForApprovalDelegatedDescriptors(
      delegatorId: TenantId
    ): Promise<WaitingForApprovalDelegatedDescriptor[]> {
      logger.info(
        `Retrieving waiting for approval delegated descriptors for delegator ${delegatorId} since ${dateThreshold.toISOString()}`
      );

      const delegatedTenant = alias(
        tenantInReadmodelTenant,
        "delegated_tenant"
      );

      const results = await db
        .select({
          eserviceId: eserviceInReadmodelCatalog.id,
          eserviceName: eserviceInReadmodelCatalog.name,
          descriptorId: eserviceDescriptorInReadmodelCatalog.id,
          descriptorVersion: eserviceDescriptorInReadmodelCatalog.version,
          delegatedTenantName: delegatedTenant.name,
        })
        .from(eserviceDescriptorInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceInReadmodelCatalog.id,
            eserviceDescriptorInReadmodelCatalog.eserviceId
          )
        )
        .innerJoin(
          delegationInReadmodelDelegation,
          and(
            eq(
              delegationInReadmodelDelegation.eserviceId,
              eserviceInReadmodelCatalog.id
            ),
            eq(
              delegationInReadmodelDelegation.delegatorId,
              eserviceInReadmodelCatalog.producerId
            ),
            eq(
              delegationInReadmodelDelegation.kind,
              delegationKind.delegatedProducer
            ),
            eq(delegationInReadmodelDelegation.state, delegationState.active)
          )
        )
        .innerJoin(
          delegatedTenant,
          eq(delegatedTenant.id, delegationInReadmodelDelegation.delegateId)
        )
        .where(
          and(
            eq(
              eserviceDescriptorInReadmodelCatalog.state,
              descriptorState.waitingForApproval
            ),
            eq(eserviceInReadmodelCatalog.producerId, delegatorId)
          )
        )
        .orderBy(asc(eserviceDescriptorInReadmodelCatalog.createdAt));

      logger.info(
        `Retrieved ${results.length} waiting for approval delegated descriptors for delegator ${delegatorId}`
      );

      const processedResults = processDelegatedDescriptorResults(
        results,
        SECTION_LIST_LIMIT
      );

      return processedResults;
    },

    /**
     * Retrieves tenant data (name and selfcareId) by their IDs in batch.
     * Uses request-scoped caching to avoid duplicate lookups.
     */
    async getTenantsByIds(
      tenantIds: TenantId[]
    ): Promise<Map<TenantId, TenantData>> {
      return getCachedEntities(
        tenantIds,
        tenantDataCache,
        async (uncachedIds) => {
          const tenants = await db
            .select({
              id: tenantInReadmodelTenant.id,
              name: tenantInReadmodelTenant.name,
              selfcareId: tenantInReadmodelTenant.selfcareId,
            })
            .from(tenantInReadmodelTenant)
            .where(inArray(tenantInReadmodelTenant.id, uncachedIds));

          return new Map(
            tenants.map((tenant) => [
              unsafeBrandId<TenantId>(tenant.id),
              { name: tenant.name, selfcareId: tenant.selfcareId },
            ])
          );
        },
        logger,
        "tenant data"
      );
    },

    /**
     * Returns verified assigned attributes for a tenant in the last configured frequency hours
     */
    async getVerifiedAssignedAttributes(
      tenantId: TenantId
    ): Promise<VerifiedAssignedAttribute[]> {
      logger.info(
        `Retrieving verified assigned attributes for tenant ${tenantId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select(
          withTotalCount({
            attributeName: attributeInReadmodelAttribute.name,
            verifierId:
              tenantVerifiedAttributeVerifierInReadmodelTenant.tenantVerifierId,
            actionDate:
              tenantVerifiedAttributeVerifierInReadmodelTenant.verificationDate,
          })
        )
        .from(tenantVerifiedAttributeVerifierInReadmodelTenant)
        .innerJoin(
          attributeInReadmodelAttribute,
          eq(
            tenantVerifiedAttributeVerifierInReadmodelTenant.tenantVerifiedAttributeId,
            attributeInReadmodelAttribute.id
          )
        )
        .where(
          and(
            eq(
              tenantVerifiedAttributeVerifierInReadmodelTenant.tenantId,
              tenantId
            ),
            gte(
              tenantVerifiedAttributeVerifierInReadmodelTenant.verificationDate,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(
          desc(
            tenantVerifiedAttributeVerifierInReadmodelTenant.verificationDate
          )
        )
        .limit(5);

      logger.info(
        `Retrieved ${results.length} verified assigned attributes for tenant ${tenantId}`
      );

      return results.map((row) => ({
        attributeName: row.attributeName,
        actionDate: row.actionDate,
        state: "assigned" as const,
        actionPerformer: unsafeBrandId<TenantId>(row.verifierId),
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns verified revoked attributes for a tenant in the last configured frequency hours
     */
    async getVerifiedRevokedAttributes(
      tenantId: TenantId
    ): Promise<VerifiedRevokedAttribute[]> {
      logger.info(
        `Retrieving verified revoked attributes for tenant ${tenantId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select(
          withTotalCount({
            attributeName: attributeInReadmodelAttribute.name,
            revokerId:
              tenantVerifiedAttributeRevokerInReadmodelTenant.tenantRevokerId,
            actionDate:
              tenantVerifiedAttributeRevokerInReadmodelTenant.revocationDate,
          })
        )
        .from(tenantVerifiedAttributeRevokerInReadmodelTenant)
        .innerJoin(
          attributeInReadmodelAttribute,
          eq(
            tenantVerifiedAttributeRevokerInReadmodelTenant.tenantVerifiedAttributeId,
            attributeInReadmodelAttribute.id
          )
        )
        .where(
          and(
            eq(
              tenantVerifiedAttributeRevokerInReadmodelTenant.tenantId,
              tenantId
            ),
            gte(
              tenantVerifiedAttributeRevokerInReadmodelTenant.revocationDate,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(
          desc(tenantVerifiedAttributeRevokerInReadmodelTenant.revocationDate)
        )
        .limit(5);

      logger.info(
        `Retrieved ${results.length} verified revoked attributes for tenant ${tenantId}`
      );

      return results.map((row) => ({
        attributeName: row.attributeName,
        actionDate: row.actionDate,
        state: "revoked" as const,
        actionPerformer: unsafeBrandId<TenantId>(row.revokerId),
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns certified assigned attributes for a tenant in the last configured frequency hours.
     * Assigned: assignment_timestamp >= threshold AND revocation_timestamp IS NULL
     */
    async getCertifiedAssignedAttributes(
      tenantId: TenantId
    ): Promise<CertifiedAssignedAttribute[]> {
      logger.info(
        `Retrieving certified assigned attributes for tenant ${tenantId} since ${dateThreshold.toISOString()}`
      );

      const certifierTenant = alias(
        tenantInReadmodelTenant,
        "certifier_tenant"
      );

      const results = await db
        .select(
          withTotalCount({
            attributeName: attributeInReadmodelAttribute.name,
            actionDate:
              sql<string>`COALESCE(${tenantCertifiedAttributeInReadmodelTenant.assignmentTimestamp}, ${tenantCertifiedDiscreteAttributeInReadmodelTenant.assignmentTimestamp})`.as(
                "action_date"
              ),
            certifierName:
              sql<string>`COALESCE(${certifierTenant.name}, ${attributeInReadmodelAttribute.origin})`.as(
                "certifier_name"
              ),
          })
        )
        .from(attributeInReadmodelAttribute)
        .leftJoin(
          tenantCertifiedAttributeInReadmodelTenant,
          and(
            eq(
              tenantCertifiedAttributeInReadmodelTenant.attributeId,
              attributeInReadmodelAttribute.id
            ),
            eq(attributeInReadmodelAttribute.kind, attributeKind.certified),
            eq(tenantCertifiedAttributeInReadmodelTenant.tenantId, tenantId),
            gte(
              tenantCertifiedAttributeInReadmodelTenant.assignmentTimestamp,
              dateThreshold.toISOString()
            ),
            isNull(
              tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp
            )
          )
        )
        .leftJoin(
          tenantCertifiedDiscreteAttributeInReadmodelTenant,
          and(
            eq(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.attributeId,
              attributeInReadmodelAttribute.id
            ),
            eq(
              attributeInReadmodelAttribute.kind,
              attributeKind.certifiedDiscrete
            ),
            eq(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.tenantId,
              tenantId
            ),
            gte(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.assignmentTimestamp,
              dateThreshold.toISOString()
            ),
            isNull(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.revocationTimestamp
            )
          )
        )
        .leftJoin(
          tenantFeatureInReadmodelTenant,
          and(
            eq(
              tenantFeatureInReadmodelTenant.certifierId,
              attributeInReadmodelAttribute.origin
            ),
            eq(tenantFeatureInReadmodelTenant.kind, "PersistentCertifier")
          )
        )
        .leftJoin(
          certifierTenant,
          eq(certifierTenant.id, tenantFeatureInReadmodelTenant.tenantId)
        )
        .where(
          or(
            isNotNull(tenantCertifiedAttributeInReadmodelTenant.attributeId),
            isNotNull(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.attributeId
            )
          )
        )
        .orderBy(
          desc(
            sql`COALESCE(${tenantCertifiedAttributeInReadmodelTenant.assignmentTimestamp}, ${tenantCertifiedDiscreteAttributeInReadmodelTenant.assignmentTimestamp})`
          )
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} certified assigned attributes for tenant ${tenantId}`
      );

      return results.map((row) => ({
        attributeName: row.attributeName,
        actionDate: row.actionDate,
        certifierName: row.certifierName,
        state: "assigned" as const,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns certified revoked attributes for a tenant in the last configured frequency hours.
     * Revoked: revocation_timestamp >= threshold
     */
    async getCertifiedRevokedAttributes(
      tenantId: TenantId
    ): Promise<CertifiedRevokedAttribute[]> {
      logger.info(
        `Retrieving certified revoked attributes for tenant ${tenantId} since ${dateThreshold.toISOString()}`
      );

      const certifierTenant = alias(
        tenantInReadmodelTenant,
        "certifier_tenant"
      );

      const results = await db
        .select(
          withTotalCount({
            attributeName: attributeInReadmodelAttribute.name,
            actionDate:
              sql<string>`COALESCE(${tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp}, ${tenantCertifiedDiscreteAttributeInReadmodelTenant.revocationTimestamp})`.as(
                "action_date"
              ),
            certifierName:
              sql<string>`COALESCE(${certifierTenant.name}, ${attributeInReadmodelAttribute.origin})`.as(
                "certifier_name"
              ),
          })
        )
        .from(attributeInReadmodelAttribute)
        .leftJoin(
          tenantCertifiedAttributeInReadmodelTenant,
          and(
            eq(
              tenantCertifiedAttributeInReadmodelTenant.attributeId,
              attributeInReadmodelAttribute.id
            ),
            eq(attributeInReadmodelAttribute.kind, attributeKind.certified),
            eq(tenantCertifiedAttributeInReadmodelTenant.tenantId, tenantId),
            gte(
              tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp,
              dateThreshold.toISOString()
            )
          )
        )
        .leftJoin(
          tenantCertifiedDiscreteAttributeInReadmodelTenant,
          and(
            eq(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.attributeId,
              attributeInReadmodelAttribute.id
            ),
            eq(
              attributeInReadmodelAttribute.kind,
              attributeKind.certifiedDiscrete
            ),
            eq(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.tenantId,
              tenantId
            ),
            gte(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.revocationTimestamp,
              dateThreshold.toISOString()
            )
          )
        )
        .leftJoin(
          tenantFeatureInReadmodelTenant,
          and(
            eq(
              tenantFeatureInReadmodelTenant.certifierId,
              attributeInReadmodelAttribute.origin
            ),
            eq(tenantFeatureInReadmodelTenant.kind, "PersistentCertifier")
          )
        )
        .leftJoin(
          certifierTenant,
          eq(certifierTenant.id, tenantFeatureInReadmodelTenant.tenantId)
        )
        .where(
          or(
            isNotNull(tenantCertifiedAttributeInReadmodelTenant.attributeId),
            isNotNull(
              tenantCertifiedDiscreteAttributeInReadmodelTenant.attributeId
            )
          )
        )
        .orderBy(
          desc(
            sql`COALESCE(${tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp}, ${tenantCertifiedDiscreteAttributeInReadmodelTenant.revocationTimestamp})`
          )
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} certified revoked attributes for tenant ${tenantId}`
      );

      return results.map((row) => ({
        attributeName: row.attributeName,
        actionDate: row.actionDate,
        certifierName: row.certifierName,
        state: "revoked" as const,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Retrieves e-service names by their IDs in batch.
     * Uses request-scoped caching to avoid duplicate lookups.
     */
    async getEServicesByIds(
      eserviceIds: EServiceId[]
    ): Promise<Map<EServiceId, string>> {
      return getCachedEntities(
        eserviceIds,
        eserviceNameCache,
        async (uncachedIds) => {
          const eservices = await db
            .select({
              id: eserviceInReadmodelCatalog.id,
              name: eserviceInReadmodelCatalog.name,
            })
            .from(eserviceInReadmodelCatalog)
            .where(inArray(eserviceInReadmodelCatalog.id, uncachedIds));

          return new Map(
            eservices.map((eservice) => [
              unsafeBrandId<EServiceId>(eservice.id),
              eservice.name,
            ])
          );
        },
        logger,
        "e-services"
      );
    },

    /**
     * Returns purposes sent by the consumer tenant that changed to Active, Rejected, or WaitingForApproval.
     * Limited to 5 per state.
     */
    async getSentPurposes(consumerId: TenantId): Promise<SentPurpose[]> {
      logger.info(
        `Retrieving sent purposes for consumer ${consumerId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .selectDistinctOn([purposeInReadmodelPurpose.id], {
          purposeId: purposeInReadmodelPurpose.id,
          purposeTitle: purposeInReadmodelPurpose.title,
          consumerId: purposeInReadmodelPurpose.consumerId,
          state: purposeVersionInReadmodelPurpose.state,
          updatedAt: purposeVersionInReadmodelPurpose.updatedAt,
          createdAt: purposeVersionInReadmodelPurpose.createdAt,
        })
        .from(purposeInReadmodelPurpose)
        .innerJoin(
          purposeVersionInReadmodelPurpose,
          and(
            eq(
              purposeInReadmodelPurpose.id,
              purposeVersionInReadmodelPurpose.purposeId
            ),
            eq(
              purposeInReadmodelPurpose.metadataVersion,
              purposeVersionInReadmodelPurpose.metadataVersion
            )
          )
        )
        .where(
          and(
            eq(purposeInReadmodelPurpose.consumerId, consumerId),
            or(
              gte(
                purposeVersionInReadmodelPurpose.updatedAt,
                dateThreshold.toISOString()
              ),
              and(
                isNull(purposeVersionInReadmodelPurpose.updatedAt),
                gte(
                  purposeVersionInReadmodelPurpose.createdAt,
                  dateThreshold.toISOString()
                )
              )
            ),
            or(
              eq(
                purposeVersionInReadmodelPurpose.state,
                purposeVersionState.active
              ),
              eq(
                purposeVersionInReadmodelPurpose.state,
                purposeVersionState.rejected
              ),
              eq(
                purposeVersionInReadmodelPurpose.state,
                purposeVersionState.waitingForApproval
              )
            )
          )
        )
        .orderBy(
          purposeInReadmodelPurpose.id,
          asc(
            sql`COALESCE(${purposeVersionInReadmodelPurpose.updatedAt}, ${purposeVersionInReadmodelPurpose.createdAt})`
          )
        );

      const allResults = groupAndMapSentPurposeResults(results);

      logger.info(
        `Retrieved ${allResults.length} sent purposes for consumer ${consumerId} (up to ${SECTION_LIST_LIMIT} per state)`
      );

      return allResults;
    },

    /**
     * Returns purposes received by the producer tenant, or by its active producer delegate
     * when they are waiting for approval.
     * Includes self-consumption (autofruizione) purposes where the tenant is both producer and consumer.
     * Includes consumer name via join with tenant table.
     * Limited to 5 per state.
     */
    async getReceivedPurposes(tenantId: TenantId): Promise<ReceivedPurpose[]> {
      logger.info(
        `Retrieving received purposes for tenant ${tenantId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .selectDistinctOn([purposeInReadmodelPurpose.id], {
          purposeId: purposeInReadmodelPurpose.id,
          purposeTitle: purposeInReadmodelPurpose.title,
          consumerId: purposeInReadmodelPurpose.consumerId,
          consumerName: tenantInReadmodelTenant.name,
          state: purposeVersionInReadmodelPurpose.state,
          updatedAt: purposeVersionInReadmodelPurpose.updatedAt,
          createdAt: purposeVersionInReadmodelPurpose.createdAt,
        })
        .from(purposeInReadmodelPurpose)
        .innerJoin(
          purposeVersionInReadmodelPurpose,
          and(
            eq(
              purposeInReadmodelPurpose.id,
              purposeVersionInReadmodelPurpose.purposeId
            ),
            eq(
              purposeInReadmodelPurpose.metadataVersion,
              purposeVersionInReadmodelPurpose.metadataVersion
            )
          )
        )
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            purposeInReadmodelPurpose.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .leftJoin(
          delegationInReadmodelDelegation,
          and(
            eq(
              delegationInReadmodelDelegation.eserviceId,
              eserviceInReadmodelCatalog.id
            ),
            eq(
              delegationInReadmodelDelegation.delegatorId,
              eserviceInReadmodelCatalog.producerId
            ),
            eq(
              delegationInReadmodelDelegation.kind,
              delegationKind.delegatedProducer
            ),
            eq(delegationInReadmodelDelegation.state, delegationState.active)
          )
        )
        .innerJoin(
          tenantInReadmodelTenant,
          eq(purposeInReadmodelPurpose.consumerId, tenantInReadmodelTenant.id)
        )
        .where(
          and(
            or(
              gte(
                purposeVersionInReadmodelPurpose.updatedAt,
                dateThreshold.toISOString()
              ),
              and(
                isNull(purposeVersionInReadmodelPurpose.updatedAt),
                gte(
                  purposeVersionInReadmodelPurpose.createdAt,
                  dateThreshold.toISOString()
                )
              )
            ),
            or(
              and(
                eq(
                  purposeVersionInReadmodelPurpose.state,
                  purposeVersionState.active
                ),
                eq(eserviceInReadmodelCatalog.producerId, tenantId)
              ),
              and(
                eq(
                  purposeVersionInReadmodelPurpose.state,
                  purposeVersionState.waitingForApproval
                ),
                or(
                  and(
                    eq(eserviceInReadmodelCatalog.producerId, tenantId),
                    isNull(delegationInReadmodelDelegation.id)
                  ),
                  eq(delegationInReadmodelDelegation.delegateId, tenantId)
                )
              )
            )
          )
        )
        .orderBy(
          purposeInReadmodelPurpose.id,
          asc(
            sql`COALESCE(${purposeVersionInReadmodelPurpose.updatedAt}, ${purposeVersionInReadmodelPurpose.createdAt})`
          )
        );

      const allResults = groupAndMapReceivedPurposeResults(results);

      logger.info(
        `Retrieved ${allResults.length} received purposes for tenant ${tenantId} (up to ${SECTION_LIST_LIMIT} per state)`
      );

      return allResults;
    },

    /**
     * Retrieves the latest published descriptor ID for each e-service.
     * Returns a map of eserviceId to descriptorId.
     */
    async getLatestPublishedDescriptorIds(
      eserviceIds: EServiceId[]
    ): Promise<Map<EServiceId, DescriptorId>> {
      if (eserviceIds.length === 0) {
        return new Map();
      }

      logger.info(
        `Retrieving latest published descriptor IDs for ${eserviceIds.length} e-services`
      );

      const results = await db
        .select({
          eserviceId: eserviceDescriptorInReadmodelCatalog.eserviceId,
          descriptorId: eserviceDescriptorInReadmodelCatalog.id,
          version: eserviceDescriptorInReadmodelCatalog.version,
        })
        .from(eserviceDescriptorInReadmodelCatalog)
        .where(
          and(
            inArray(
              eserviceDescriptorInReadmodelCatalog.eserviceId,
              eserviceIds
            ),
            eq(eserviceDescriptorInReadmodelCatalog.state, "Published")
          )
        )
        .orderBy(desc(eserviceDescriptorInReadmodelCatalog.version));

      // Group by eserviceId and take the highest version (first in ordered results)
      const descriptorMap = new Map<EServiceId, DescriptorId>();
      for (const row of results) {
        const eserviceId = unsafeBrandId<EServiceId>(row.eserviceId);
        if (!descriptorMap.has(eserviceId)) {
          descriptorMap.set(
            eserviceId,
            unsafeBrandId<DescriptorId>(row.descriptorId)
          );
        }
      }

      return descriptorMap;
    },

    /**
     * Risk analyses written by the admin, waiting for the reviewer's signature.
     */
    async getReviewerRiskAnalysesToApprove(
      consumerId: TenantId,
      reviewerId: UserId
    ): Promise<ReviewerRiskAnalysis[]> {
      logger.info(
        `Retrieving risk analyses to approve for reviewer ${reviewerId} of tenant ${consumerId}`
      );
      return getReviewerRiskAnalyses(
        consumerId,
        reviewerId,
        eq(
          purposeInReadmodelPurpose.reviewerWorkflowSigningState,
          riskAnalysisSigningState.submitted
        ),
        sql`${riskAnalysisReviewerInReadmodelPurpose.sentToReviewerAt} DESC NULLS LAST`
      );
    },

    /**
     * Risk analyses the reviewer has to write and sign.
     */
    async getReviewerRiskAnalysesToFill(
      consumerId: TenantId,
      reviewerId: UserId
    ): Promise<ReviewerRiskAnalysis[]> {
      logger.info(
        `Retrieving risk analyses to fill for reviewer ${reviewerId} of tenant ${consumerId}`
      );
      return getReviewerRiskAnalyses(
        consumerId,
        reviewerId,
        eq(
          purposeInReadmodelPurpose.reviewerWorkflowSigningState,
          riskAnalysisSigningState.assigned
        ),
        sql`${riskAnalysisReviewerInReadmodelPurpose.sentToReviewerAt} DESC NULLS LAST`
      );
    },

    /**
     * Purposes with a risk analysis assigned to the reviewer, published in the
     * last configured frequency hours.
     */
    async getReviewerPublishedPurposes(
      consumerId: TenantId,
      reviewerId: UserId
    ): Promise<ReviewerRiskAnalysis[]> {
      logger.info(
        `Retrieving published purposes for reviewer ${reviewerId} of tenant ${consumerId} since ${dateThreshold.toISOString()}`
      );
      const lastActivation = sql`(
        SELECT MAX(${purposeVersionInReadmodelPurpose.firstActivationAt})
        FROM ${purposeVersionInReadmodelPurpose}
        WHERE ${purposeVersionInReadmodelPurpose.purposeId} = ${purposeInReadmodelPurpose.id}
          AND ${purposeVersionInReadmodelPurpose.state} = ${purposeVersionState.active}
      )`;
      return getReviewerRiskAnalyses(
        consumerId,
        reviewerId,
        sql`${lastActivation} >= ${dateThreshold.toISOString()}`,
        sql`${lastActivation} DESC`
      );
    },

    /**
     * Risk analyses assigned to the reviewer, signed by another reviewer in the
     * last configured frequency hours.
     */
    async getReviewerRiskAnalysesSignedByOthers(
      consumerId: TenantId,
      reviewerId: UserId
    ): Promise<ReviewerRiskAnalysis[]> {
      logger.info(
        `Retrieving risk analyses signed by other reviewers for reviewer ${reviewerId} of tenant ${consumerId} since ${dateThreshold.toISOString()}`
      );
      return getReviewerRiskAnalyses(
        consumerId,
        reviewerId,
        and(
          eq(
            purposeInReadmodelPurpose.reviewerWorkflowSigningState,
            riskAnalysisSigningState.signed
          ),
          ne(purposeInReadmodelPurpose.reviewerWorkflowSignedBy, reviewerId),
          gte(
            purposeInReadmodelPurpose.reviewerWorkflowSignedAt,
            dateThreshold.toISOString()
          )
        ),
        desc(purposeInReadmodelPurpose.reviewerWorkflowSignedAt)
      );
    },

    /**
     * Returns all users who have email notification preference set to "Digest"
     */
    async getUsersWithDigestPreference(): Promise<DigestUser[]> {
      const queryResult = await db
        .select({
          userId: userNotificationConfigInReadmodelNotificationConfig.userId,
          tenantId:
            userNotificationConfigInReadmodelNotificationConfig.tenantId,
          userRoles:
            userNotificationConfigInReadmodelNotificationConfig.userRoles,
        })
        .from(userNotificationConfigInReadmodelNotificationConfig)
        .where(
          eq(
            userNotificationConfigInReadmodelNotificationConfig.emailDigestPreference,
            true
          )
        );

      return queryResult.map((row) => ({
        userId: unsafeBrandId<UserId>(row.userId),
        tenantId: unsafeBrandId<TenantId>(row.tenantId),
        userRoles: row.userRoles.map((r) => UserRole.parse(r)),
      }));
    },

    /**
     * Returns pending delegated eservice and descriptor archiving requests for the producer
     * (requests made by its delegate) in the last configured frequency hours.
     * Limited to 5 results.
     */
    async getReceivedDelegationArchivingRequests(
      producerId: TenantId
    ): Promise<DelegatedArchivingRequest[]> {
      logger.info(
        `Retrieving received delegation archiving requests for producer ${producerId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select(
          withTotalCount({
            eserviceId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            descriptorId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
            requestedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.requestedAt,
            acceptedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt,
            rejectedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt,
            eserviceName: eserviceInReadmodelCatalog.name,
            descriptorVersion: eserviceDescriptorInReadmodelCatalog.version,
          })
        )
        .from(eserviceDescriptorArchivingRequestInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .leftJoin(
          eserviceDescriptorInReadmodelCatalog,
          and(
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
              eserviceDescriptorInReadmodelCatalog.eserviceId
            ),
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
              eserviceDescriptorInReadmodelCatalog.id
            )
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            gte(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.requestedAt,
              dateThreshold.toISOString()
            ),
            isNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt
            ),
            isNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt
            )
          )
        )
        .orderBy(
          desc(eserviceDescriptorArchivingRequestInReadmodelCatalog.requestedAt)
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} received delegation archiving requests for producer ${producerId}`
      );

      return results.map((row) => ({
        eserviceId: row.eserviceId,
        descriptorId: row.descriptorId,
        eserviceName: row.eserviceName,
        requestedAt: row.requestedAt,
        acceptedAt: row.acceptedAt,
        rejectedAt: row.rejectedAt,
        descriptorVersion: row.descriptorVersion,
        producerId: producerId,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns approved delegated eservice and descriptor archiving requests for the producer
     * (requests made by its delegate) in the last configured frequency hours.
     * Limited to 5 results.
     */
    async getApprovedDelegationArchivingRequests(
      producerId: TenantId
    ): Promise<DelegatedArchivingRequest[]> {
      logger.info(
        `Retrieving approved delegation archiving requests for producer ${producerId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select(
          withTotalCount({
            eserviceId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            descriptorId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
            requestedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.requestedAt,
            acceptedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt,
            rejectedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt,
            eserviceName: eserviceInReadmodelCatalog.name,
            descriptorVersion: eserviceDescriptorInReadmodelCatalog.version,
          })
        )
        .from(eserviceDescriptorArchivingRequestInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .leftJoin(
          eserviceDescriptorInReadmodelCatalog,
          and(
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
              eserviceDescriptorInReadmodelCatalog.eserviceId
            ),
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
              eserviceDescriptorInReadmodelCatalog.id
            )
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            gte(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt,
              dateThreshold.toISOString()
            ),
            isNotNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt
            ),
            isNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt
            )
          )
        )
        .orderBy(
          desc(eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt)
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} approved delegation archiving requests for producer ${producerId}`
      );

      return results.map((row) => ({
        eserviceId: row.eserviceId,
        descriptorId: row.descriptorId,
        eserviceName: row.eserviceName,
        requestedAt: row.requestedAt,
        descriptorVersion: row.descriptorVersion,
        producerId: producerId,
        totalCount: row.totalCount,
        acceptedAt: row.acceptedAt,
        rejectedAt: row.rejectedAt,
      }));
    },

    /**
     * Returns rejected delegated eservice and descriptor archiving requests for the producer
     * (requests made by its delegate) in the last configured frequency hours.
     * Limited to 5 results.
     */
    async getRejectedDelegationArchivingRequests(
      producerId: TenantId
    ): Promise<DelegatedArchivingRequest[]> {
      logger.info(
        `Retrieving rejected delegation archiving requests for producer ${producerId} since ${dateThreshold.toISOString()}`
      );

      const results = await db
        .select(
          withTotalCount({
            eserviceId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            descriptorId:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
            requestedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.requestedAt,
            acceptedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt,
            rejectedAt:
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt,
            eserviceName: eserviceInReadmodelCatalog.name,
            descriptorVersion: eserviceDescriptorInReadmodelCatalog.version,
          })
        )
        .from(eserviceDescriptorArchivingRequestInReadmodelCatalog)
        .innerJoin(
          eserviceInReadmodelCatalog,
          eq(
            eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .leftJoin(
          eserviceDescriptorInReadmodelCatalog,
          and(
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId,
              eserviceDescriptorInReadmodelCatalog.eserviceId
            ),
            eq(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId,
              eserviceDescriptorInReadmodelCatalog.id
            )
          )
        )
        .where(
          and(
            eq(eserviceInReadmodelCatalog.producerId, producerId),
            gte(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt,
              dateThreshold.toISOString()
            ),
            isNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.acceptedAt
            ),
            isNotNull(
              eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt
            )
          )
        )
        .orderBy(
          desc(eserviceDescriptorArchivingRequestInReadmodelCatalog.rejectedAt)
        )
        .limit(SECTION_LIST_LIMIT);

      logger.info(
        `Retrieved ${results.length} rejected delegation archiving requests for producer ${producerId}`
      );

      return results.map((row) => ({
        eserviceId: row.eserviceId,
        descriptorId: row.descriptorId,
        eserviceName: row.eserviceName,
        requestedAt: row.requestedAt,
        acceptedAt: row.acceptedAt,
        rejectedAt: row.rejectedAt,
        descriptorVersion: row.descriptorVersion,
        producerId: producerId,
        totalCount: row.totalCount,
      }));
    },

    /**
     * Returns all risk analysis that have been approved
     * in the last configured frequency hours.
     * Limited to 5 results.
     */
    async getApprovedRiskAnalysis(
      consumerId: TenantId
    ): Promise<ApprovedRiskAnalysisQueryResult[]> {
      const results = await db
        .select(
          withTotalCount({
            purposeId: purposeInReadmodelPurpose.id,
            purposeTitle: purposeInReadmodelPurpose.title,
            signedAt: purposeInReadmodelPurpose.reviewerWorkflowSignedAt,
          })
        )
        .from(purposeInReadmodelPurpose)
        .where(
          and(
            eq(purposeInReadmodelPurpose.consumerId, consumerId),
            eq(
              purposeInReadmodelPurpose.reviewerWorkflowSigningState,
              riskAnalysisSigningState.signed
            ),
            isNotNull(purposeInReadmodelPurpose.reviewerWorkflowSignedAt),
            gte(
              purposeInReadmodelPurpose.reviewerWorkflowSignedAt,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(desc(purposeInReadmodelPurpose.reviewerWorkflowSignedAt))
        .limit(SECTION_LIST_LIMIT);

      return results
        .filter(
          (row): row is typeof row & { signedAt: string } =>
            row.signedAt !== null
        )
        .map((row) => ({
          purposeId: unsafeBrandId<PurposeId>(row.purposeId),
          purposeTitle: row.purposeTitle,
          consumerId: consumerId,
          signedAt: row.signedAt,
          totalCount: row.totalCount,
        }));
    },

    /**
     * Returns all risk analysis that have been rejected
     * in the last configured frequency hours.
     * Limited to 5 results.
     */
    async getRejectedRiskAnalysis(
      consumerId: TenantId
    ): Promise<RejectedRiskAnalysisQueryResult[]> {
      const results = await db
        .select(
          withTotalCount({
            purposeId: purposeInReadmodelPurpose.id,
            purposeTitle: purposeInReadmodelPurpose.title,
            rejectedAt: purposeInReadmodelPurpose.reviewerWorkflowRejectedAt,
          })
        )
        .from(purposeInReadmodelPurpose)
        .where(
          and(
            eq(purposeInReadmodelPurpose.consumerId, consumerId),
            isNotNull(purposeInReadmodelPurpose.reviewerWorkflowRejectedAt),
            eq(
              purposeInReadmodelPurpose.reviewerWorkflowSigningState,
              riskAnalysisSigningState.rejected
            ),
            gte(
              purposeInReadmodelPurpose.reviewerWorkflowRejectedAt,
              dateThreshold.toISOString()
            )
          )
        )
        .orderBy(desc(purposeInReadmodelPurpose.reviewerWorkflowRejectedAt))
        .limit(SECTION_LIST_LIMIT);

      return results
        .filter(
          (row): row is typeof row & { rejectedAt: string } =>
            row.rejectedAt !== null
        )
        .map((row) => ({
          purposeId: unsafeBrandId<PurposeId>(row.purposeId),
          purposeTitle: row.purposeTitle,
          consumerId: consumerId,
          rejectedAt: row.rejectedAt,
          totalCount: row.totalCount,
        }));
    },
  };
}

export type ReadModelService = ReturnType<typeof readModelServiceBuilder>;
