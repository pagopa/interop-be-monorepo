import {
  and,
  asc,
  Column,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  notExists,
  or,
  SQL,
  sql,
  SQLWrapper,
} from "drizzle-orm";
import { alias, PgSelect } from "drizzle-orm/pg-core";
import {
  ascLower,
  createListResult,
  descLower,
  escapeSqlLike,
  ilikeEscaped,
  M2MAdminAuthData,
  M2MAuthData,
  UIAuthData,
  withTotalCount,
} from "pagopa-interop-commons";
import {
  AttributeId,
  EService,
  Agreement,
  AgreementId,
  AgreementState,
  ListResult,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  purposeTemplateState,
  DescriptorId,
  WithMetadata,
  Attribute,
  EServiceId,
  TenantId,
  Tenant,
  Delegation,
  DelegationState,
  DelegationKind,
  EServiceTemplate,
  EServiceTemplateId,
  descriptorState,
  agreementState,
  AgreementStampKind,
  DescriptorState,
  delegationState,
  delegationKind,
  Document,
  unsafeBrandId,
  EServiceDocumentId,
  stringToDate,
  AttributeKind,
  TenantKind,
  attributeCertifiedDiscreteComparator,
  attributeKind,
  EServiceMode,
  archivingScope,
  tenantKind,
  purposeVersionState,
} from "pagopa-interop-models";
import {
  aggregateAgreementArray,
  aggregateAttributeArray,
  aggregateDelegation,
  aggregateEserviceArray,
  CatalogReadModelService,
  EServiceTemplateReadModelService,
  TenantReadModelService,
  toAgreementAggregatorArray,
  toDelegationAggregator,
  toEServiceAggregatorArray,
} from "pagopa-interop-readmodel";
import {
  agreementAttributeInReadmodelAgreement,
  agreementConsumerDocumentInReadmodelAgreement,
  agreementContractInReadmodelAgreement,
  agreementInReadmodelAgreement,
  agreementStampInReadmodelAgreement,
  attributeInReadmodelAttribute,
  delegationContractDocumentInReadmodelDelegation,
  delegationInReadmodelDelegation,
  delegationStampInReadmodelDelegation,
  DrizzleReturnType,
  eserviceDescriptorAttributeInReadmodelCatalog,
  eserviceDescriptorDocumentInReadmodelCatalog,
  eserviceDescriptorInReadmodelCatalog,
  eserviceDescriptorInterfaceInReadmodelCatalog,
  eserviceDescriptorRejectionReasonInReadmodelCatalog,
  eserviceDescriptorTemplateVersionRefInReadmodelCatalog,
  eserviceDescriptorAsyncExchangePropertiesInReadmodelCatalog,
  eserviceInReadmodelCatalog,
  eserviceRiskAnalysisAnswerInReadmodelCatalog,
  eserviceRiskAnalysisInReadmodelCatalog,
  tenantInReadmodelTenant,
  eserviceTemplateInReadmodelEserviceTemplate,
  DrizzleTransactionType,
  agreementSignedContractInReadmodelAgreement,
  delegationSignedContractDocumentInReadmodelDelegation,
  eserviceDescriptorArchivingScheduleInReadmodelCatalog,
  eserviceDescriptorArchivingRequestInReadmodelCatalog,
  purposeTemplateEserviceDescriptorInReadmodelPurposeTemplate,
  eserviceTemplateVersionPurposeTemplateInReadmodelPurposeTemplate,
  purposeTemplateInReadmodelPurposeTemplate,
  tenantCertifiedDiscreteAttributeInReadmodelTenant,
  tenantCertifiedAttributeInReadmodelTenant,
  purposeInReadmodelPurpose,
  purposeVersionInReadmodelPurpose,
} from "pagopa-interop-readmodel-models";
import { tenantKindHistory } from "pagopa-interop-tenant-kind-history-db-models";
import { match } from "ts-pattern";

import {
  ApiGetEServicesFilters,
  ConsumerEServicesSortBy,
  ProducerDashboardConsumerResult,
  Consumer,
  EServiceProducerCategory,
  EServiceQueryResult,
  EServicesQueryFilters,
  EServiceSortBy,
  minTemplateInstancesGroupSize,
  ArchivingAgreementRow,
  DateNameSortBy,
  producerCategoryAttributeCodes,
  ArchivingRow,
  EServiceMonitoringAgreementsCounters,
  ProducerDashboardEServices,
} from "../model/domain/models.js";
import {
  activeDescriptorStates,
  catalogRelevantDescriptorStates,
  catalogVisibleDescriptorStates,
} from "./descriptorStates.js";
import {
  eserviceKeywordFilter,
  eserviceKeywordRelevance,
  eserviceProducerJoin,
  eserviceTemplateKeywordFilter,
  eserviceTemplateKeywordRelevance,
} from "./keywordSearch.js";
import { hasRoleToAccessInactiveDescriptors } from "./validators.js";

// Descriptors counted as versions of an e-service in the monitoring tab.
const monitoredDescriptorStates: DescriptorState[] = [
  descriptorState.published,
  descriptorState.deprecated,
  descriptorState.suspended,
  descriptorState.archiving,
  descriptorState.archivingSuspended,
];

const existsValidDescriptor = (
  readmodelDB: DrizzleTransactionType
): SQL<unknown> | undefined =>
  exists(
    readmodelDB
      .select()
      .from(eserviceDescriptorInReadmodelCatalog)
      .where(
        and(
          eq(
            eserviceDescriptorInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          ),
          inArray(
            eserviceDescriptorInReadmodelCatalog.state,
            activeDescriptorStates
          )
        )
      )
  );

const existsCatalogVisibleDescriptor = (
  readmodelDB: DrizzleTransactionType
): SQL<unknown> | undefined =>
  exists(
    readmodelDB
      .select()
      .from(eserviceDescriptorInReadmodelCatalog)
      .where(
        and(
          eq(
            eserviceDescriptorInReadmodelCatalog.eserviceId,
            eserviceInReadmodelCatalog.id
          ),
          inArray(
            eserviceDescriptorInReadmodelCatalog.state,
            catalogVisibleDescriptorStates
          )
        )
      )
  );

// The template state does not count. A template is available when the catalog
// shows at least one of its instances. The visibility rule is part of this
// check, so instancesCondition holds only the other filters on the instances.
export const existsAvailableTemplateInstance = (
  tx: DrizzleTransactionType,
  instancesCondition: SQL | undefined
): SQL =>
  exists(
    tx
      .select()
      .from(eserviceInReadmodelCatalog)
      .where(
        and(
          eq(
            eserviceInReadmodelCatalog.templateId,
            eserviceTemplateInReadmodelEserviceTemplate.id
          ),
          existsCatalogVisibleDescriptor(tx),
          instancesCondition
        )
      )
  );

/**
 * Without a keyword, apply the requested sort, then id.
 * With a keyword, relevance leads unless sorting by date; then relevance
 * ranks results with the same date. RELEVANCE uses createdAt DESC as its
 * secondary sort. id is always the final tie-breaker.
 */
const getEServicesOrderBy = (
  sortBy: EServiceSortBy,
  resultRelevance: SQLWrapper | undefined,
  {
    name,
    createdAt,
    id,
  }: {
    name: Column;
    createdAt: Column;
    id: Column;
  } = eserviceInReadmodelCatalog
): SQL[] => {
  const sortByOrder = match(sortBy)
    .with("NAME_ASC", () => ascLower(name))
    .with("NAME_DESC", () => descLower(name))
    .with("CREATED_AT_ASC", () => asc(createdAt))
    .with("CREATED_AT_DESC", "RELEVANCE", () => desc(createdAt))
    .exhaustive();

  const idOrder = asc(id);

  if (resultRelevance === undefined) {
    return [sortByOrder, idOrder];
  }

  const relevanceOrder = desc(resultRelevance);

  return sortBy === "CREATED_AT_ASC" || sortBy === "CREATED_AT_DESC"
    ? [sortByOrder, relevanceOrder, idOrder]
    : [relevanceOrder, sortByOrder, idOrder];
};

/**
 * Instance-specific filters disable grouping; templateId opens a collection
 * and lists its individual instances.
 */
const isTemplateGroupingCompatible = ({
  onlyActiveEservices,
  subscribedByRequester,
  hasLinkedPurposeTemplates,
  onlySignalHubEnabled,
  producersIds,
  producerCategories,
  templateId,
}: Pick<
  EServicesQueryFilters,
  | "onlyActiveEservices"
  | "subscribedByRequester"
  | "hasLinkedPurposeTemplates"
  | "onlySignalHubEnabled"
  | "producersIds"
  | "producerCategories"
  | "templateId"
>): boolean =>
  !onlyActiveEservices &&
  subscribedByRequester === undefined &&
  !hasLinkedPurposeTemplates &&
  onlySignalHubEnabled === undefined &&
  producersIds.length === 0 &&
  producerCategories.length === 0 &&
  templateId === undefined;

/**
 * Count filtered instances without the keyword. The inner join leaves instances
 * of missing templates as single e-services.
 */
const getTemplateInstanceCounts = (
  tx: DrizzleTransactionType,
  instancesCondition: SQL | undefined
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
) =>
  tx
    .select({
      templateId: eserviceInReadmodelCatalog.templateId,
      numInstances: count(eserviceInReadmodelCatalog.id).as("numInstances"),
    })
    .from(eserviceInReadmodelCatalog)
    .innerJoin(
      eserviceTemplateInReadmodelEserviceTemplate,
      eq(
        eserviceTemplateInReadmodelEserviceTemplate.id,
        eserviceInReadmodelCatalog.templateId
      )
    )
    .where(instancesCondition)
    .groupBy(eserviceInReadmodelCatalog.templateId)
    .as("template_instances");

const buildSingleEServicesQuery = (
  tx: DrizzleTransactionType,
  keyword: string | undefined
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
) =>
  tx
    .select({
      resultType: sql<EServiceQueryResult["resultType"]>`'eservice'`.as(
        "resultType"
      ),
      id: eserviceInReadmodelCatalog.id,
      name: eserviceInReadmodelCatalog.name,
      createdAt: eserviceInReadmodelCatalog.createdAt,
      relevance: sql<number>`${
        keyword === undefined ? sql`0` : eserviceKeywordRelevance(keyword)
      }`.as("relevance"),
      numInstances: sql<number>`0`.as("numInstances"),
    })
    .from(eserviceInReadmodelCatalog)
    .leftJoin(tenantInReadmodelTenant, eserviceProducerJoin);

const buildTemplateGroupsQuery = (
  tx: DrizzleTransactionType,
  keyword: string | undefined,
  templateInstanceCounts: ReturnType<typeof getTemplateInstanceCounts>
  // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
) =>
  tx
    .select({
      resultType: sql<EServiceQueryResult["resultType"]>`'template'`.as(
        "resultType"
      ),
      id: eserviceTemplateInReadmodelEserviceTemplate.id,
      name: eserviceTemplateInReadmodelEserviceTemplate.name,
      createdAt: eserviceTemplateInReadmodelEserviceTemplate.createdAt,
      relevance: sql<number>`${
        keyword === undefined
          ? sql`0`
          : eserviceTemplateKeywordRelevance(keyword)
      }`.as("relevance"),
      numInstances: templateInstanceCounts.numInstances,
    })
    .from(eserviceTemplateInReadmodelEserviceTemplate)
    .innerJoin(
      templateInstanceCounts,
      eq(
        templateInstanceCounts.templateId,
        eserviceTemplateInReadmodelEserviceTemplate.id
      )
    );

type GroupedCatalogPageRow = {
  resultType: EServiceQueryResult["resultType"];
  id: string;
  numInstances: number;
};

const getGroupedCatalogPage = async (
  tx: DrizzleTransactionType,
  singleEServices: ReturnType<
    ReturnType<typeof buildSingleEServicesQuery>["where"]
  >,
  templateGroups: ReturnType<
    ReturnType<typeof buildTemplateGroupsQuery>["where"]
  >,
  {
    keyword,
    sortBy,
    offset,
    limit,
  }: Pick<EServicesQueryFilters, "keyword" | "sortBy" | "offset" | "limit">
): Promise<{
  pageResults: GroupedCatalogPageRow[];
  groupedTotalCount: { count: number }[];
}> => {
  const queryResults = singleEServices
    .unionAll(templateGroups)
    .as("catalog_query_results");

  const sortOrder = getEServicesOrderBy(
    sortBy,
    keyword === undefined ? undefined : queryResults.relevance,
    queryResults
  );

  const [pageResults, groupedTotalCount] = await Promise.all([
    tx
      .select({
        resultType: queryResults.resultType,
        id: queryResults.id,
        numInstances: sql<number>`${queryResults.numInstances}`.mapWith(Number),
      })
      .from(queryResults)
      .orderBy(...sortOrder)
      .limit(limit)
      .offset(offset),
    tx.select({ count: count() }).from(queryResults),
  ]);

  return { pageResults, groupedTotalCount };
};

const loadAndOrderGroupedDetails = async (
  pageResults: GroupedCatalogPageRow[],
  catalogReadModelService: CatalogReadModelService,
  eserviceTemplateReadModelService: EServiceTemplateReadModelService
): Promise<EServiceQueryResult[]> => {
  const eserviceIds = pageResults
    .filter((r) => r.resultType === "eservice")
    .map((r) => r.id);

  const eserviceTemplateIds = pageResults
    .filter((r) => r.resultType === "template")
    .map((r) => r.id);

  const [eservices, eserviceTemplates] = await Promise.all([
    eserviceIds.length > 0
      ? catalogReadModelService.getEServicesByFilter(
          inArray(eserviceInReadmodelCatalog.id, eserviceIds)
        )
      : [],
    eserviceTemplateIds.length > 0
      ? eserviceTemplateReadModelService.getEServiceTemplatesByFilter(
          inArray(
            eserviceTemplateInReadmodelEserviceTemplate.id,
            eserviceTemplateIds
          )
        )
      : [],
  ]);

  return pageResults
    .map((r): EServiceQueryResult | undefined =>
      match(r.resultType)
        .with("eservice", () => {
          const eservice = eservices.find((e) => e.id === r.id);
          return eservice && { ...eservice, resultType: "eservice" as const };
        })
        .with("template", () => {
          const eserviceTemplate = eserviceTemplates.find((t) => t.id === r.id);
          return (
            eserviceTemplate && {
              ...eserviceTemplate,
              resultType: "template" as const,
              numInstances: r.numInstances,
            }
          );
        })
        .exhaustive()
    )
    .filter((r): r is EServiceQueryResult => r !== undefined);
};

const producersFilter = (producersIds: TenantId[]): SQL | undefined =>
  producersIds.length > 0
    ? inArray(eserviceInReadmodelCatalog.producerId, producersIds)
    : undefined;

const newerActiveDescriptor = alias(
  eserviceDescriptorInReadmodelCatalog,
  "newerActiveDescriptor"
);

const onlyActiveEservicesFilter = (
  tx: DrizzleTransactionType,
  onlyActiveEservices: boolean | undefined
): SQL | undefined =>
  onlyActiveEservices
    ? notExists(
        tx
          .select()
          .from(eserviceDescriptorInReadmodelCatalog)
          .where(
            and(
              eq(
                eserviceDescriptorInReadmodelCatalog.eserviceId,
                eserviceInReadmodelCatalog.id
              ),
              eq(
                eserviceDescriptorInReadmodelCatalog.state,
                descriptorState.suspended
              ),
              notExists(
                tx
                  .select()
                  .from(newerActiveDescriptor)
                  .where(
                    and(
                      eq(
                        newerActiveDescriptor.eserviceId,
                        eserviceInReadmodelCatalog.id
                      ),
                      inArray(
                        newerActiveDescriptor.state,
                        catalogRelevantDescriptorStates
                      ),
                      gt(
                        sql`CAST(${newerActiveDescriptor.version} AS INTEGER)`,
                        sql`CAST(${eserviceDescriptorInReadmodelCatalog.version} AS INTEGER)`
                      )
                    )
                  )
              )
            )
          )
      )
    : undefined;

const subscribedByRequesterFilter = (
  tx: DrizzleTransactionType,
  requesterId: TenantId,
  subscribedByRequester: boolean | undefined
): SQL | undefined => {
  if (subscribedByRequester === undefined) {
    return undefined;
  }
  const subscriptionQuery = tx
    .select()
    .from(agreementInReadmodelAgreement)
    .where(
      and(
        eq(
          agreementInReadmodelAgreement.eserviceId,
          eserviceInReadmodelCatalog.id
        ),
        eq(agreementInReadmodelAgreement.consumerId, requesterId),
        inArray(agreementInReadmodelAgreement.state, [
          agreementState.active,
          agreementState.suspended,
        ])
      )
    );
  return subscribedByRequester
    ? exists(subscriptionQuery)
    : notExists(subscriptionQuery);
};

// Active producer delegation of the e-service, optionally restricted to the
// given delegate.
const activeProducerDelegationSubquery = (
  tx: DrizzleReturnType | DrizzleTransactionType,
  delegateId?: TenantId
) =>
  tx
    .select({ one: sql`1` })
    .from(delegationInReadmodelDelegation)
    .where(
      and(
        eq(
          delegationInReadmodelDelegation.eserviceId,
          eserviceInReadmodelCatalog.id
        ),
        eq(
          delegationInReadmodelDelegation.kind,
          delegationKind.delegatedProducer
        ),
        eq(delegationInReadmodelDelegation.state, delegationState.active),
        eq(
          delegationInReadmodelDelegation.delegatorId,
          eserviceInReadmodelCatalog.producerId
        ),
        delegateId
          ? eq(delegationInReadmodelDelegation.delegateId, delegateId)
          : undefined
      )
    );

// E-services the requester acts on as producer in the producer dashboard:
// own e-services without an active producer delegation, or e-services with an
// active producer delegation to the requester
const producerDashboardEServiceFilter = (
  tx: DrizzleReturnType | DrizzleTransactionType,
  requesterId: TenantId
): SQL | undefined =>
  or(
    and(
      eq(eserviceInReadmodelCatalog.producerId, requesterId),
      notExists(activeProducerDelegationSubquery(tx))
    ),
    exists(activeProducerDelegationSubquery(tx, requesterId))
  );

const onlyTemplateInstancesFilter = (
  onlyTemplateInstances: boolean | undefined
): SQL | undefined =>
  onlyTemplateInstances
    ? isNotNull(eserviceInReadmodelCatalog.templateId)
    : undefined;

// The link counts whatever descriptor the purpose template was linked to.
// Only published purpose templates count: the e-service page shows only those.
const hasLinkedPurposeTemplatesFilter = (
  tx: DrizzleTransactionType,
  hasLinkedPurposeTemplates: boolean | undefined
): SQL | undefined =>
  hasLinkedPurposeTemplates
    ? or(
        exists(
          tx
            .select()
            .from(purposeTemplateEserviceDescriptorInReadmodelPurposeTemplate)
            .innerJoin(
              purposeTemplateInReadmodelPurposeTemplate,
              eq(
                purposeTemplateInReadmodelPurposeTemplate.id,
                purposeTemplateEserviceDescriptorInReadmodelPurposeTemplate.purposeTemplateId
              )
            )
            .where(
              and(
                eq(
                  purposeTemplateEserviceDescriptorInReadmodelPurposeTemplate.eserviceId,
                  eserviceInReadmodelCatalog.id
                ),
                eq(
                  purposeTemplateInReadmodelPurposeTemplate.state,
                  purposeTemplateState.published
                )
              )
            )
        ),
        exists(
          tx
            .select()
            .from(
              eserviceTemplateVersionPurposeTemplateInReadmodelPurposeTemplate
            )
            .innerJoin(
              purposeTemplateInReadmodelPurposeTemplate,
              eq(
                purposeTemplateInReadmodelPurposeTemplate.id,
                eserviceTemplateVersionPurposeTemplateInReadmodelPurposeTemplate.purposeTemplateId
              )
            )
            .where(
              and(
                eq(
                  eserviceTemplateVersionPurposeTemplateInReadmodelPurposeTemplate.eserviceTemplateId,
                  eserviceInReadmodelCatalog.templateId
                ),
                eq(
                  purposeTemplateInReadmodelPurposeTemplate.state,
                  purposeTemplateState.published
                )
              )
            )
        )
      )
    : undefined;

// The IPA category codes are matched with their origin: a certifier can
// create a certified attribute with any code.
const producerCategoriesFilter = (
  tx: DrizzleTransactionType,
  producerCategories: EServiceProducerCategory[]
): SQL | undefined => {
  if (producerCategories.length === 0) {
    return undefined;
  }
  const attributeCodes = [
    ...new Set(
      producerCategories.flatMap(
        (category) => producerCategoryAttributeCodes[category]
      )
    ),
  ];
  return exists(
    tx
      .select()
      .from(tenantCertifiedAttributeInReadmodelTenant)
      .innerJoin(
        attributeInReadmodelAttribute,
        eq(
          attributeInReadmodelAttribute.id,
          tenantCertifiedAttributeInReadmodelTenant.attributeId
        )
      )
      .where(
        and(
          eq(
            tenantCertifiedAttributeInReadmodelTenant.tenantId,
            eserviceInReadmodelCatalog.producerId
          ),
          isNull(tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp),
          eq(
            attributeInReadmodelAttribute.origin,
            PUBLIC_ADMINISTRATIONS_IDENTIFIER
          ),
          inArray(attributeInReadmodelAttribute.code, attributeCodes)
        )
      )
  );
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function readModelServiceBuilderSQL(
  readmodelDB: DrizzleReturnType,
  catalogReadModelService: CatalogReadModelService,
  tenantReadModelService: TenantReadModelService,
  eserviceTemplateReadModelService: EServiceTemplateReadModelService,
  tenantKindHistoryDB: DrizzleReturnType
) {
  return {
    async getProducerDashboardEServices(
      requesterId: TenantId
    ): Promise<ProducerDashboardEServices> {
      const scope = readmodelDB
        .$with("dashboard_scope")
        .as(
          readmodelDB
            .select({ id: eserviceInReadmodelCatalog.id })
            .from(eserviceInReadmodelCatalog)
            .where(producerDashboardEServiceFilter(readmodelDB, requesterId))
        );
      const descriptor = eserviceDescriptorInReadmodelCatalog;
      const latestDescriptors = readmodelDB
        .$with("dashboard_latest_descriptors")
        .as(
          readmodelDB
            .selectDistinctOn([descriptor.eserviceId], {
              eserviceId: descriptor.eserviceId,
              state: descriptor.state,
            })
            .from(descriptor)
            .innerJoin(scope, eq(scope.id, descriptor.eserviceId))
            .where(
              and(
                ne(descriptor.state, descriptorState.draft),
                ne(descriptor.state, descriptorState.waitingForApproval)
              )
            )
            .orderBy(
              descriptor.eserviceId,
              desc(sql`${descriptor.version}::integer`)
            )
        );
      const countedEServiceStates = [
        descriptorState.published,
        descriptorState.suspended,
        descriptorState.archiving,
        descriptorState.archivingSuspended,
      ];
      const eservices = readmodelDB.$with("dashboard_eservice_counts").as(
        readmodelDB
          .select({
            total: count().as("total"),
            published:
              sql`count(*) filter (where ${latestDescriptors.state} = ${descriptorState.published})`
                .mapWith(Number)
                .as("published"),
            suspended:
              sql`count(*) filter (where ${latestDescriptors.state} = ${descriptorState.suspended})`
                .mapWith(Number)
                .as("suspended"),
            archiving:
              sql`count(*) filter (where ${latestDescriptors.state} = ${descriptorState.archiving})`
                .mapWith(Number)
                .as("archiving"),
            archivingSuspended:
              sql`count(*) filter (where ${latestDescriptors.state} = ${descriptorState.archivingSuspended})`
                .mapWith(Number)
                .as("archiving_suspended"),
          })
          .from(latestDescriptors)
          .where(inArray(latestDescriptors.state, countedEServiceStates))
      );
      const purpose = purposeInReadmodelPurpose;
      const version = purposeVersionInReadmodelPurpose;
      const purposesByFruition = readmodelDB
        .$with("dashboard_purposes_by_fruition")
        .as(
          readmodelDB
            .select({
              eserviceId: purpose.eserviceId,
              consumerId: purpose.consumerId,
              active:
                sql`count(distinct ${purpose.id}) filter (where ${version.state} = ${purposeVersionState.active})`
                  .mapWith(Number)
                  .as("active"),
              waiting:
                sql`count(distinct ${purpose.id}) filter (where ${version.state} = ${purposeVersionState.waitingForApproval})`
                  .mapWith(Number)
                  .as("waiting"),
            })
            .from(purpose)
            .innerJoin(scope, eq(scope.id, purpose.eserviceId))
            .innerJoin(version, eq(version.purposeId, purpose.id))
            .where(
              inArray(version.state, [
                purposeVersionState.active,
                purposeVersionState.waitingForApproval,
              ])
            )
            .groupBy(purpose.eserviceId, purpose.consumerId)
        );
      const purposes = readmodelDB.$with("dashboard_purpose_counts").as(
        readmodelDB
          .select({
            // Only purposes of counted e-services, so that the average has
            // the same e-service set in numerator and denominator
            activeOnCountedEServices:
              sql`coalesce(sum(${purposesByFruition.active}) filter (where ${inArray(latestDescriptors.state, countedEServiceStates)}), 0)`
                .mapWith(Number)
                .as("active_purposes_on_counted_eservices"),
            waiting: sql`coalesce(sum(${purposesByFruition.waiting}), 0)`
              .mapWith(Number)
              .as("waiting_purposes"),
          })
          .from(purposesByFruition)
          .leftJoin(
            latestDescriptors,
            eq(latestDescriptors.eserviceId, purposesByFruition.eserviceId)
          )
      );
      const agreement = agreementInReadmodelAgreement;
      const agreements = readmodelDB.$with("dashboard_agreement_counts").as(
        readmodelDB
          .select({
            pending:
              sql`count(*) filter (where ${agreement.state} = ${agreementState.pending})`
                .mapWith(Number)
                .as("pending"),
            // P4 counts distinct consumers with an Active or Suspended
            // agreement, like the totalConsumers summary of P11
            consumersWithActiveOrSuspendedAgreements:
              sql`count(distinct ${agreement.consumerId}) filter (where ${agreement.state} in (${agreementState.active}, ${agreementState.suspended}))`
                .mapWith(Number)
                .as("consumers_with_active_or_suspended_agreements"),
            aligned:
              sql`count(*) filter (where ${agreement.state} = ${agreementState.active} and ${purposesByFruition.active} > 0)`
                .mapWith(Number)
                .as("aligned"),
            agreementWithoutPurposes:
              sql`count(*) filter (where ${agreement.state} = ${agreementState.active} and coalesce(${purposesByFruition.active}, 0) = 0)`
                .mapWith(Number)
                .as("agreement_without_purposes"),
            purposesWithoutAgreement:
              sql`count(*) filter (where ${agreement.state} = ${agreementState.suspended} and ${purposesByFruition.active} > 0)`
                .mapWith(Number)
                .as("purposes_without_agreement"),
          })
          .from(agreement)
          .innerJoin(scope, eq(scope.id, agreement.eserviceId))
          .leftJoin(
            purposesByFruition,
            and(
              eq(purposesByFruition.eserviceId, agreement.eserviceId),
              eq(purposesByFruition.consumerId, agreement.consumerId)
            )
          )
          .where(
            inArray(agreement.state, [
              agreementState.active,
              agreementState.suspended,
              agreementState.pending,
            ])
          )
      );
      // A single SQL statement provides a consistent snapshot for all cards.
      // Each aggregate CTE returns one row, even for an empty producer scope.
      const [dashboard] = await readmodelDB
        .with(
          scope,
          latestDescriptors,
          eservices,
          purposesByFruition,
          purposes,
          agreements
        )
        .select({
          eservices: {
            total: eservices.total,
            published: eservices.published,
            suspended: eservices.suspended,
            archiving: eservices.archiving,
            archivingSuspended: eservices.archivingSuspended,
          },
          pendingAgreements: agreements.pending,
          waitingForApprovalPurposes: purposes.waiting,
          consumersWithActiveOrSuspendedAgreements:
            agreements.consumersWithActiveOrSuspendedAgreements,
          alignment: {
            aligned: agreements.aligned,
            agreementWithoutPurposes: agreements.agreementWithoutPurposes,
            purposesWithoutAgreement: agreements.purposesWithoutAgreement,
          },
          averageActivePurposesPerEService:
            sql`case when ${eservices.total} = 0 then 0 else round(${purposes.activeOnCountedEServices}::numeric / ${eservices.total}, 1) end`.mapWith(
              Number
            ),
        })
        .from(eservices)
        .innerJoin(purposes, sql`true`)
        .innerJoin(agreements, sql`true`);

      // Aggregate queries without GROUP BY always return a row.
      return dashboard;
    },

    // eslint-disable-next-line sonarjs/cognitive-complexity
    async getEServices(
      authData: UIAuthData | M2MAuthData | M2MAdminAuthData,
      filters: ApiGetEServicesFilters,
      offset: number,
      limit: number
    ): Promise<ListResult<EService>> {
      const {
        eservicesIds,
        producersIds,
        consumersIds,
        states,
        agreementStates,
        name,
        attributesIds,
        technology,
        mode,
        isSignalHubEnabled,
        isConsumerDelegable,
        isClientAccessDelegable,
        delegated,
        templatesIds,
        personalData,
      } = filters;

      const requiresAgreementJoin =
        agreementStates.length > 0 || consumersIds.length > 0;

      return await readmodelDB.transaction(async (tx) => {
        const totalCountQuery = tx
          .select({
            count: countDistinct(eserviceInReadmodelCatalog.id),
          })
          .from(eserviceInReadmodelCatalog)
          .$dynamic();

        const idsQuery = tx
          .select({
            id: eserviceInReadmodelCatalog.id,
          })
          .from(eserviceInReadmodelCatalog)
          .$dynamic();

        // eslint-disable-next-line @typescript-eslint/explicit-function-return-type
        const buildQuery = <T extends PgSelect>(query: T) => {
          const subqueryWithEserviceFilters = tx
            .selectDistinctOn([eserviceInReadmodelCatalog.id], {
              id: eserviceInReadmodelCatalog.id,
            })
            .from(eserviceInReadmodelCatalog)
            .where(
              and(
                // name filter
                name
                  ? ilikeEscaped(
                      eserviceInReadmodelCatalog.name,
                      `%${escapeSqlLike(name)}%`
                    )
                  : undefined,
                // ids filter
                eservicesIds.length > 0
                  ? inArray(eserviceInReadmodelCatalog.id, eservicesIds)
                  : undefined,
                // mode filter
                eserviceModeFilter(mode),
                // technology filter
                technology
                  ? eq(eserviceInReadmodelCatalog.technology, technology)
                  : undefined,
                // isSignalHubEnabled filter
                eserviceSignalHubEnabledFilter(isSignalHubEnabled),
                // isClientAccessDelegable filter
                match(isClientAccessDelegable)
                  .with(true, () =>
                    eq(eserviceInReadmodelCatalog.isClientAccessDelegable, true)
                  )
                  .with(false, () =>
                    or(
                      isNull(
                        eserviceInReadmodelCatalog.isClientAccessDelegable
                      ),
                      eq(
                        eserviceInReadmodelCatalog.isClientAccessDelegable,
                        false
                      )
                    )
                  )
                  .with(undefined, () => undefined)
                  .exhaustive(),
                // isConsumerDelegable filter
                eserviceConsumerDelegableFilter(isConsumerDelegable),
                // templateIds filter
                templatesIds.length > 0
                  ? inArray(eserviceInReadmodelCatalog.templateId, templatesIds)
                  : undefined,
                match(personalData)
                  .with("TRUE", () =>
                    eq(eserviceInReadmodelCatalog.personalData, true)
                  )
                  .with("FALSE", () =>
                    eq(eserviceInReadmodelCatalog.personalData, false)
                  )
                  .with("DEFINED", () =>
                    isNotNull(eserviceInReadmodelCatalog.personalData)
                  )
                  .with(undefined, () => undefined)
                  .exhaustive()
              )
            )
            .as("subqueryWithEserviceFilters");

          const queryAfterEserviceFilters = query.innerJoin(
            subqueryWithEserviceFilters,
            eq(eserviceInReadmodelCatalog.id, subqueryWithEserviceFilters.id)
          );

          const agreementStateClause =
            agreementStates.length > 0
              ? inArray(agreementInReadmodelAgreement.state, agreementStates)
              : undefined;

          const agreementConsumerClause =
            consumersIds.length > 0
              ? inArray(agreementInReadmodelAgreement.consumerId, consumersIds)
              : eq(
                  agreementInReadmodelAgreement.consumerId,
                  authData.organizationId
                );

          const agreementSubquery = tx
            .selectDistinctOn([agreementInReadmodelAgreement.eserviceId], {
              eserviceId: agreementInReadmodelAgreement.eserviceId,
            })
            .from(agreementInReadmodelAgreement)
            .where(
              requiresAgreementJoin
                ? and(agreementStateClause, agreementConsumerClause)
                : undefined
            )
            .as("agreementSubquery");

          const queryAfterAgreementFilter = requiresAgreementJoin
            ? queryAfterEserviceFilters.innerJoin(
                agreementSubquery,
                eq(eserviceInReadmodelCatalog.id, agreementSubquery.eserviceId)
              )
            : queryAfterEserviceFilters;

          return queryAfterAgreementFilter
            .leftJoin(
              eserviceDescriptorInReadmodelCatalog,
              eq(
                eserviceInReadmodelCatalog.id,
                eserviceDescriptorInReadmodelCatalog.eserviceId
              )
            )
            .leftJoin(
              eserviceDescriptorAttributeInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorAttributeInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              delegationInReadmodelDelegation,
              eq(
                eserviceInReadmodelCatalog.id,
                delegationInReadmodelDelegation.eserviceId
              )
            )
            .where(
              and(
                // producerIds filter
                producersIds.length > 0
                  ? or(
                      inArray(
                        eserviceInReadmodelCatalog.producerId,
                        producersIds
                      ),
                      and(
                        inArray(
                          delegationInReadmodelDelegation.delegateId,
                          producersIds
                        ),
                        eq(
                          delegationInReadmodelDelegation.state,
                          delegationState.active
                        ),
                        eq(
                          delegationInReadmodelDelegation.kind,
                          delegationKind.delegatedProducer
                        )
                      )
                    )
                  : undefined,
                // descriptorState filter
                states.length > 0
                  ? inArray(eserviceDescriptorInReadmodelCatalog.state, states)
                  : undefined,
                // attributes filter
                attributesIds.length > 0
                  ? inArray(
                      eserviceDescriptorAttributeInReadmodelCatalog.attributeId,
                      attributesIds
                    )
                  : undefined,
                // visibility filter
                hasRoleToAccessInactiveDescriptors(authData)
                  ? or(
                      existsValidDescriptor(tx),
                      // the requester is the producer
                      eq(
                        eserviceInReadmodelCatalog.producerId,
                        authData.organizationId
                      ),
                      // the requester has producer delegation
                      exists(
                        tx
                          .select()
                          .from(delegationInReadmodelDelegation)
                          .where(
                            and(
                              eq(
                                delegationInReadmodelDelegation.eserviceId,
                                eserviceInReadmodelCatalog.id
                              ),
                              eq(
                                delegationInReadmodelDelegation.delegateId,
                                authData.organizationId
                              ),
                              inArray(delegationInReadmodelDelegation.state, [
                                delegationState.active,
                                delegationState.waitingForApproval,
                              ]),
                              eq(
                                delegationInReadmodelDelegation.kind,
                                delegationKind.delegatedProducer
                              )
                            )
                          )
                      )
                    )
                  : existsValidDescriptor(tx),
                // delegated filter
                match(delegated)
                  .with(true, () =>
                    and(
                      eq(
                        delegationInReadmodelDelegation.kind,
                        delegationKind.delegatedProducer
                      ),
                      inArray(delegationInReadmodelDelegation.state, [
                        delegationState.active,
                        delegationState.waitingForApproval,
                      ])
                    )
                  )
                  .with(false, () =>
                    notExists(
                      tx
                        .select()
                        .from(delegationInReadmodelDelegation)
                        .where(
                          and(
                            eq(
                              delegationInReadmodelDelegation.eserviceId,
                              eserviceInReadmodelCatalog.id
                            ),
                            eq(
                              delegationInReadmodelDelegation.kind,
                              delegationKind.delegatedProducer
                            ),
                            inArray(delegationInReadmodelDelegation.state, [
                              delegationState.active,
                              delegationState.waitingForApproval,
                            ])
                          )
                        )
                    )
                  )
                  .with(undefined, () => undefined)
                  .exhaustive()
              )
            )
            .$dynamic();
        };

        const idsSQLquery = buildQuery(idsQuery)
          .groupBy(eserviceInReadmodelCatalog.id)
          .orderBy(ascLower(eserviceInReadmodelCatalog.name))
          .limit(limit)
          .offset(offset);

        const ids = (await idsSQLquery).map((result) => result.id);

        const [queryResult, totalCount] = await Promise.all([
          tx
            .select({
              eservice: eserviceInReadmodelCatalog,
              descriptor: eserviceDescriptorInReadmodelCatalog,
              interface: eserviceDescriptorInterfaceInReadmodelCatalog,
              document: eserviceDescriptorDocumentInReadmodelCatalog,
              attribute: eserviceDescriptorAttributeInReadmodelCatalog,
              rejection: eserviceDescriptorRejectionReasonInReadmodelCatalog,
              riskAnalysis: eserviceRiskAnalysisInReadmodelCatalog,
              riskAnalysisAnswer: eserviceRiskAnalysisAnswerInReadmodelCatalog,
              templateVersionRef:
                eserviceDescriptorTemplateVersionRefInReadmodelCatalog,
              archivingSchedule:
                eserviceDescriptorArchivingScheduleInReadmodelCatalog,
              archivingRequests:
                eserviceDescriptorArchivingRequestInReadmodelCatalog,
              asyncExchangeProperties:
                eserviceDescriptorAsyncExchangePropertiesInReadmodelCatalog,
            })
            .from(eserviceInReadmodelCatalog)
            .where(inArray(eserviceInReadmodelCatalog.id, ids))
            .leftJoin(
              eserviceDescriptorInReadmodelCatalog,
              eq(
                eserviceInReadmodelCatalog.id,
                eserviceDescriptorInReadmodelCatalog.eserviceId
              )
            )
            .leftJoin(
              eserviceDescriptorInterfaceInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorInterfaceInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorDocumentInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorDocumentInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorAttributeInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorAttributeInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorRejectionReasonInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorRejectionReasonInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorTemplateVersionRefInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorTemplateVersionRefInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorAsyncExchangePropertiesInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorAsyncExchangePropertiesInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceRiskAnalysisInReadmodelCatalog,
              eq(
                eserviceInReadmodelCatalog.id,
                eserviceRiskAnalysisInReadmodelCatalog.eserviceId
              )
            )
            .leftJoin(
              eserviceRiskAnalysisAnswerInReadmodelCatalog,
              and(
                eq(
                  eserviceRiskAnalysisInReadmodelCatalog.riskAnalysisFormId,
                  eserviceRiskAnalysisAnswerInReadmodelCatalog.riskAnalysisFormId
                ),
                eq(
                  eserviceRiskAnalysisInReadmodelCatalog.eserviceId,
                  eserviceRiskAnalysisAnswerInReadmodelCatalog.eserviceId
                )
              )
            )
            .leftJoin(
              eserviceDescriptorArchivingScheduleInReadmodelCatalog,
              eq(
                eserviceDescriptorInReadmodelCatalog.id,
                eserviceDescriptorArchivingScheduleInReadmodelCatalog.descriptorId
              )
            )
            .leftJoin(
              eserviceDescriptorArchivingRequestInReadmodelCatalog,
              or(
                eq(
                  eserviceDescriptorInReadmodelCatalog.id,
                  eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId
                ),
                and(
                  eq(
                    eserviceInReadmodelCatalog.id,
                    eserviceDescriptorArchivingRequestInReadmodelCatalog.eserviceId
                  ),
                  isNull(
                    eserviceDescriptorArchivingRequestInReadmodelCatalog.descriptorId
                  )
                )
              )
            )
            .orderBy(ascLower(eserviceInReadmodelCatalog.name)),
          buildQuery(totalCountQuery),
        ]);

        const eservices = aggregateEserviceArray(
          toEServiceAggregatorArray(queryResult)
        );

        return createListResult(
          eservices.map((e) => e.data),
          totalCount[0]?.count
        );
      });
    },
    async queryEServices(
      authData: UIAuthData | M2MAuthData | M2MAdminAuthData,
      {
        offset,
        limit,
        sortBy,
        keyword,
        producersIds,
        onlyActiveEservices,
        subscribedByRequester,
        onlyTemplateInstances,
        templateId,
        hasLinkedPurposeTemplates,
        producerCategories,
        availableForRequester,
        mode,
        onlySignalHubEnabled,
        asyncExchange,
        isConsumerDelegable,
        groupByTemplate,
      }: EServicesQueryFilters,
      certifiedDiscreteEnabled: boolean
    ): Promise<ListResult<EServiceQueryResult>> {
      return await readmodelDB.transaction(async (tx) => {
        const visibleEservicesFilter = existsCatalogVisibleDescriptor(tx);

        const filtersCondition = and(
          producersFilter(producersIds),
          onlyActiveEservicesFilter(tx, onlyActiveEservices),
          subscribedByRequesterFilter(
            tx,
            authData.organizationId,
            subscribedByRequester
          ),
          onlyTemplateInstancesFilter(onlyTemplateInstances),
          templateId
            ? eq(eserviceInReadmodelCatalog.templateId, templateId)
            : undefined,
          hasLinkedPurposeTemplatesFilter(tx, hasLinkedPurposeTemplates),
          producerCategoriesFilter(tx, producerCategories),
          availableForRequesterFilter(
            tx,
            authData.organizationId,
            availableForRequester,
            certifiedDiscreteEnabled
          ),
          eserviceModeFilter(mode),
          eserviceSignalHubEnabledFilter(onlySignalHubEnabled),
          eserviceAsyncExchangeFilter(asyncExchange),
          eserviceConsumerDelegableFilter(isConsumerDelegable)
        );

        const baseCondition = and(visibleEservicesFilter, filtersCondition);

        if (
          groupByTemplate &&
          isTemplateGroupingCompatible({
            onlyActiveEservices,
            subscribedByRequester,
            hasLinkedPurposeTemplates,
            onlySignalHubEnabled,
            producersIds,
            producerCategories,
            templateId,
          })
        ) {
          /**
           * Both UNION ALL branches share sorting and pagination; each template
           * collection counts as one result.
           */
          const templateInstanceCounts = getTemplateInstanceCounts(
            tx,
            baseCondition
          );

          const meetsGroupSize = gte(
            templateInstanceCounts.numInstances,
            minTemplateInstancesGroupSize
          );

          const singleEServicesCondition = and(
            baseCondition,
            notExists(
              tx
                .select()
                .from(templateInstanceCounts)
                .where(
                  and(
                    eq(
                      templateInstanceCounts.templateId,
                      eserviceInReadmodelCatalog.templateId
                    ),
                    meetsGroupSize
                  )
                )
            )
          );

          const templateGroupsCondition = exists(
            tx
              .select()
              .from(templateInstanceCounts)
              .where(
                and(
                  eq(
                    templateInstanceCounts.templateId,
                    eserviceTemplateInReadmodelEserviceTemplate.id
                  ),
                  meetsGroupSize
                )
              )
          );

          /**
           * Keyword matching uses e-service data for singles and template data for groups.
           */
          const singleEServices = buildSingleEServicesQuery(tx, keyword).where(
            and(
              singleEServicesCondition,
              await eserviceKeywordFilter(tx, keyword, singleEServicesCondition)
            )
          );

          const templateGroups = buildTemplateGroupsQuery(
            tx,
            keyword,
            templateInstanceCounts
          ).where(
            and(
              meetsGroupSize,
              await eserviceTemplateKeywordFilter(
                tx,
                keyword,
                templateGroupsCondition
              )
            )
          );

          const { pageResults, groupedTotalCount } =
            await getGroupedCatalogPage(tx, singleEServices, templateGroups, {
              keyword,
              sortBy,
              offset,
              limit,
            });

          const orderedResults = await loadAndOrderGroupedDetails(
            pageResults,
            catalogReadModelService,
            eserviceTemplateReadModelService
          );

          return createListResult(orderedResults, groupedTotalCount[0]?.count);
        }

        const condition = and(
          baseCondition,
          await eserviceKeywordFilter(tx, keyword, baseCondition)
        );

        const orderBy = getEServicesOrderBy(
          sortBy,
          keyword === undefined ? undefined : eserviceKeywordRelevance(keyword)
        );

        const [pageIds, totalCount] = await Promise.all([
          tx
            .select({ id: eserviceInReadmodelCatalog.id })
            .from(eserviceInReadmodelCatalog)
            .leftJoin(tenantInReadmodelTenant, eserviceProducerJoin)
            .where(condition)
            .orderBy(...orderBy)
            .limit(limit)
            .offset(offset),
          tx
            .select({ count: countDistinct(eserviceInReadmodelCatalog.id) })
            .from(eserviceInReadmodelCatalog)
            .where(condition),
        ]);

        const ids = pageIds.map((e) => e.id);
        if (ids.length === 0) {
          return createListResult([], totalCount[0]?.count);
        }

        const eservices = await catalogReadModelService.getEServicesByFilter(
          inArray(eserviceInReadmodelCatalog.id, ids)
        );

        const orderedEservices = ids
          .map((id) => eservices.find((e) => e.id === id))
          .filter((e): e is EService => e !== undefined)
          .map(
            (eservice): EServiceQueryResult => ({
              ...eservice,
              resultType: "eservice",
            })
          );

        return createListResult(orderedEservices, totalCount[0]?.count);
      });
    },
    async isEServiceNameAvailableForProducer({
      name,
      producerId,
    }: {
      name: string;
      producerId: TenantId;
    }): Promise<boolean> {
      const result = await readmodelDB
        .select({ count: count() })
        .from(eserviceInReadmodelCatalog)
        .where(
          and(
            ilikeEscaped(eserviceInReadmodelCatalog.name, escapeSqlLike(name)),
            eq(eserviceInReadmodelCatalog.producerId, producerId)
          )
        )
        .limit(1);

      return (result[0]?.count ?? 0) === 0;
    },
    async isEServiceNameConflictingWithTemplate({
      name,
    }: {
      name: string;
    }): Promise<boolean> {
      const result = await readmodelDB
        .select({ count: count() })
        .from(eserviceTemplateInReadmodelEserviceTemplate)
        .where(
          ilikeEscaped(
            eserviceTemplateInReadmodelEserviceTemplate.name,
            escapeSqlLike(name)
          )
        )
        .limit(1);

      return (result[0]?.count ?? 0) > 0;
    },
    async getEServiceById(
      id: EServiceId
    ): Promise<WithMetadata<EService> | undefined> {
      return await catalogReadModelService.getEServiceById(id);
    },
    async getTenantKindAt(
      tenantId: TenantId,
      date: Date
    ): Promise<TenantKind | undefined> {
      const [result] = await tenantKindHistoryDB
        .select()
        .from(tenantKindHistory)
        .where(
          and(
            eq(tenantKindHistory.tenantId, tenantId),
            lte(tenantKindHistory.modifiedAt, date.toISOString())
          )
        )
        .orderBy(desc(tenantKindHistory.modifiedAt))
        .limit(1);
      return result?.kind ? TenantKind.parse(result.kind) : undefined;
    },
    async getProducerEServiceMonitoringAgreements(
      eserviceId: EServiceId
    ): Promise<EServiceMonitoringAgreementsCounters> {
      const descriptor = eserviceDescriptorInReadmodelCatalog;
      const agreement = agreementInReadmodelAgreement;
      const stamp = agreementStampInReadmodelAgreement;
      const tenant = tenantInReadmodelTenant;

      const versions = readmodelDB.$with("monitoring_versions").as(
        readmodelDB
          .select({
            id: descriptor.id,
            version: descriptor.version,
            publishedAt: descriptor.publishedAt,
            position:
              sql<number>`row_number() over (order by ${descriptor.version}::integer desc)`
                .mapWith(Number)
                .as("position"),
          })
          .from(descriptor)
          .where(
            and(
              eq(descriptor.eserviceId, eserviceId),
              inArray(descriptor.state, monitoredDescriptorStates)
            )
          )
      );
      const activeAgreements = readmodelDB
        .$with("monitoring_active_agreements")
        .as(
          readmodelDB
            .select({
              id: agreement.id,
              descriptorId: agreement.descriptorId,
              consumerId: agreement.consumerId,
            })
            .from(agreement)
            .where(
              and(
                eq(agreement.eserviceId, eserviceId),
                eq(agreement.state, agreementState.active)
              )
            )
        );
      const versionCounts = readmodelDB.$with("monitoring_version_counts").as(
        readmodelDB
          .select({
            descriptorId: sql<string>`${versions.id}`.as("descriptor_id"),
            version: sql<string>`${versions.version}`.as("descriptor_version"),
            position: sql<number>`${versions.position}`
              .mapWith(Number)
              .as("descriptor_position"),
            consumersCount:
              sql<number>`count(distinct ${activeAgreements.consumerId})`
                .mapWith(Number)
                .as("consumers_count"),
          })
          .from(versions)
          .leftJoin(
            activeAgreements,
            eq(activeAgreements.descriptorId, versions.id)
          )
          .groupBy(versions.id, versions.version, versions.position)
      );
      const kinds = readmodelDB.$with("monitoring_consumer_kinds").as(
        readmodelDB
          .select({
            total: sql<number>`count(distinct ${activeAgreements.consumerId})`
              .mapWith(Number)
              .as("consumers_total"),
            pa: sql<number>`count(distinct ${activeAgreements.consumerId}) filter (where ${tenant.kind} = ${tenantKind.PA})`
              .mapWith(Number)
              .as("consumers_pa"),
            gspScp:
              sql<number>`count(distinct ${activeAgreements.consumerId}) filter (where ${tenant.kind} in (${tenantKind.GSP}, ${tenantKind.SCP}))`
                .mapWith(Number)
                .as("consumers_gsp_scp"),
            private:
              sql<number>`count(distinct ${activeAgreements.consumerId}) filter (where ${tenant.kind} = ${tenantKind.PRIVATE})`
                .mapWith(Number)
                .as("consumers_private"),
          })
          .from(activeAgreements)
          .leftJoin(tenant, eq(tenant.id, activeAgreements.consumerId))
      );
      const median = readmodelDB.$with("monitoring_median_upgrade").as(
        readmodelDB
          .select({
            medianUpgradeDays: sql<
              number | null
            >`round((percentile_cont(0.5) within group (order by extract(epoch from (${stamp.when} - ${versions.publishedAt})) / 86400))::numeric)`
              .mapWith(Number)
              .as("median_upgrade_days"),
          })
          .from(activeAgreements)
          .innerJoin(
            versions,
            and(
              eq(versions.id, activeAgreements.descriptorId),
              eq(versions.position, 1)
            )
          )
          .innerJoin(
            stamp,
            and(
              eq(stamp.agreementId, activeAgreements.id),
              eq(stamp.kind, AgreementStampKind.enum.upgrade)
            )
          )
      );
      const pending = readmodelDB.$with("monitoring_pending_agreements").as(
        readmodelDB
          .select({ count: count().as("pending_agreements") })
          .from(agreement)
          .where(
            and(
              eq(agreement.eserviceId, eserviceId),
              eq(agreement.state, agreementState.pending)
            )
          )
      );

      const rows = await readmodelDB
        .with(versions, activeAgreements, versionCounts, kinds, median, pending)
        .select({
          consumersTotal: kinds.total,
          pa: kinds.pa,
          gspScp: kinds.gspScp,
          private: kinds.private,
          medianUpgradeDays: median.medianUpgradeDays,
          pendingAgreements: pending.count,
          descriptorId: versionCounts.descriptorId,
          version: versionCounts.version,
          consumersCount: versionCounts.consumersCount,
        })
        .from(kinds)
        .innerJoin(median, sql`true`)
        .innerJoin(pending, sql`true`)
        .leftJoin(versionCounts, sql`true`)
        .orderBy(asc(versionCounts.position));

      const [first] = rows;
      return {
        versions: rows.flatMap((r) =>
          r.descriptorId !== null && r.version !== null
            ? [
                {
                  descriptorId: unsafeBrandId<DescriptorId>(r.descriptorId),
                  version: r.version,
                  consumersCount: r.consumersCount ?? 0,
                },
              ]
            : []
        ),
        consumersByKind: {
          total: first.consumersTotal,
          pa: first.pa,
          gspScp: first.gspScp,
          private: first.private,
        },
        medianUpgradeDays: first.medianUpgradeDays ?? undefined,
        pendingAgreements: first.pendingAgreements,
      };
    },

    async getArchivingRows(
      requesterId: TenantId,
      filters: { eserviceId?: EServiceId; collapseEServiceScope: boolean },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ListResult<ArchivingRow>> {
      const eservice = eserviceInReadmodelCatalog;
      const descriptor = eserviceDescriptorInReadmodelCatalog;
      const schedule = eserviceDescriptorArchivingScheduleInReadmodelCatalog;
      const agreement = agreementInReadmodelAgreement;

      const isEServiceScope = sql`${schedule.scope} = ${archivingScope.eservice}`;

      // With collapseEServiceScope, every descriptor of an e-service archived
      // as a whole shares a null row key, so the e-service becomes one row.
      // This includes descriptors that kept an earlier descriptor scoped
      // schedule: the dashboard shows one row per e-service, dated with the
      // e-service archiving date.
      const rowKey = (value: Column): SQL =>
        filters.collapseEServiceScope
          ? sql`case when bool_or(${isEServiceScope}) over (partition by ${eservice.id}) then null else ${value} end`
          : sql`${value}`;

      const scheduled = readmodelDB.$with("archiving_scheduled_descriptors").as(
        readmodelDB
          .select({
            eserviceId: sql<string>`${eservice.id}`.as("scheduled_eservice_id"),
            eserviceName: sql<string>`${eservice.name}`.as(
              "scheduled_eservice_name"
            ),
            descriptorId: sql<string>`${descriptor.id}`.as(
              "scheduled_descriptor_id"
            ),
            rowDescriptorId: sql<string | null>`${rowKey(descriptor.id)}`.as(
              "scheduled_row_descriptor_id"
            ),
            rowVersion: sql<string | null>`${rowKey(descriptor.version)}`.as(
              "scheduled_row_version"
            ),
            archivableOn: sql<string>`${schedule.archivableOn}`.as(
              "scheduled_archivable_on"
            ),
            isEServiceScope: sql<boolean>`${isEServiceScope}`.as(
              "scheduled_is_eservice_scope"
            ),
          })
          .from(descriptor)
          .innerJoin(eservice, eq(eservice.id, descriptor.eserviceId))
          .innerJoin(schedule, eq(schedule.descriptorId, descriptor.id))
          .where(
            and(
              inArray(descriptor.state, [
                descriptorState.archiving,
                descriptorState.archivingSuspended,
              ]),
              gt(schedule.archivableOn, sql`now()`),
              filters.eserviceId
                ? eq(eservice.id, filters.eserviceId)
                : producerDashboardEServiceFilter(readmodelDB, requesterId)
            )
          )
      );

      const archivableOn = sql<string>`coalesce(min(${scheduled.archivableOn}) filter (where ${scheduled.isEServiceScope}), min(${scheduled.archivableOn}))`;
      const grouped = readmodelDB.$with("archiving_rows").as(
        readmodelDB
          .select({
            eserviceId: sql<string>`${scheduled.eserviceId}`.as(
              "row_eservice_id"
            ),
            eserviceName: sql<string>`${scheduled.eserviceName}`.as(
              "row_eservice_name"
            ),
            descriptorId: sql<string | null>`${scheduled.rowDescriptorId}`.as(
              "row_descriptor_id"
            ),
            version: sql<string | null>`${scheduled.rowVersion}`.as(
              "row_version"
            ),
            archivableOn: archivableOn.as("row_archivable_on"),
            consumersCount: sql<number>`count(distinct ${agreement.consumerId})`
              .mapWith(Number)
              .as("consumers_count"),
          })
          .from(scheduled)
          .leftJoin(
            agreement,
            and(
              eq(agreement.descriptorId, scheduled.descriptorId),
              inArray(agreement.state, [
                agreementState.active,
                agreementState.suspended,
              ])
            )
          )
          .groupBy(
            scheduled.eserviceId,
            scheduled.eserviceName,
            scheduled.rowDescriptorId,
            scheduled.rowVersion
          )
      );

      const [rows, totalCount] = await readmodelDB.transaction(async (tx) =>
        Promise.all([
          tx
            .with(scheduled, grouped)
            .select()
            .from(grouped)
            .orderBy(
              asc(grouped.archivableOn),
              asc(grouped.eserviceName),
              asc(sql`${grouped.version}::integer`),
              asc(grouped.eserviceId)
            )
            .limit(limit)
            .offset(offset),
          tx.with(scheduled, grouped).select({ count: count() }).from(grouped),
        ])
      );

      return createListResult(
        rows.map((r) => ({
          eserviceId: unsafeBrandId<EServiceId>(r.eserviceId),
          eserviceName: r.eserviceName,
          descriptorId: r.descriptorId
            ? unsafeBrandId<DescriptorId>(r.descriptorId)
            : undefined,
          version: r.version ?? undefined,
          consumersCount: r.consumersCount,
          archivableOn: stringToDate(r.archivableOn),
        })),
        totalCount[0]?.count
      );
    },

    async getEServiceConsumers(
      eserviceId: EServiceId,
      offset: number,
      limit: number
    ): Promise<ListResult<Consumer>> {
      const res = await readmodelDB
        .selectDistinctOn(
          [tenantInReadmodelTenant.id],
          withTotalCount({
            tenant: tenantInReadmodelTenant,
            agreement: agreementInReadmodelAgreement,
            descriptor: eserviceDescriptorInReadmodelCatalog,
          })
        )
        .from(tenantInReadmodelTenant)
        .innerJoin(
          agreementInReadmodelAgreement,
          and(
            eq(
              tenantInReadmodelTenant.id,
              agreementInReadmodelAgreement.consumerId
            ),
            inArray(agreementInReadmodelAgreement.state, [
              agreementState.active,
              agreementState.suspended,
            ])
          )
        )
        .innerJoin(
          eserviceDescriptorInReadmodelCatalog,
          and(
            eq(
              agreementInReadmodelAgreement.descriptorId,
              eserviceDescriptorInReadmodelCatalog.id
            ),
            eq(eserviceDescriptorInReadmodelCatalog.eserviceId, eserviceId),
            inArray(eserviceDescriptorInReadmodelCatalog.state, [
              descriptorState.published,
              descriptorState.deprecated,
              descriptorState.suspended,
            ])
          )
        )
        .limit(limit)
        .offset(offset);

      const consumers: Consumer[] = res.map((row) => ({
        descriptorVersion: row.descriptor.version,
        descriptorState: DescriptorState.parse(row.descriptor.state),
        agreementState: AgreementState.parse(row.agreement.state),
        consumerName: row.tenant.name,
        consumerExternalId: row.tenant.externalIdValue,
      }));

      return createListResult(consumers, res[0]?.totalCount);
    },
    async getProducerDashboardConsumer(
      requesterId: TenantId,
      consumerId: TenantId,
      { q, sortBy }: { q: string | undefined; sortBy: ConsumerEServicesSortBy },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ProducerDashboardConsumerResult> {
      const agreement = agreementInReadmodelAgreement;
      const eservice = eserviceInReadmodelCatalog;
      const descriptor = eserviceDescriptorInReadmodelCatalog;
      const purpose = purposeInReadmodelPurpose;
      const version = purposeVersionInReadmodelPurpose;
      const tenant = tenantInReadmodelTenant;

      const relationship = readmodelDB.$with("pdc_relationship").as(
        readmodelDB
          .select({
            eserviceId: sql<string>`${eservice.id}`.as("pdc_eservice_id"),
            eserviceName: sql<string>`${eservice.name}`.as("pdc_eservice_name"),
            descriptorId: sql<string>`${descriptor.id}`.as("pdc_descriptor_id"),
            version: sql<string>`${descriptor.version}`.as("pdc_version"),
            agreementId: sql<string>`${agreement.id}`.as("pdc_agreement_id"),
            agreementState: sql<string>`${agreement.state}`.as(
              "pdc_agreement_state"
            ),
          })
          .from(agreement)
          .innerJoin(eservice, eq(eservice.id, agreement.eserviceId))
          .innerJoin(descriptor, eq(descriptor.id, agreement.descriptorId))
          .where(
            and(
              eq(agreement.consumerId, consumerId),
              inArray(agreement.state, [
                agreementState.active,
                agreementState.suspended,
              ]),
              producerDashboardEServiceFilter(readmodelDB, requesterId)
            )
          )
      );
      // Per the SRS the purposes count (exposed as activePurposesCount)
      // includes the purposes with an Active or a WaitingForApproval version,
      // each purpose counted once, not the Suspended ones. The estimated daily
      // calls are only those of the Active versions.
      const purposes = readmodelDB.$with("pdc_purposes").as(
        readmodelDB
          .select({
            eserviceId: sql<string>`${purpose.eserviceId}`.as(
              "pdc_purpose_eservice_id"
            ),
            activePurposesCount: sql<number>`COUNT(DISTINCT ${purpose.id})`
              .mapWith(Number)
              .as("pdc_active_purposes_count"),
            approvedDailyCalls:
              sql<number>`SUM(${version.dailyCalls}) FILTER (WHERE ${version.state} = ${purposeVersionState.active})`
                .mapWith(Number)
                .as("pdc_approved_daily_calls"),
          })
          .from(purpose)
          .innerJoin(version, eq(version.purposeId, purpose.id))
          .innerJoin(
            relationship,
            eq(relationship.eserviceId, purpose.eserviceId)
          )
          .where(
            and(
              eq(purpose.consumerId, consumerId),
              inArray(version.state, [
                purposeVersionState.active,
                purposeVersionState.waitingForApproval,
              ])
            )
          )
          .groupBy(purpose.eserviceId)
      );

      const nameFilter = q
        ? ilikeEscaped(relationship.eserviceName, `%${escapeSqlLike(q)}%`)
        : undefined;
      const counts = readmodelDB.$with("pdc_counts").as(
        readmodelDB
          .select({
            eservicesCount: sql<number>`COUNT(*)`
              .mapWith(Number)
              .as("pdc_eservices_count"),
            filteredCount: sql<number>`COUNT(*) FILTER (WHERE ${
              nameFilter ?? sql`true`
            })`
              .mapWith(Number)
              .as("pdc_filtered_count"),
          })
          .from(relationship)
      );

      const activePurposesCount = sql<number>`COALESCE(${purposes.activePurposesCount}, 0)`;
      const approvedDailyCalls = sql<number>`COALESCE(${purposes.approvedDailyCalls}, 0)`;
      const eserviceName = sql`lower(${relationship.eserviceName})`;
      const orderBy = match(sortBy)
        .with("NAME_ASC", () => [asc(eserviceName)])
        .with("NAME_DESC", () => [desc(eserviceName)])
        .with("DAILY_CALLS_DESC", () => [
          desc(approvedDailyCalls),
          asc(eserviceName),
        ])
        .with("DAILY_CALLS_ASC", () => [
          asc(approvedDailyCalls),
          asc(eserviceName),
        ])
        .exhaustive();

      const page = readmodelDB.$with("pdc_page").as(
        readmodelDB
          .select({
            eserviceId: sql<string>`${relationship.eserviceId}`.as(
              "pdc_page_eservice_id"
            ),
            eserviceName: sql<string>`${relationship.eserviceName}`.as(
              "pdc_page_eservice_name"
            ),
            descriptorId: sql<string>`${relationship.descriptorId}`.as(
              "pdc_page_descriptor_id"
            ),
            version: sql<string>`${relationship.version}`.as(
              "pdc_page_version"
            ),
            agreementId: sql<string>`${relationship.agreementId}`.as(
              "pdc_page_agreement_id"
            ),
            agreementState: sql<string>`${relationship.agreementState}`.as(
              "pdc_page_agreement_state"
            ),
            activePurposesCount: activePurposesCount
              .mapWith(Number)
              .as("pdc_page_active_purposes_count"),
            approvedDailyCalls: approvedDailyCalls
              .mapWith(Number)
              .as("pdc_page_approved_daily_calls"),
            position: sql<number>`ROW_NUMBER() OVER (ORDER BY ${sql.join(
              [...orderBy, asc(relationship.eserviceId)],
              sql`, `
            )})`
              .mapWith(Number)
              .as("pdc_page_position"),
          })
          .from(relationship)
          .leftJoin(purposes, eq(purposes.eserviceId, relationship.eserviceId))
          .where(nameFilter)
          .orderBy(...orderBy, asc(relationship.eserviceId))
          .limit(limit)
          .offset(offset)
      );

      const rows = await readmodelDB
        .with(relationship, purposes, counts, page)
        .select({
          eservicesCount: counts.eservicesCount,
          filteredCount: counts.filteredCount,
          tenantId: tenant.id,
          tenantName: tenant.name,
          tenantKind: tenant.kind,
          eserviceId: page.eserviceId,
          eserviceName: page.eserviceName,
          descriptorId: page.descriptorId,
          version: page.version,
          agreementId: page.agreementId,
          agreementState: page.agreementState,
          activePurposesCount: page.activePurposesCount,
          approvedDailyCalls: page.approvedDailyCalls,
        })
        .from(counts)
        .leftJoin(
          tenant,
          and(eq(tenant.id, consumerId), sql`${counts.eservicesCount} > 0`)
        )
        .leftJoin(page, sql`true`)
        .orderBy(asc(page.position));

      const [header] = rows;
      if (
        !header ||
        header.eservicesCount === 0 ||
        !header.tenantId ||
        header.tenantName === null
      ) {
        return {
          consumer: undefined,
          eservicesCount: 0,
          totalCount: 0,
          results: [],
        };
      }

      return {
        consumer: {
          id: unsafeBrandId<TenantId>(header.tenantId),
          name: header.tenantName,
          kind: header.tenantKind
            ? TenantKind.parse(header.tenantKind)
            : undefined,
        },
        eservicesCount: header.eservicesCount,
        totalCount: header.filteredCount,
        results: rows.flatMap((r) =>
          r.eserviceId &&
          r.eserviceName !== null &&
          r.descriptorId &&
          r.version !== null &&
          r.agreementId &&
          r.agreementState
            ? [
                {
                  eserviceId: unsafeBrandId<EServiceId>(r.eserviceId),
                  eserviceName: r.eserviceName,
                  descriptorId: unsafeBrandId<DescriptorId>(r.descriptorId),
                  version: r.version,
                  agreementId: unsafeBrandId<AgreementId>(r.agreementId),
                  agreementState: AgreementState.parse(r.agreementState),
                  activePurposesCount: r.activePurposesCount ?? 0,
                  approvedDailyCalls: r.approvedDailyCalls ?? 0,
                },
              ]
            : []
        ),
      };
    },

    async getDescriptorArchivingAgreements(
      descriptorId: DescriptorId,
      { q, sortBy }: { q: string | undefined; sortBy: DateNameSortBy },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ListResult<ArchivingAgreementRow>> {
      const agreement = agreementInReadmodelAgreement;
      const stamp = agreementStampInReadmodelAgreement;
      const tenant = tenantInReadmodelTenant;

      const submittedAt = sql<string>`coalesce(${stamp.when}, ${agreement.createdAt})`;
      const orderBy = match(sortBy)
        .with("DATE_DESC", () => desc(submittedAt))
        .with("DATE_ASC", () => asc(submittedAt))
        .with("NAME_ASC", () => ascLower(tenant.name))
        .with("NAME_DESC", () => descLower(tenant.name))
        .exhaustive();

      const rows = await readmodelDB
        .select(
          withTotalCount({
            agreementId: agreement.id,
            agreementState: agreement.state,
            consumerId: tenant.id,
            consumerName: tenant.name,
            consumerKind: tenant.kind,
            submittedAt: submittedAt.as("submitted_at"),
          })
        )
        .from(agreement)
        .innerJoin(tenant, eq(tenant.id, agreement.consumerId))
        .leftJoin(
          stamp,
          and(
            eq(stamp.agreementId, agreement.id),
            eq(stamp.kind, AgreementStampKind.enum.submission)
          )
        )
        .where(
          and(
            eq(agreement.descriptorId, descriptorId),
            inArray(agreement.state, [
              agreementState.active,
              agreementState.suspended,
            ]),
            q ? ilikeEscaped(tenant.name, `%${escapeSqlLike(q)}%`) : undefined
          )
        )
        .orderBy(orderBy, asc(agreement.id))
        .limit(limit)
        .offset(offset);

      return createListResult(
        rows.map((r) => ({
          agreementId: unsafeBrandId<AgreementId>(r.agreementId),
          agreementState: AgreementState.parse(r.agreementState),
          consumerId: unsafeBrandId<TenantId>(r.consumerId),
          consumerName: r.consumerName,
          consumerKind: r.consumerKind
            ? TenantKind.parse(r.consumerKind)
            : undefined,
          submittedAt: stringToDate(r.submittedAt),
        })),
        rows[0]?.totalCount
      );
    },
    async listAgreements({
      eservicesIds,
      consumersIds,
      producersIds,
      states,
      limit,
      descriptorId,
    }: {
      eservicesIds: EServiceId[];
      consumersIds: TenantId[];
      producersIds: TenantId[];
      states: AgreementState[];
      limit?: number;
      descriptorId?: DescriptorId;
    }): Promise<Agreement[]> {
      const query = readmodelDB
        .select({
          agreement: agreementInReadmodelAgreement,
          stamp: agreementStampInReadmodelAgreement,
          attribute: agreementAttributeInReadmodelAgreement,
          consumerDocument: agreementConsumerDocumentInReadmodelAgreement,
          contract: agreementContractInReadmodelAgreement,
          signedContract: agreementSignedContractInReadmodelAgreement,
        })
        .from(agreementInReadmodelAgreement)
        .where(
          and(
            descriptorId
              ? eq(agreementInReadmodelAgreement.descriptorId, descriptorId)
              : undefined,
            eservicesIds.length > 0
              ? inArray(agreementInReadmodelAgreement.eserviceId, eservicesIds)
              : undefined,
            consumersIds.length > 0
              ? inArray(agreementInReadmodelAgreement.consumerId, consumersIds)
              : undefined,
            producersIds.length > 0
              ? inArray(agreementInReadmodelAgreement.producerId, producersIds)
              : undefined,
            states.length > 0
              ? inArray(agreementInReadmodelAgreement.state, states)
              : undefined
          )
        )
        .leftJoin(
          agreementStampInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementStampInReadmodelAgreement.agreementId
          )
        )
        .leftJoin(
          agreementAttributeInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementAttributeInReadmodelAgreement.agreementId
          )
        )
        .leftJoin(
          agreementConsumerDocumentInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementConsumerDocumentInReadmodelAgreement.agreementId
          )
        )
        .leftJoin(
          agreementContractInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementContractInReadmodelAgreement.agreementId
          )
        )
        .leftJoin(
          agreementSignedContractInReadmodelAgreement,
          eq(
            agreementInReadmodelAgreement.id,
            agreementSignedContractInReadmodelAgreement.agreementId
          )
        );

      const queryResult = limit ? await query.limit(limit) : await query;

      return aggregateAgreementArray(
        toAgreementAggregatorArray(queryResult)
      ).map((agreementWithMetadata) => agreementWithMetadata.data);
    },

    async getAttributesByIds(
      attributesIds: AttributeId[],
      kind: AttributeKind
    ): Promise<Attribute[]> {
      const res = await readmodelDB
        .select()
        .from(attributeInReadmodelAttribute)
        .where(
          and(
            inArray(attributeInReadmodelAttribute.id, attributesIds),
            eq(attributeInReadmodelAttribute.kind, kind)
          )
        )
        .orderBy(attributeInReadmodelAttribute.name);

      const attributes = aggregateAttributeArray(res);

      return attributes.map((attr) => attr.data);
    },

    async getTenantById(id: TenantId): Promise<Tenant | undefined> {
      const tenantWithMetadata = await tenantReadModelService.getTenantById(id);
      return tenantWithMetadata?.data;
    },
    async getLatestDelegation({
      eserviceId,
      kind,
      states,
      delegateId,
    }: {
      eserviceId: EServiceId;
      kind: DelegationKind;
      states?: DelegationState[];
      delegateId?: TenantId;
    }): Promise<Delegation | undefined> {
      const queryResult = await readmodelDB
        .select({
          delegation: delegationInReadmodelDelegation,
          delegationStamp: delegationStampInReadmodelDelegation,
          delegationContractDocument:
            delegationContractDocumentInReadmodelDelegation,
          delegationSignedContractDocument:
            delegationSignedContractDocumentInReadmodelDelegation,
        })
        .from(delegationInReadmodelDelegation)
        .where(
          and(
            eq(delegationInReadmodelDelegation.eserviceId, eserviceId),
            eq(delegationInReadmodelDelegation.kind, kind),
            states && states.length > 0
              ? inArray(delegationInReadmodelDelegation.state, states)
              : undefined,
            delegateId
              ? eq(delegationInReadmodelDelegation.delegateId, delegateId)
              : undefined
          )
        )
        .leftJoin(
          delegationStampInReadmodelDelegation,
          eq(
            delegationInReadmodelDelegation.id,
            delegationStampInReadmodelDelegation.delegationId
          )
        )
        .leftJoin(
          delegationContractDocumentInReadmodelDelegation,
          eq(
            delegationInReadmodelDelegation.id,
            delegationContractDocumentInReadmodelDelegation.delegationId
          )
        )
        .leftJoin(
          delegationSignedContractDocumentInReadmodelDelegation,
          eq(
            delegationInReadmodelDelegation.id,
            delegationSignedContractDocumentInReadmodelDelegation.delegationId
          )
        )
        .orderBy(desc(delegationInReadmodelDelegation.createdAt));

      if (queryResult.length === 0) {
        return undefined;
      }

      return aggregateDelegation(toDelegationAggregator(queryResult)).data;
    },
    async getEServiceTemplateById(
      id: EServiceTemplateId
    ): Promise<EServiceTemplate | undefined> {
      const templateWithMetadata =
        await eserviceTemplateReadModelService.getEServiceTemplateById(id);
      return templateWithMetadata?.data;
    },
    async getEServiceDescriptorDocuments(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      offset: number,
      limit: number
    ): Promise<ListResult<Document>> {
      const resultsSet = await readmodelDB
        .select(
          withTotalCount({
            id: eserviceDescriptorDocumentInReadmodelCatalog.id,
            path: eserviceDescriptorDocumentInReadmodelCatalog.path,
            name: eserviceDescriptorDocumentInReadmodelCatalog.name,
            prettyName: eserviceDescriptorDocumentInReadmodelCatalog.prettyName,
            contentType:
              eserviceDescriptorDocumentInReadmodelCatalog.contentType,
            checksum: eserviceDescriptorDocumentInReadmodelCatalog.checksum,
            uploadDate: eserviceDescriptorDocumentInReadmodelCatalog.uploadDate,
          })
        )
        .from(eserviceDescriptorDocumentInReadmodelCatalog)
        .where(
          and(
            eq(
              eserviceDescriptorDocumentInReadmodelCatalog.eserviceId,
              eserviceId
            ),
            eq(
              eserviceDescriptorDocumentInReadmodelCatalog.descriptorId,
              descriptorId
            )
          )
        )
        .orderBy(asc(eserviceDescriptorDocumentInReadmodelCatalog.uploadDate))
        .limit(limit)
        .offset(offset)
        .$dynamic();

      return createListResult(
        resultsSet.map(
          (doc) =>
            ({
              id: unsafeBrandId<EServiceDocumentId>(doc.id),
              path: doc.path,
              name: doc.name,
              prettyName: doc.prettyName,
              contentType: doc.contentType,
              checksum: doc.checksum,
              uploadDate: stringToDate(doc.uploadDate),
            }) satisfies Document
        ),
        resultsSet[0]?.totalCount
      );
    },
  };
}

function eserviceModeFilter(mode: EServiceMode | undefined) {
  if (mode === undefined) {
    return undefined;
  }
  return eq(eserviceInReadmodelCatalog.mode, mode);
}

function eserviceSignalHubEnabledFilter(
  isSignalHubEnabled: boolean | undefined
) {
  return match(isSignalHubEnabled)
    .with(true, () => eq(eserviceInReadmodelCatalog.isSignalHubEnabled, true))
    .with(false, () =>
      or(
        isNull(eserviceInReadmodelCatalog.isSignalHubEnabled),
        eq(eserviceInReadmodelCatalog.isSignalHubEnabled, false)
      )
    )
    .with(undefined, () => undefined)
    .exhaustive();
}

function eserviceAsyncExchangeFilter(asyncExchange: boolean | undefined) {
  return match(asyncExchange)
    .with(true, () => eq(eserviceInReadmodelCatalog.asyncExchange, true))
    .with(false, () =>
      or(
        isNull(eserviceInReadmodelCatalog.asyncExchange),
        eq(eserviceInReadmodelCatalog.asyncExchange, false)
      )
    )
    .with(undefined, () => undefined)
    .exhaustive();
}

function eserviceConsumerDelegableFilter(
  isConsumerDelegable: boolean | undefined
) {
  return match(isConsumerDelegable)
    .with(true, () => eq(eserviceInReadmodelCatalog.isConsumerDelegable, true))
    .with(false, () =>
      or(
        isNull(eserviceInReadmodelCatalog.isConsumerDelegable),
        eq(eserviceInReadmodelCatalog.isConsumerDelegable, false)
      )
    )
    .with(undefined, () => undefined)
    .exhaustive();
}

/*
 * The same descriptor-attribute table is referenced twice because the query
 * needs to compare one row with all the rows belonging to the same group.
 *
 * Example:
 *
 *   Descriptor D1
 *
 *   Group G1
 *   ├── Attribute A
 *   ├── Attribute B
 *   └── Attribute C
 *
 * `currentGroupAttribute` is one row used to identify G1.
 * `attributeInCurrentGroup` iterates over A, B and C.
 */
const currentGroupAttribute = alias(
  eserviceDescriptorAttributeInReadmodelCatalog,
  "current_group_attribute"
);

const attributeInCurrentGroup = alias(
  eserviceDescriptorAttributeInReadmodelCatalog,
  "attribute_in_current_group"
);

function availableForRequesterFilter(
  tx: Parameters<Parameters<DrizzleReturnType["transaction"]>[0]>[0],
  requesterId: TenantId,
  enabled?: boolean,
  certifiedDiscreteEnabled = false
) {
  if (enabled === undefined) {
    return undefined;
  }

  /*
   * Checks whether the requester owns a non-revoked standard certified
   * attribute matching the attribute currently being evaluated.
   */
  const requesterOwnsNonRevokedCertifiedAttribute = exists(
    tx
      .select()
      .from(tenantCertifiedAttributeInReadmodelTenant)
      .where(
        and(
          eq(tenantCertifiedAttributeInReadmodelTenant.tenantId, requesterId),
          eq(
            tenantCertifiedAttributeInReadmodelTenant.attributeId,
            attributeInCurrentGroup.attributeId
          ),
          isNull(tenantCertifiedAttributeInReadmodelTenant.revocationTimestamp)
        )
      )
  );

  /*
   * Checks whether the requester owns a non-revoked discrete certified
   * attribute whose value satisfies the comparator and threshold defined by
   * the descriptor requirement.
   */
  const requesterSatisfiesDiscreteCertifiedAttribute = exists(
    tx
      .select()
      .from(tenantCertifiedDiscreteAttributeInReadmodelTenant)
      .where(
        and(
          eq(
            tenantCertifiedDiscreteAttributeInReadmodelTenant.tenantId,
            requesterId
          ),
          eq(
            tenantCertifiedDiscreteAttributeInReadmodelTenant.attributeId,
            attributeInCurrentGroup.attributeId
          ),
          isNull(
            tenantCertifiedDiscreteAttributeInReadmodelTenant.revocationTimestamp
          ),
          or(
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.GT
              ),
              gt(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            ),
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.LT
              ),
              lt(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            ),
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.EQ
              ),
              eq(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            ),
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.GTE
              ),
              gte(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            ),
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.LTE
              ),
              lte(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            ),
            and(
              eq(
                attributeInCurrentGroup.comparator,
                attributeCertifiedDiscreteComparator.NE
              ),
              ne(
                tenantCertifiedDiscreteAttributeInReadmodelTenant.discreteValue,
                attributeInCurrentGroup.threshold
              )
            )
          )
        )
      )
  );

  /*
   * Searches the current group for at least one attribute satisfied by the
   * requester.
   */
  const satisfiedAttributeInCurrentGroupSubquery = tx
    .select({
      attributeId: attributeInCurrentGroup.attributeId,
    })
    .from(attributeInCurrentGroup)
    .where(
      and(
        /*
         * The attribute must belong to the same descriptor.
         */
        eq(
          attributeInCurrentGroup.descriptorId,
          currentGroupAttribute.descriptorId
        ),

        /*
         * The attribute must belong to the same requirement group.
         */
        eq(attributeInCurrentGroup.groupId, currentGroupAttribute.groupId),

        or(
          and(
            eq(attributeInCurrentGroup.kind, attributeKind.certified),
            requesterOwnsNonRevokedCertifiedAttribute
          ),
          certifiedDiscreteEnabled
            ? and(
                eq(
                  attributeInCurrentGroup.kind,
                  attributeKind.certifiedDiscrete
                ),
                requesterSatisfiesDiscreteCertifiedAttribute
              )
            : undefined
        )
      )
    );

  /*
   * Searches the current e-service's visible descriptors for at least one
   * certified requirement group that the requester does not satisfy.
   */
  const unsatisfiedCertifiedGroupSubquery = tx
    .select({
      groupId: currentGroupAttribute.groupId,
    })
    .from(currentGroupAttribute)
    .innerJoin(
      eserviceDescriptorInReadmodelCatalog,
      eq(
        eserviceDescriptorInReadmodelCatalog.id,
        currentGroupAttribute.descriptorId
      )
    )
    .where(
      and(
        /*
         * Restricts the check to descriptors belonging to the e-service
         * currently being evaluated by the outer catalog query.
         */
        eq(
          eserviceDescriptorInReadmodelCatalog.eserviceId,
          eserviceInReadmodelCatalog.id
        ),

        /*
         * Only requirements belonging to visible descriptors participate in
         * the availability check.
         */
        inArray(eserviceDescriptorInReadmodelCatalog.state, [
          descriptorState.published,
          descriptorState.suspended,
        ]),

        inArray(
          currentGroupAttribute.kind,
          certifiedDiscreteEnabled
            ? [attributeKind.certified, attributeKind.certifiedDiscrete]
            : [attributeKind.certified]
        ),

        /*
         * The current group is unsatisfied if the requester satisfies none of
         * the attributes belonging to it.
         */
        notExists(satisfiedAttributeInCurrentGroupSubquery)
      )
    );

  /*
   * enabled = true
   *
   *   Include the e-service only if no unsatisfied certified group exists:
   *
   *   NOT EXISTS (unsatisfied group)
   *
   * enabled = false
   *
   *   Include the e-service only if at least one unsatisfied certified group
   *   exists:
   *
   *   EXISTS (unsatisfied group)
   */
  return enabled
    ? notExists(unsatisfiedCertifiedGroupSubquery)
    : exists(unsatisfiedCertifiedGroupSubquery);
}
