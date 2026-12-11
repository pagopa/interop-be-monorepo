import {
  and,
  asc,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
  SQL,
  Column,
} from "drizzle-orm";
import { alias, PgSelect } from "drizzle-orm/pg-core";
import {
  ascLower,
  createListResult,
  escapeSqlLike,
  ilikeEscaped,
  withTotalCount,
} from "pagopa-interop-commons";
import {
  Attribute,
  AttributeId,
  attributeKind,
  EService,
  WithMetadata,
  EServiceId,
  DescriptorId,
  TenantId,
  Tenant,
  Purpose,
  PurposeId,
  ListResult,
  purposeVersionState,
  Agreement,
  agreementState,
  PurposeVersionState,
  PurposeVersionStampKind,
  delegationState,
  Delegation,
  delegationKind,
  DelegationId,
  PurposeTemplateId,
  PurposeTemplate,
  purposeTemplateState,
  ClientId,
  Client,
  UserId,
  RiskAnalysisSigningState,
  riskAnalysisSigningState,
  TenantKind,
  unsafeBrandId,
  stringToDate,
  descriptorState,
  DescriptorState,
} from "pagopa-interop-models";
import {
  aggregateAttributeArray,
  aggregatePurposeArray,
  AgreementReadModelService,
  CatalogReadModelService,
  ClientReadModelService,
  DelegationReadModelService,
  PurposeReadModelService,
  PurposeTemplateReadModelService,
  TenantReadModelService,
  toPurposeAggregatorArray,
} from "pagopa-interop-readmodel";
import {
  agreementInReadmodelAgreement,
  attributeInReadmodelAttribute,
  delegationInReadmodelDelegation,
  DrizzleReturnType,
  eserviceInReadmodelCatalog,
  eserviceDescriptorInReadmodelCatalog,
  purposeInReadmodelPurpose,
  purposeRiskAnalysisAnswerInReadmodelPurpose,
  purposeRiskAnalysisFormInReadmodelPurpose,
  riskAnalysisReviewerInReadmodelPurpose,
  purposeTemplateInReadmodelPurposeTemplate,
  purposeVersionDocumentInReadmodelPurpose,
  purposeVersionInReadmodelPurpose,
  purposeVersionSignedDocumentInReadmodelPurpose,
  purposeVersionStampInReadmodelPurpose,
  tenantInReadmodelTenant,
  tenantCertifiedAttributeInReadmodelTenant,
  tenantCertifiedDiscreteAttributeInReadmodelTenant,
} from "pagopa-interop-readmodel-models";
import { tenantKindHistory } from "pagopa-interop-tenant-kind-history-db-models";
import { match } from "ts-pattern";

import { CustomizedQuotaRule } from "./customizedQuotaRules.js";

export const producerDashboardNearThresholdPercentage = 90;

export type GetPurposesFilters = {
  title?: string;
  eservicesIds: EServiceId[];
  consumersIds: TenantId[];
  producersIds: TenantId[];
  purposesIds: PurposeId[];
  states: PurposeVersionState[];
  excludeDraft: boolean | undefined;
  reviewerId?: UserId;
  signingStates?: RiskAnalysisSigningState[];
  sortByRiskAnalysisAssignmentDateDescending?: boolean;
};

const activeProducerDelegations = alias(
  delegationInReadmodelDelegation,
  "activeProducerDelegations"
);
const activeConsumerDelegations = alias(
  delegationInReadmodelDelegation,
  "activeConsumerDelegations"
);

// Aggregation rule of the descriptor load, shared by the per-descriptor
// queries and the producer dashboard batch (GROUP BY) query:
// - the agreement of the purpose consumer must be Active or Suspended;
// - the approved load is made of the Active purpose versions;
// - the load waiting for approval is made of the WaitingForApproval versions.
const approvedLoadVersionState = purposeVersionState.active;
const waitingForApprovalLoadVersionState =
  purposeVersionState.waitingForApproval;
const loadAgreementStates = [agreementState.active, agreementState.suspended];

const purposeAgreementLoadCondition = (): SQL | undefined =>
  and(
    eq(
      agreementInReadmodelAgreement.eserviceId,
      purposeInReadmodelPurpose.eserviceId
    ),
    eq(
      agreementInReadmodelAgreement.consumerId,
      purposeInReadmodelPurpose.consumerId
    ),
    inArray(agreementInReadmodelAgreement.state, loadAgreementStates)
  );

// Purposes counted in the saturation lists (P7/P10 per descriptor, D4/D9 per
// consumer), exposed as activePurposesCount: per the SRS the count includes the
// purposes with an Active or a WaitingForApproval version (new purposes and
// quota changes, each purpose counted once), not the Suspended ones. The
// WaitingForApproval versions are counted here but never contribute to the
// approved load, only to the load waiting for approval.
const countedPurposeVersionStates: PurposeVersionState[] = [
  purposeVersionState.active,
  purposeVersionState.waitingForApproval,
];

const countedPurposesCount = (): SQL =>
  sql`COUNT(DISTINCT ${purposeInReadmodelPurpose.id}) FILTER (WHERE ${inArray(
    purposeVersionInReadmodelPurpose.state,
    countedPurposeVersionStates
  )})`;

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
const addActiveVersionsDailyCallsJoinsAndFilters = <T extends PgSelect>(
  query: T,
  eserviceId: EServiceId,
  descriptorId: DescriptorId
) =>
  query
    .innerJoin(
      purposeVersionInReadmodelPurpose,
      eq(
        purposeVersionInReadmodelPurpose.purposeId,
        purposeInReadmodelPurpose.id
      )
    )
    .innerJoin(agreementInReadmodelAgreement, purposeAgreementLoadCondition())
    .where(
      and(
        eq(purposeInReadmodelPurpose.eserviceId, eserviceId),
        eq(agreementInReadmodelAgreement.descriptorId, descriptorId),
        eq(purposeVersionInReadmodelPurpose.state, approvedLoadVersionState)
      )
    );

// Version rules of the purposes waiting for approval, shared by the D2/D3
// counters and the producer dashboard consumer detail: a purpose is waiting
// for approval if it has a WaitingForApproval version; it is a quota change
// if it also has an Active or Suspended version, a new purpose otherwise.
const quotaChangeApprovedVersionStates: PurposeVersionState[] = [
  purposeVersionState.active,
  purposeVersionState.suspended,
];

const purposeHasVersionInStates = (
  readModelDB: DrizzleReturnType,
  states: PurposeVersionState[],
  aliasName: string
): SQL => {
  const version = alias(purposeVersionInReadmodelPurpose, aliasName);
  return exists(
    readModelDB
      .select({ one: sql`1` })
      .from(version)
      .where(
        and(
          eq(version.purposeId, purposeInReadmodelPurpose.id),
          inArray(version.state, states)
        )
      )
  );
};

const purposeHasWaitingForApprovalVersion = (
  readModelDB: DrizzleReturnType
): SQL =>
  purposeHasVersionInStates(
    readModelDB,
    [waitingForApprovalLoadVersionState],
    "waiting_version"
  );

const purposeHasApprovedVersion = (readModelDB: DrizzleReturnType): SQL =>
  purposeHasVersionInStates(
    readModelDB,
    quotaChangeApprovedVersionStates,
    "approved_version"
  );

// Rule of the purposes waiting for approval on a descriptor, shared by the
// D2/D3 counters and the consumer detail: purposes with a WaitingForApproval
// version whose consumer has an Active or Suspended agreement on the descriptor
// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
const addWaitingForApprovalPurposesJoinsAndFilters = <T extends PgSelect>(
  readModelDB: DrizzleReturnType,
  query: T,
  eserviceId: EServiceId,
  descriptorId: DescriptorId,
  consumerId?: TenantId
) =>
  query
    .innerJoin(agreementInReadmodelAgreement, purposeAgreementLoadCondition())
    .where(
      and(
        eq(purposeInReadmodelPurpose.eserviceId, eserviceId),
        eq(agreementInReadmodelAgreement.descriptorId, descriptorId),
        consumerId
          ? eq(purposeInReadmodelPurpose.consumerId, consumerId)
          : undefined,
        purposeHasWaitingForApprovalVersion(readModelDB)
      )
    );

export const producerDashboardDescriptorStates: DescriptorState[] = [
  descriptorState.published,
  descriptorState.deprecated,
  descriptorState.suspended,
  descriptorState.archiving,
  descriptorState.archivingSuspended,
];

type SaturationSortBy =
  | "PERCENTAGE_DESC"
  | "PERCENTAGE_ASC"
  | "NAME_ASC"
  | "NAME_DESC";

type ProducerDashboardSaturationRow = {
  eserviceId: EServiceId;
  eserviceName: string;
  descriptorId: DescriptorId;
  version: string;
  activePurposesCount: number;
  approvedDailyCalls: number;
  dailyCallsTotal: number;
  waitingForApprovalDailyCalls: number;
};

type ProducerDashboardSaturationResult = {
  results: ProducerDashboardSaturationRow[];
  totalCount: number;
  summary: { overThreshold: number; nearThreshold: number; total: number };
};

type ProducerEServiceMonitoringSaturationConsumer = {
  consumerId: TenantId;
  consumerName: string;
  consumerKind: TenantKind | undefined;
  activePurposesCount: number;
  approvedDailyCalls: number;
  waitingForApprovalDailyCalls: number;
  dailyCallsPerConsumer: number;
  percentage: number;
};

type ProducerEServiceMonitoringSaturationResult = {
  results: ProducerEServiceMonitoringSaturationConsumer[];
  totalCount: number;
  activeConsumers: number;
  customizedQuotaConsumers: number;
};

type ProducerConsumersSortBy =
  | "NAME_ASC"
  | "NAME_DESC"
  | "ESERVICES_COUNT_DESC"
  | "ESERVICES_COUNT_ASC";

type ProducerDashboardConsumerRow = {
  consumerId: TenantId;
  consumerName: string;
  consumerKind: TenantKind | undefined;
  eservicesCount: number;
  activePurposesCount: number;
};

type ProducerDashboardConsumersResult = {
  results: ProducerDashboardConsumerRow[];
  totalCount: number;
  totalConsumers: number;
};

type DateNameSortBy = "DATE_DESC" | "DATE_ASC" | "NAME_ASC" | "NAME_DESC";

type ProducerEServiceMonitoringConsumerPurpose = {
  purposeId: PurposeId;
  title: string;
  dailyCalls: number;
  state: PurposeVersionState;
  suspendedByConsumer: boolean | undefined;
  suspendedByProducer: boolean | undefined;
  purposeVersionCreatedAt: Date | undefined;
  hasPendingQuotaChange: boolean;
};

// Version displayed for each purpose in the producer dashboard consumer detail:
// the latest Active, Suspended or Archived version, otherwise the
// WaitingForApproval version (new purpose), otherwise the latest Rejected one.
// Draft versions are never displayed, so draft purposes are not listed.
// The states of the quota change rule must be included: hasPendingQuotaChange
// is computed on the versions selected with these states.
const consumerPurposeDisplayableVersionStates: PurposeVersionState[] = [
  ...quotaChangeApprovedVersionStates,
  purposeVersionState.archived,
  waitingForApprovalLoadVersionState,
  purposeVersionState.rejected,
];

const discreteValueWithinRule = (
  discreteValue: Column,
  {
    minDiscreteValue,
    maxDiscreteValue,
    excludedDiscreteValue,
  }: CustomizedQuotaRule
): SQL | undefined =>
  and(
    minDiscreteValue !== null
      ? gte(discreteValue, minDiscreteValue)
      : undefined,
    maxDiscreteValue !== null
      ? lte(discreteValue, maxDiscreteValue)
      : undefined,
    excludedDiscreteValue !== null
      ? ne(discreteValue, excludedDiscreteValue)
      : undefined
  );

const customizedDailyCallsInTable = (
  db: DrizzleReturnType,
  table:
    | typeof tenantCertifiedAttributeInReadmodelTenant
    | typeof tenantCertifiedDiscreteAttributeInReadmodelTenant,
  rules: Array<{ rule: CustomizedQuotaRule; condition: SQL | undefined }>,
  consumerId: SQL | Column
): SQL => {
  const whenClauses = [...rules]
    .sort((a, b) => b.rule.dailyCallsPerConsumer - a.rule.dailyCallsPerConsumer)
    .map(
      ({ rule, condition }) =>
        sql`WHEN ${and(eq(table.attributeId, rule.attributeId), condition)} THEN ${rule.dailyCallsPerConsumer}::integer`
    );
  return sql`(${db
    .select({
      dailyCallsPerConsumer: sql<
        number | null
      >`MAX(CASE ${sql.join(whenClauses, sql` `)} END)`,
    })
    .from(table)
    .where(
      and(
        eq(table.tenantId, consumerId),
        inArray(table.attributeId, [
          ...new Set(rules.map(({ rule }) => rule.attributeId)),
        ]),
        isNull(table.revocationTimestamp)
      )
    )})`;
};

// Highest customized quota satisfied by the consumer, NULL when none is
// satisfied. Evaluates the rules of toCustomizedQuotaRules exactly like
// matchesCustomizedQuotaRule does in TypeScript (customizedQuotaRules.ts).
const customizedDailyCallsPerConsumer = (
  db: DrizzleReturnType,
  rules: CustomizedQuotaRule[],
  consumerId: SQL | Column
): SQL => {
  const certified = tenantCertifiedAttributeInReadmodelTenant;
  const discrete = tenantCertifiedDiscreteAttributeInReadmodelTenant;

  const customizedDailyCallsSubqueries = [
    {
      table: certified,
      rules: rules
        .filter((rule) => rule.acceptsCertified)
        .map((rule) => ({ rule, condition: undefined })),
    },
    {
      table: discrete,
      rules: rules
        .filter((rule) => rule.acceptsCertifiedDiscrete)
        .map((rule) => ({
          rule,
          condition: discreteValueWithinRule(discrete.discreteValue, rule),
        })),
    },
  ]
    .filter(({ rules }) => rules.length > 0)
    .map(({ table, rules }) =>
      customizedDailyCallsInTable(db, table, rules, consumerId)
    );

  if (customizedDailyCallsSubqueries.length === 0) {
    return sql`NULL::integer`;
  }
  // GREATEST ignores NULLs: NULL only when no table has a satisfied rule
  return customizedDailyCallsSubqueries.length === 1
    ? customizedDailyCallsSubqueries[0]
    : sql`GREATEST(${sql.join(customizedDailyCallsSubqueries, sql`, `)})`;
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
const addDelegationJoins = <T extends PgSelect>(query: T) =>
  query
    .leftJoin(
      activeProducerDelegations,
      and(
        eq(
          purposeInReadmodelPurpose.eserviceId,
          activeProducerDelegations.eserviceId
        ),
        eq(activeProducerDelegations.state, delegationState.active),
        eq(activeProducerDelegations.kind, delegationKind.delegatedProducer),
        eq(
          activeProducerDelegations.delegatorId,
          eserviceInReadmodelCatalog.producerId
        )
      )
    )
    .leftJoin(
      activeConsumerDelegations,
      and(
        eq(
          purposeInReadmodelPurpose.eserviceId,
          activeConsumerDelegations.eserviceId
        ),
        eq(activeConsumerDelegations.state, delegationState.active),
        eq(activeConsumerDelegations.kind, delegationKind.delegatedConsumer),
        eq(
          activeConsumerDelegations.delegatorId,
          purposeInReadmodelPurpose.consumerId
        ),
        eq(purposeInReadmodelPurpose.delegationId, activeConsumerDelegations.id)
      )
    );

const getPurposesIdsFilter = (purposesIds: PurposeId[]): SQL | undefined =>
  purposesIds.length > 0
    ? inArray(purposeInReadmodelPurpose.id, purposesIds)
    : undefined;

const getProducerIdsFilter = (producersIds: TenantId[]): SQL | undefined =>
  producersIds.length > 0
    ? or(
        inArray(eserviceInReadmodelCatalog.producerId, producersIds),
        inArray(activeProducerDelegations.delegateId, producersIds)
      )
    : undefined;

const getConsumerIdsFilter = (consumersIds: TenantId[]): SQL | undefined =>
  consumersIds.length > 0
    ? or(
        inArray(purposeInReadmodelPurpose.consumerId, consumersIds),
        inArray(activeConsumerDelegations.delegateId, consumersIds)
      )
    : undefined;

const getVisibilityFilter = (requesterId: TenantId): SQL | undefined =>
  or(
    eq(eserviceInReadmodelCatalog.producerId, requesterId),
    eq(purposeInReadmodelPurpose.consumerId, requesterId),
    eq(activeProducerDelegations.delegateId, requesterId),
    eq(activeConsumerDelegations.delegateId, requesterId)
  );

const getReviewerIdFilter = (
  db: DrizzleReturnType,
  reviewerId: UserId | undefined
): SQL | undefined =>
  reviewerId
    ? exists(
        db
          .select()
          .from(riskAnalysisReviewerInReadmodelPurpose)
          .where(
            and(
              isNotNull(
                riskAnalysisReviewerInReadmodelPurpose.sentToReviewerAt
              ),
              eq(
                riskAnalysisReviewerInReadmodelPurpose.purposeId,
                purposeInReadmodelPurpose.id
              ),
              eq(riskAnalysisReviewerInReadmodelPurpose.reviewerId, reviewerId)
            )
          )
      )
    : undefined;

const getSigningStateFilter = (
  signingStates: RiskAnalysisSigningState[] | undefined
): SQL | undefined =>
  signingStates && signingStates.length > 0
    ? inArray(
        purposeInReadmodelPurpose.reviewerWorkflowSigningState,
        signingStates
      )
    : undefined;

const getPurposesFilters = (
  db: DrizzleReturnType,
  filters: Pick<
    GetPurposesFilters,
    | "title"
    | "eservicesIds"
    | "states"
    | "excludeDraft"
    | "reviewerId"
    | "signingStates"
  >
): Array<SQL | undefined> => {
  const {
    title,
    eservicesIds,
    states,
    excludeDraft,
    reviewerId,
    signingStates,
  } = filters;
  const titleFilter = title
    ? ilikeEscaped(purposeInReadmodelPurpose.title, `%${escapeSqlLike(title)}%`)
    : undefined;

  const eservicesIdsFilter =
    eservicesIds.length > 0
      ? inArray(purposeInReadmodelPurpose.eserviceId, eservicesIds)
      : undefined;

  const versionStateFilter =
    states.length > 0
      ? and(
          or(
            ...states.map((state) =>
              state === purposeVersionState.archived
                ? notExists(
                    db
                      .select()
                      .from(purposeVersionInReadmodelPurpose)
                      .where(
                        and(
                          eq(
                            purposeVersionInReadmodelPurpose.purposeId,
                            purposeInReadmodelPurpose.id
                          ),
                          ne(
                            purposeVersionInReadmodelPurpose.state,
                            purposeVersionState.archived
                          )
                        )
                      )
                  )
                : eq(purposeVersionInReadmodelPurpose.state, state)
            )
          ),
          isNotNull(purposeVersionInReadmodelPurpose.state)
        )
      : undefined;

  const draftFilter = excludeDraft
    ? and(
        ne(purposeVersionInReadmodelPurpose.state, purposeVersionState.draft),
        isNotNull(purposeVersionInReadmodelPurpose.state)
      )
    : undefined;

  const reviewerIdFilter = getReviewerIdFilter(db, reviewerId);
  const signingStateFilter = getSigningStateFilter(signingStates);

  return [
    titleFilter,
    eservicesIdsFilter,
    versionStateFilter,
    draftFilter,
    reviewerIdFilter,
    signingStateFilter,
  ];
};

const buildProducerDashboardSaturationQuery = (
  db: DrizzleReturnType,
  producerId: TenantId
) => {
  const descriptors = eserviceDescriptorInReadmodelCatalog;
  const eservices = eserviceInReadmodelCatalog;

  // Descriptors of the e-services the requester acts on as producer: own
  // e-services without an active producer delegation, or delegated ones.
  const scope = db.$with("saturation_scope").as(
    db
      .select({
        descriptorId: sql<string>`${descriptors.id}`.as("sat_descriptor_id"),
        eserviceId: sql<string>`${eservices.id}`.as("sat_eservice_id"),
        eserviceName: sql<string>`${eservices.name}`.as("sat_eservice_name"),
        version: sql<string>`${descriptors.version}`.as("sat_version"),
        dailyCallsTotal: sql<number>`${descriptors.dailyCallsTotal}`.as(
          "sat_daily_calls_total"
        ),
      })
      .from(descriptors)
      .innerJoin(eservices, eq(eservices.id, descriptors.eserviceId))
      .leftJoin(
        activeProducerDelegations,
        and(
          eq(activeProducerDelegations.eserviceId, eservices.id),
          eq(activeProducerDelegations.state, delegationState.active),
          eq(activeProducerDelegations.kind, delegationKind.delegatedProducer),
          eq(activeProducerDelegations.delegatorId, eservices.producerId)
        )
      )
      .where(
        and(
          inArray(descriptors.state, producerDashboardDescriptorStates),
          or(
            and(
              eq(eservices.producerId, producerId),
              isNull(activeProducerDelegations.id)
            ),
            eq(activeProducerDelegations.delegateId, producerId)
          )
        )
      )
  );

  // Load of every descriptor in scope in a single pass (GROUP BY), using the
  // same aggregation rule of the per-descriptor queries.
  const load = db.$with("saturation_load").as(
    db
      .select({
        descriptorId: sql<string>`${scope.descriptorId}`.as(
          "sat_load_descriptor_id"
        ),
        approvedDailyCalls:
          sql<string>`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}) FILTER (WHERE ${purposeVersionInReadmodelPurpose.state} = ${approvedLoadVersionState}), 0)`.as(
            "sat_approved_daily_calls"
          ),
        waitingForApprovalDailyCalls:
          sql<string>`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}) FILTER (WHERE ${purposeVersionInReadmodelPurpose.state} = ${waitingForApprovalLoadVersionState}), 0)`.as(
            "sat_waiting_daily_calls"
          ),
        activePurposesCount: sql<string>`${countedPurposesCount()}`.as(
          "sat_active_purposes_count"
        ),
      })
      .from(purposeInReadmodelPurpose)
      .innerJoin(
        purposeVersionInReadmodelPurpose,
        eq(
          purposeVersionInReadmodelPurpose.purposeId,
          purposeInReadmodelPurpose.id
        )
      )
      .innerJoin(agreementInReadmodelAgreement, purposeAgreementLoadCondition())
      .innerJoin(
        scope,
        eq(scope.descriptorId, agreementInReadmodelAgreement.descriptorId)
      )
      .where(
        inArray(purposeVersionInReadmodelPurpose.state, [
          approvedLoadVersionState,
          waitingForApprovalLoadVersionState,
        ])
      )
      .groupBy(scope.descriptorId)
  );

  const approved = sql`COALESCE(${load.approvedDailyCalls}, 0)`;
  const percentage = sql`CASE WHEN ${scope.dailyCallsTotal} > 0 THEN ${approved} * 100.0 / ${scope.dailyCallsTotal} ELSE 0 END`;
  const isOver = sql`(${scope.dailyCallsTotal} > 0 AND ${approved} > ${scope.dailyCallsTotal})`;
  const isNear = sql`(NOT ${isOver} AND ${percentage} > ${producerDashboardNearThresholdPercentage})`;

  return { scope, load, approved, percentage, isOver, isNear };
};

// Active producer delegation of the e-service, optionally restricted to the
// given delegate
const activeProducerDelegationSubquery = (
  db: DrizzleReturnType,
  delegateId?: TenantId
) =>
  db
    .select({ one: sql`1` })
    .from(activeProducerDelegations)
    .where(
      and(
        eq(activeProducerDelegations.eserviceId, eserviceInReadmodelCatalog.id),
        eq(activeProducerDelegations.state, delegationState.active),
        eq(activeProducerDelegations.kind, delegationKind.delegatedProducer),
        eq(
          activeProducerDelegations.delegatorId,
          eserviceInReadmodelCatalog.producerId
        ),
        delegateId
          ? eq(activeProducerDelegations.delegateId, delegateId)
          : undefined
      )
    );

// E-services the requester acts on as producer, with the same rule of the
// saturation scope: own e-services without an active producer delegation, or
// e-services with an active producer delegation to the requester.
const producerDashboardEServiceCondition = (
  db: DrizzleReturnType,
  producerId: TenantId
): SQL | undefined =>
  or(
    and(
      eq(eserviceInReadmodelCatalog.producerId, producerId),
      notExists(activeProducerDelegationSubquery(db))
    ),
    exists(activeProducerDelegationSubquery(db, producerId))
  );

const buildProducerDashboardConsumersQuery = (
  db: DrizzleReturnType,
  producerId: TenantId
) => {
  const eservices = eserviceInReadmodelCatalog;
  const agreements = agreementInReadmodelAgreement;
  const purposes = purposeInReadmodelPurpose;
  const purposeVersions = purposeVersionInReadmodelPurpose;

  // Consumers with an Active or Suspended agreement on the e-services in
  // scope, with the number of distinct e-services they use
  const consumerEServices = db.$with("consumers_eservices").as(
    db
      .select({
        consumerId: sql<string>`${agreements.consumerId}`.as(
          "consumers_eservices_consumer_id"
        ),
        eservicesCount:
          sql<number>`COUNT(DISTINCT ${agreements.eserviceId})`.as(
            "consumers_eservices_count"
          ),
      })
      .from(agreements)
      .innerJoin(eservices, eq(eservices.id, agreements.eserviceId))
      .where(
        and(
          inArray(agreements.state, loadAgreementStates),
          producerDashboardEServiceCondition(db, producerId)
        )
      )
      .groupBy(agreements.consumerId)
  );

  // Purposes with an Active or WaitingForApproval version of each consumer on
  // the e-services in scope
  const consumerPurposes = db.$with("consumers_purposes").as(
    db
      .select({
        consumerId: sql<string>`${purposes.consumerId}`.as(
          "consumers_purposes_consumer_id"
        ),
        activePurposesCount: sql<number>`COUNT(DISTINCT ${purposes.id})`.as(
          "consumers_purposes_active_count"
        ),
      })
      .from(purposes)
      .innerJoin(purposeVersions, eq(purposeVersions.purposeId, purposes.id))
      .innerJoin(eservices, eq(eservices.id, purposes.eserviceId))
      .where(
        and(
          inArray(purposeVersions.state, [
            approvedLoadVersionState,
            waitingForApprovalLoadVersionState,
          ]),
          producerDashboardEServiceCondition(db, producerId)
        )
      )
      .groupBy(purposes.consumerId)
  );

  // One row per consumer in scope
  const scope = db.$with("consumers_scope").as(
    db
      .select({
        consumerId: sql<string>`${consumerEServices.consumerId}`.as(
          "consumers_scope_consumer_id"
        ),
        consumerName: sql<string>`${tenantInReadmodelTenant.name}`.as(
          "consumers_scope_consumer_name"
        ),
        consumerKind: sql<string | null>`${tenantInReadmodelTenant.kind}`.as(
          "consumers_scope_consumer_kind"
        ),
        eservicesCount: sql<number>`${consumerEServices.eservicesCount}`.as(
          "consumers_scope_eservices_count"
        ),
        activePurposesCount:
          sql<number>`COALESCE(${consumerPurposes.activePurposesCount}, 0)`.as(
            "consumers_scope_active_purposes_count"
          ),
      })
      .from(consumerEServices)
      .innerJoin(
        tenantInReadmodelTenant,
        eq(tenantInReadmodelTenant.id, consumerEServices.consumerId)
      )
      .leftJoin(
        consumerPurposes,
        eq(consumerPurposes.consumerId, consumerEServices.consumerId)
      )
  );

  return { consumerEServices, consumerPurposes, scope };
};

export function readModelServiceBuilderSQL({
  readModelDB,
  purposeReadModelServiceSQL,
  catalogReadModelServiceSQL,
  tenantReadModelServiceSQL,
  agreementReadModelServiceSQL,
  delegationReadModelServiceSQL,
  purposeTemplateReadModelServiceSQL,
  clientReadModelServiceSQL,
  tenantKindHistoryDB,
}: {
  readModelDB: DrizzleReturnType;
  purposeReadModelServiceSQL: PurposeReadModelService;
  catalogReadModelServiceSQL: CatalogReadModelService;
  tenantReadModelServiceSQL: TenantReadModelService;
  agreementReadModelServiceSQL: AgreementReadModelService;
  delegationReadModelServiceSQL: DelegationReadModelService;
  purposeTemplateReadModelServiceSQL: PurposeTemplateReadModelService;
  clientReadModelServiceSQL: ClientReadModelService;
  tenantKindHistoryDB: DrizzleReturnType;
}) {
  return {
    async getEServiceById(id: EServiceId): Promise<EService | undefined> {
      return (await catalogReadModelServiceSQL.getEServiceById(id))?.data;
    },
    async getTenantById(id: TenantId): Promise<Tenant | undefined> {
      return (await tenantReadModelServiceSQL.getTenantById(id))?.data;
    },
    async getPurposeById(
      id: PurposeId
    ): Promise<WithMetadata<Purpose> | undefined> {
      return purposeReadModelServiceSQL.getPurposeById(id);
    },
    async getPurpose(
      eserviceId: EServiceId,
      consumerId: TenantId,
      title: string
    ): Promise<WithMetadata<Purpose> | undefined> {
      return await purposeReadModelServiceSQL.getPurposeByFilter(
        and(
          eq(purposeInReadmodelPurpose.eserviceId, eserviceId),
          eq(purposeInReadmodelPurpose.consumerId, consumerId),
          ilikeEscaped(purposeInReadmodelPurpose.title, escapeSqlLike(title))
        )
      );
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
    async getFirstTenantKind(
      tenantId: TenantId
    ): Promise<TenantKind | undefined> {
      const [result] = await tenantKindHistoryDB
        .select()
        .from(tenantKindHistory)
        .where(eq(tenantKindHistory.tenantId, tenantId))
        .orderBy(asc(tenantKindHistory.modifiedAt))
        .limit(1);
      return result?.kind ? TenantKind.parse(result.kind) : undefined;
    },
    async getPurposes(
      requesterId: TenantId,
      filters: GetPurposesFilters,
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ListResult<Purpose>> {
      const { producersIds, consumersIds, purposesIds, ...otherFilters } =
        filters;
      const {
        reviewerId,
        signingStates,
        sortByRiskAnalysisAssignmentDateDescending,
      } = otherFilters;
      const orderBy = [
        ascLower(purposeInReadmodelPurpose.title),
        asc(purposeInReadmodelPurpose.id),
      ];

      if (
        sortByRiskAnalysisAssignmentDateDescending === true &&
        reviewerId &&
        signingStates &&
        signingStates.length > 0
      ) {
        if (
          signingStates.every(
            (state) =>
              state === riskAnalysisSigningState.assigned ||
              state === riskAnalysisSigningState.submitted
          )
        ) {
          const assignmentDate = readModelDB
            .select({
              sentToReviewerAt:
                riskAnalysisReviewerInReadmodelPurpose.sentToReviewerAt,
            })
            .from(riskAnalysisReviewerInReadmodelPurpose)
            .where(
              and(
                eq(
                  riskAnalysisReviewerInReadmodelPurpose.purposeId,
                  purposeInReadmodelPurpose.id
                ),
                eq(
                  riskAnalysisReviewerInReadmodelPurpose.reviewerId,
                  reviewerId
                )
              )
            );
          orderBy.unshift(sql`(${assignmentDate}) desc nulls last`);
        } else if (
          signingStates.every(
            (state) =>
              state === riskAnalysisSigningState.signed ||
              state === riskAnalysisSigningState.rejected
          )
        ) {
          orderBy.unshift(
            sql`coalesce(${purposeInReadmodelPurpose.reviewerWorkflowSignedAt}, ${purposeInReadmodelPurpose.reviewerWorkflowRejectedAt}) desc nulls last`
          );
        }
      }

      const subquery = addDelegationJoins(
        readModelDB
          .select(
            withTotalCount({
              purposeId: purposeInReadmodelPurpose.id,
            })
          )
          .from(purposeInReadmodelPurpose)
          .leftJoin(
            purposeVersionInReadmodelPurpose,
            eq(
              purposeInReadmodelPurpose.id,
              purposeVersionInReadmodelPurpose.purposeId
            )
          )
          .leftJoin(
            eserviceInReadmodelCatalog,
            eq(
              purposeInReadmodelPurpose.eserviceId,
              eserviceInReadmodelCatalog.id
            )
          )
          .where(
            and(
              getProducerIdsFilter(producersIds),
              getConsumerIdsFilter(consumersIds),
              getVisibilityFilter(requesterId),
              getPurposesIdsFilter(purposesIds),
              ...getPurposesFilters(readModelDB, otherFilters)
            )
          )
          .groupBy(purposeInReadmodelPurpose.id)
          .orderBy(...orderBy)
          .limit(limit)
          .offset(offset)
          .$dynamic()
      ).as("subquery");

      const queryResult = await readModelDB
        .select({
          purpose: purposeInReadmodelPurpose,
          purposeRiskAnalysisForm: purposeRiskAnalysisFormInReadmodelPurpose,
          purposeRiskAnalysisAnswer:
            purposeRiskAnalysisAnswerInReadmodelPurpose,
          purposeVersion: purposeVersionInReadmodelPurpose,
          purposeVersionDocument: purposeVersionDocumentInReadmodelPurpose,
          purposeVersionStamp: purposeVersionStampInReadmodelPurpose,
          purposeVersionSignedDocument:
            purposeVersionSignedDocumentInReadmodelPurpose,
          purposeRiskAnalysisReviewer: riskAnalysisReviewerInReadmodelPurpose,
          totalCount: subquery.totalCount,
        })
        .from(purposeInReadmodelPurpose)
        .innerJoin(
          subquery,
          eq(purposeInReadmodelPurpose.id, subquery.purposeId)
        )
        .leftJoin(
          purposeRiskAnalysisFormInReadmodelPurpose,
          eq(
            purposeInReadmodelPurpose.id,
            purposeRiskAnalysisFormInReadmodelPurpose.purposeId
          )
        )
        .leftJoin(
          purposeRiskAnalysisAnswerInReadmodelPurpose,
          and(
            eq(
              purposeInReadmodelPurpose.id,
              purposeRiskAnalysisAnswerInReadmodelPurpose.purposeId
            ),
            eq(
              purposeRiskAnalysisFormInReadmodelPurpose.id,
              purposeRiskAnalysisAnswerInReadmodelPurpose.riskAnalysisFormId
            )
          )
        )
        .leftJoin(
          purposeVersionInReadmodelPurpose,
          eq(
            purposeInReadmodelPurpose.id,
            purposeVersionInReadmodelPurpose.purposeId
          )
        )
        .leftJoin(
          purposeVersionDocumentInReadmodelPurpose,
          eq(
            purposeVersionInReadmodelPurpose.id,
            purposeVersionDocumentInReadmodelPurpose.purposeVersionId
          )
        )
        .leftJoin(
          purposeVersionStampInReadmodelPurpose,
          eq(
            purposeVersionInReadmodelPurpose.id,
            purposeVersionStampInReadmodelPurpose.purposeVersionId
          )
        )
        .leftJoin(
          purposeVersionSignedDocumentInReadmodelPurpose,
          eq(
            purposeVersionInReadmodelPurpose.id,
            purposeVersionSignedDocumentInReadmodelPurpose.purposeVersionId
          )
        )
        .leftJoin(
          riskAnalysisReviewerInReadmodelPurpose,
          eq(
            purposeInReadmodelPurpose.id,
            riskAnalysisReviewerInReadmodelPurpose.purposeId
          )
        )
        .leftJoin(
          delegationInReadmodelDelegation,
          eq(
            purposeInReadmodelPurpose.eserviceId,
            delegationInReadmodelDelegation.eserviceId
          )
        )
        .leftJoin(
          eserviceInReadmodelCatalog,
          eq(
            purposeInReadmodelPurpose.eserviceId,
            eserviceInReadmodelCatalog.id
          )
        )
        .orderBy(...orderBy);

      const purposes = aggregatePurposeArray(
        toPurposeAggregatorArray(queryResult)
      );
      return createListResult(
        purposes.map((p) => p.data),
        queryResult[0]?.totalCount
      );
    },
    async getActiveAgreement(
      eserviceId: EServiceId,
      consumerId: TenantId
    ): Promise<Agreement | undefined> {
      return (
        await agreementReadModelServiceSQL.getAgreementByFilter(
          and(
            eq(agreementInReadmodelAgreement.eserviceId, eserviceId),
            eq(agreementInReadmodelAgreement.consumerId, consumerId),
            eq(agreementInReadmodelAgreement.state, agreementState.active)
          )
        )
      )?.data;
    },
    async getActiveVersionsDailyCalls(
      eserviceId: EServiceId,
      consumerId: TenantId,
      descriptorId: DescriptorId
    ): Promise<{ consumerDailyCalls: number; totalDailyCalls: number }> {
      // Aggregates the daily calls of the Active purpose versions for the given
      // e-service directly in the DB, returning both the total across all
      // consumers with an Active or Suspended agreement on the given descriptor
      // and the amount attributable to the requesting consumer.
      // This avoids loading every purpose of the e-service into memory (which,
      // for e-services with many purposes, could exhaust the heap and lead to OOM).
      const [result] = await addActiveVersionsDailyCallsJoinsAndFilters(
        readModelDB
          .select({
            totalDailyCalls:
              sql`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}), 0)`.mapWith(
                Number
              ),
            consumerDailyCalls:
              sql`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}) FILTER (WHERE ${purposeInReadmodelPurpose.consumerId} = ${consumerId}), 0)`.mapWith(
                Number
              ),
          })
          .from(purposeInReadmodelPurpose)
          .$dynamic(),
        eserviceId,
        descriptorId
      );

      return {
        consumerDailyCalls: result?.consumerDailyCalls ?? 0,
        totalDailyCalls: result?.totalDailyCalls ?? 0,
      };
    },
    async getDescriptorActiveDailyCalls(
      eserviceId: EServiceId,
      descriptorId: DescriptorId
    ): Promise<number> {
      // Total daily calls of the Active purpose versions across all the
      // consumers with an Active or Suspended agreement on the given descriptor.
      const [result] = await addActiveVersionsDailyCallsJoinsAndFilters(
        readModelDB
          .select({
            totalDailyCalls:
              sql`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}), 0)`.mapWith(
                Number
              ),
          })
          .from(purposeInReadmodelPurpose)
          .$dynamic(),
        eserviceId,
        descriptorId
      );

      return result?.totalDailyCalls ?? 0;
    },
    async getActiveProducerDelegationByEserviceId(
      eserviceId: EServiceId
    ): Promise<Delegation | undefined> {
      return (
        await delegationReadModelServiceSQL.getDelegationByFilter(
          and(
            eq(delegationInReadmodelDelegation.eserviceId, eserviceId),
            eq(delegationInReadmodelDelegation.state, delegationState.active),
            eq(
              delegationInReadmodelDelegation.kind,
              delegationKind.delegatedProducer
            )
          )
        )
      )?.data;
    },
    async getActiveConsumerDelegationByEserviceAndConsumerIds({
      eserviceId,
      consumerId,
    }: {
      eserviceId: EServiceId;
      consumerId: TenantId;
    }): Promise<Delegation | undefined> {
      return (
        await delegationReadModelServiceSQL.getDelegationByFilter(
          and(
            eq(delegationInReadmodelDelegation.eserviceId, eserviceId),
            eq(delegationInReadmodelDelegation.delegatorId, consumerId),
            eq(delegationInReadmodelDelegation.state, delegationState.active),
            eq(
              delegationInReadmodelDelegation.kind,
              delegationKind.delegatedConsumer
            )
          )
        )
      )?.data;
    },
    async getActiveConsumerDelegationByDelegationId(
      delegationId: DelegationId
    ): Promise<Delegation | undefined> {
      return (
        await delegationReadModelServiceSQL.getDelegationByFilter(
          and(
            eq(delegationInReadmodelDelegation.id, delegationId),
            eq(delegationInReadmodelDelegation.state, delegationState.active),
            eq(
              delegationInReadmodelDelegation.kind,
              delegationKind.delegatedConsumer
            )
          )
        )
      )?.data;
    },
    async getPublishedPurposeTemplateById(
      purposeTemplateId: PurposeTemplateId
    ): Promise<PurposeTemplate | undefined> {
      return (
        await purposeTemplateReadModelServiceSQL.getPurposeTemplateByFilter(
          and(
            eq(purposeTemplateInReadmodelPurposeTemplate.id, purposeTemplateId),
            eq(
              purposeTemplateInReadmodelPurposeTemplate.state,
              purposeTemplateState.published
            )
          )
        )
      )?.data;
    },
    async getClientById(
      id: ClientId
    ): Promise<WithMetadata<Client> | undefined> {
      return clientReadModelServiceSQL.getClientById(id);
    },
    async getProducerDashboardSaturation(
      producerId: TenantId,
      { q, sortBy }: { q: string | undefined; sortBy: SaturationSortBy },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ProducerDashboardSaturationResult> {
      const { scope, load, approved, percentage, isOver, isNear } =
        buildProducerDashboardSaturationQuery(readModelDB, producerId);
      const eservices = eserviceInReadmodelCatalog;
      const nameFilter = q
        ? ilikeEscaped(eservices.name, `%${escapeSqlLike(q)}%`)
        : undefined;
      const summary = readModelDB.$with("saturation_summary").as(
        readModelDB
          .select({
            overThreshold: sql<number>`COUNT(*) FILTER (WHERE ${isOver})`
              .mapWith(Number)
              .as("sat_summary_over_threshold"),
            nearThreshold: sql<number>`COUNT(*) FILTER (WHERE ${isNear})`
              .mapWith(Number)
              .as("sat_summary_near_threshold"),
            total: sql<number>`COUNT(*)`
              .mapWith(Number)
              .as("sat_summary_total"),
          })
          .from(scope)
          .leftJoin(load, eq(load.descriptorId, scope.descriptorId))
      );

      const versionNumber = sql`CAST(${scope.version} AS INTEGER)`;
      const orderBy = match(sortBy)
        .with("PERCENTAGE_DESC", () => [desc(percentage)])
        .with("PERCENTAGE_ASC", () => [asc(percentage)])
        .with("NAME_ASC", () => [asc(sql`lower(${scope.eserviceName})`)])
        .with("NAME_DESC", () => [desc(sql`lower(${scope.eserviceName})`)])
        .exhaustive();

      const rows = await readModelDB
        .with(scope, load, summary)
        .select({
          eserviceId: scope.eserviceId,
          eserviceName: scope.eserviceName,
          descriptorId: scope.descriptorId,
          version: scope.version,
          dailyCallsTotal: scope.dailyCallsTotal,
          approvedDailyCalls: approved.mapWith(Number),
          waitingForApprovalDailyCalls:
            sql`COALESCE(${load.waitingForApprovalDailyCalls}, 0)`.mapWith(
              Number
            ),
          activePurposesCount:
            sql`COALESCE(${load.activePurposesCount}, 0)`.mapWith(Number),
          totalCount: sql`COUNT(*) OVER ()`.mapWith(Number),
          summaryOverThreshold: summary.overThreshold,
          summaryNearThreshold: summary.nearThreshold,
          summaryTotal: summary.total,
        })
        .from(scope)
        .leftJoin(load, eq(load.descriptorId, scope.descriptorId))
        .innerJoin(summary, sql`true`)
        .innerJoin(eservices, eq(eservices.id, scope.eserviceId))
        .where(nameFilter)
        .orderBy(
          ...orderBy,
          asc(sql`lower(${scope.eserviceName})`),
          asc(versionNumber),
          asc(scope.descriptorId)
        )
        .limit(limit)
        .offset(offset);

      const results = rows.map((r) => ({
        eserviceId: unsafeBrandId<EServiceId>(r.eserviceId),
        eserviceName: r.eserviceName,
        descriptorId: unsafeBrandId<DescriptorId>(r.descriptorId),
        version: r.version,
        activePurposesCount: r.activePurposesCount,
        approvedDailyCalls: r.approvedDailyCalls,
        dailyCallsTotal: Number(r.dailyCallsTotal),
        waitingForApprovalDailyCalls: r.waitingForApprovalDailyCalls,
      }));

      const [firstRow] = rows;
      if (firstRow) {
        return {
          results,
          totalCount: firstRow.totalCount,
          summary: {
            overThreshold: firstRow.summaryOverThreshold,
            nearThreshold: firstRow.summaryNearThreshold,
            total: firstRow.summaryTotal,
          },
        };
      }

      // The summary is embedded in the query results,
      // so we need to evaluate it independently when the filtered result set is empty.
      const [emptyPageSummary] = await readModelDB
        .with(scope, load)
        .select({
          totalCount:
            sql<number>`COUNT(*) FILTER (WHERE ${nameFilter ?? sql`true`})`.mapWith(
              Number
            ),
          overThreshold: sql<number>`COUNT(*) FILTER (WHERE ${isOver})`.mapWith(
            Number
          ),
          nearThreshold: sql<number>`COUNT(*) FILTER (WHERE ${isNear})`.mapWith(
            Number
          ),
          total: sql<number>`COUNT(*)`.mapWith(Number),
        })
        .from(scope)
        .leftJoin(load, eq(load.descriptorId, scope.descriptorId))
        .innerJoin(eservices, eq(eservices.id, scope.eserviceId));

      return {
        results,
        totalCount: emptyPageSummary?.totalCount ?? 0,
        summary: {
          overThreshold: emptyPageSummary?.overThreshold ?? 0,
          nearThreshold: emptyPageSummary?.nearThreshold ?? 0,
          total: emptyPageSummary?.total ?? 0,
        },
      };
    },
    async getProducerDashboardConsumers(
      producerId: TenantId,
      { q, sortBy }: { q: string | undefined; sortBy: ProducerConsumersSortBy },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ProducerDashboardConsumersResult> {
      const { consumerEServices, consumerPurposes, scope } =
        buildProducerDashboardConsumersQuery(readModelDB, producerId);

      // Unfiltered counter, independent from q and pagination
      const summary = readModelDB.$with("consumers_summary").as(
        readModelDB
          .select({
            totalConsumers: sql<number>`COUNT(*)`.as(
              "consumers_summary_total_consumers"
            ),
          })
          .from(scope)
      );

      const consumerNameLower = sql`lower(${scope.consumerName})`;
      const nameFilter = q
        ? ilikeEscaped(scope.consumerName, `%${escapeSqlLike(q)}%`)
        : undefined;
      // The consumer id is always the last tie-breaker, ascending
      const orderBy = match(sortBy)
        .with("NAME_ASC", () => [asc(consumerNameLower)])
        .with("NAME_DESC", () => [desc(consumerNameLower)])
        .with("ESERVICES_COUNT_DESC", () => [
          desc(scope.eservicesCount),
          asc(consumerNameLower),
        ])
        .with("ESERVICES_COUNT_ASC", () => [
          asc(scope.eservicesCount),
          asc(consumerNameLower),
        ])
        .exhaustive();

      const rows = await readModelDB
        .with(consumerEServices, consumerPurposes, scope, summary)
        .select({
          consumerId: scope.consumerId,
          consumerName: scope.consumerName,
          consumerKind: scope.consumerKind,
          eservicesCount: sql<number>`${scope.eservicesCount}`.mapWith(Number),
          activePurposesCount:
            sql<number>`${scope.activePurposesCount}`.mapWith(Number),
          totalCount: sql<number>`COUNT(*) OVER ()`.mapWith(Number),
          totalConsumers: sql<number>`${summary.totalConsumers}`.mapWith(
            Number
          ),
        })
        .from(scope)
        .innerJoin(summary, sql`true`)
        .where(nameFilter)
        .orderBy(...orderBy, asc(scope.consumerId))
        .limit(limit)
        .offset(offset);

      const results = rows.map((row) => ({
        consumerId: unsafeBrandId<TenantId>(row.consumerId),
        consumerName: row.consumerName,
        consumerKind: row.consumerKind
          ? (row.consumerKind as TenantKind)
          : undefined,
        eservicesCount: row.eservicesCount,
        activePurposesCount: row.activePurposesCount,
      }));

      const [firstRow] = rows;
      if (firstRow) {
        return {
          results,
          totalCount: firstRow.totalCount,
          totalConsumers: firstRow.totalConsumers,
        };
      }

      // The summary is embedded in the query results,
      // so we need to evaluate it independently when the filtered result set is empty.
      const [emptyPageCounts] = await readModelDB
        .with(consumerEServices, consumerPurposes, scope)
        .select({
          totalCount:
            sql<number>`COUNT(*) FILTER (WHERE ${nameFilter ?? sql`true`})`.mapWith(
              Number
            ),
          totalConsumers: sql<number>`COUNT(*)`.mapWith(Number),
        })
        .from(scope);

      return {
        results,
        totalCount: emptyPageCounts?.totalCount ?? 0,
        totalConsumers: emptyPageCounts?.totalConsumers ?? 0,
      };
    },
    async getProducerEServiceMonitoringSaturation(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      {
        defaultDailyCallsPerConsumer,
        customizedQuotaRules,
      }: {
        defaultDailyCallsPerConsumer: number;
        customizedQuotaRules: CustomizedQuotaRule[];
      },
      { q, sortBy }: { q: string | undefined; sortBy: SaturationSortBy },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ProducerEServiceMonitoringSaturationResult> {
      const consumerLoad = readModelDB.$with("consumer_saturation_load").as(
        readModelDB
          .select({
            consumerId: sql<string>`${purposeInReadmodelPurpose.consumerId}`.as(
              "consumer_saturation_consumer_id"
            ),
            approvedDailyCalls:
              sql<number>`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}) FILTER (WHERE ${purposeVersionInReadmodelPurpose.state} = ${approvedLoadVersionState}), 0)`
                .mapWith(Number)
                .as("consumer_saturation_approved_daily_calls"),
            waitingForApprovalDailyCalls:
              sql<number>`COALESCE(SUM(${purposeVersionInReadmodelPurpose.dailyCalls}) FILTER (WHERE ${purposeVersionInReadmodelPurpose.state} = ${waitingForApprovalLoadVersionState}), 0)`
                .mapWith(Number)
                .as("consumer_saturation_waiting_daily_calls"),
            activePurposesCount: sql<number>`${countedPurposesCount()}`
              .mapWith(Number)
              .as("consumer_saturation_active_purposes_count"),
          })
          .from(purposeInReadmodelPurpose)
          .innerJoin(
            purposeVersionInReadmodelPurpose,
            eq(
              purposeVersionInReadmodelPurpose.purposeId,
              purposeInReadmodelPurpose.id
            )
          )
          .innerJoin(
            agreementInReadmodelAgreement,
            purposeAgreementLoadCondition()
          )
          .where(
            and(
              eq(agreementInReadmodelAgreement.eserviceId, eserviceId),
              eq(agreementInReadmodelAgreement.descriptorId, descriptorId),
              eq(agreementInReadmodelAgreement.state, agreementState.active),
              inArray(purposeVersionInReadmodelPurpose.state, [
                approvedLoadVersionState,
                waitingForApprovalLoadVersionState,
              ])
            )
          )
          .groupBy(purposeInReadmodelPurpose.consumerId)
      );

      // One row per active consumer of the descriptor, with its load and its
      // customized quota (NULL when the descriptor default applies)
      const scope = readModelDB.$with("consumer_saturation_scope").as(
        readModelDB
          .selectDistinct({
            consumerId:
              sql<string>`${agreementInReadmodelAgreement.consumerId}`.as(
                "consumer_saturation_scope_consumer_id"
              ),
            consumerName: sql<string>`${tenantInReadmodelTenant.name}`.as(
              "consumer_saturation_scope_consumer_name"
            ),
            consumerKind: sql<
              string | null
            >`${tenantInReadmodelTenant.kind}`.as(
              "consumer_saturation_scope_consumer_kind"
            ),
            activePurposesCount:
              sql<number>`COALESCE(${consumerLoad.activePurposesCount}, 0)`.as(
                "consumer_saturation_scope_active_purposes_count"
              ),
            approvedDailyCalls:
              sql<number>`COALESCE(${consumerLoad.approvedDailyCalls}, 0)`.as(
                "consumer_saturation_scope_approved_daily_calls"
              ),
            waitingForApprovalDailyCalls:
              sql<number>`COALESCE(${consumerLoad.waitingForApprovalDailyCalls}, 0)`.as(
                "consumer_saturation_scope_waiting_daily_calls"
              ),
            customizedDailyCallsPerConsumer: sql<
              number | null
            >`${customizedDailyCallsPerConsumer(readModelDB, customizedQuotaRules, agreementInReadmodelAgreement.consumerId)}`.as(
              "consumer_saturation_scope_customized_daily_calls"
            ),
          })
          .from(agreementInReadmodelAgreement)
          .innerJoin(
            tenantInReadmodelTenant,
            eq(
              tenantInReadmodelTenant.id,
              agreementInReadmodelAgreement.consumerId
            )
          )
          .leftJoin(
            consumerLoad,
            eq(
              consumerLoad.consumerId,
              agreementInReadmodelAgreement.consumerId
            )
          )
          .where(
            and(
              eq(agreementInReadmodelAgreement.eserviceId, eserviceId),
              eq(agreementInReadmodelAgreement.descriptorId, descriptorId),
              eq(agreementInReadmodelAgreement.state, agreementState.active)
            )
          )
      );

      // Unfiltered counters, independent from q and pagination
      const summary = readModelDB.$with("consumer_saturation_summary").as(
        readModelDB
          .select({
            activeConsumers: sql<number>`COUNT(*)`.as(
              "consumer_saturation_summary_active_consumers"
            ),
            customizedQuotaConsumers:
              sql<number>`COUNT(*) FILTER (WHERE ${scope.customizedDailyCallsPerConsumer} IS NOT NULL)`.as(
                "consumer_saturation_summary_customized_consumers"
              ),
          })
          .from(scope)
      );

      const effectiveDailyCallsPerConsumer = sql<number>`COALESCE(${scope.customizedDailyCallsPerConsumer}, ${defaultDailyCallsPerConsumer}::integer)`;
      // Same operation order as the TypeScript computation (approved / quota * 100)
      // on float8, so the values (and their rounding) are identical
      const percentage = sql<number>`CASE WHEN ${effectiveDailyCallsPerConsumer} > 0 THEN (${scope.approvedDailyCalls}::float8 / ${effectiveDailyCallsPerConsumer}) * 100 ELSE 0::float8 END`;
      const consumerNameLower = sql`lower(${scope.consumerName})`;
      const nameFilter = q
        ? ilikeEscaped(scope.consumerName, `%${escapeSqlLike(q)}%`)
        : undefined;
      // The consumer id is always the last tie-breaker, ascending
      const orderBy = match(sortBy)
        .with("PERCENTAGE_DESC", () => [
          desc(percentage),
          asc(consumerNameLower),
        ])
        .with("PERCENTAGE_ASC", () => [asc(percentage), asc(consumerNameLower)])
        .with("NAME_ASC", () => [asc(consumerNameLower)])
        .with("NAME_DESC", () => [desc(consumerNameLower)])
        .exhaustive();

      const rows = await readModelDB
        .with(consumerLoad, scope, summary)
        .select({
          consumerId: scope.consumerId,
          consumerName: scope.consumerName,
          consumerKind: scope.consumerKind,
          activePurposesCount:
            sql<number>`${scope.activePurposesCount}`.mapWith(Number),
          approvedDailyCalls: sql<number>`${scope.approvedDailyCalls}`.mapWith(
            Number
          ),
          waitingForApprovalDailyCalls:
            sql<number>`${scope.waitingForApprovalDailyCalls}`.mapWith(Number),
          dailyCallsPerConsumer: effectiveDailyCallsPerConsumer.mapWith(Number),
          percentage: percentage.mapWith(Number),
          totalCount: sql<number>`COUNT(*) OVER ()`.mapWith(Number),
          activeConsumers: sql<number>`${summary.activeConsumers}`.mapWith(
            Number
          ),
          customizedQuotaConsumers:
            sql<number>`${summary.customizedQuotaConsumers}`.mapWith(Number),
        })
        .from(scope)
        .innerJoin(summary, sql`true`)
        .where(nameFilter)
        .orderBy(...orderBy, asc(scope.consumerId))
        .limit(limit)
        .offset(offset);

      const results = rows.map((row) => ({
        consumerId: unsafeBrandId<TenantId>(row.consumerId),
        consumerName: row.consumerName,
        consumerKind: row.consumerKind
          ? (row.consumerKind as TenantKind)
          : undefined,
        activePurposesCount: row.activePurposesCount,
        approvedDailyCalls: row.approvedDailyCalls,
        waitingForApprovalDailyCalls: row.waitingForApprovalDailyCalls,
        dailyCallsPerConsumer: row.dailyCallsPerConsumer,
        percentage: row.percentage,
      }));

      const [firstRow] = rows;
      if (firstRow) {
        return {
          results,
          totalCount: firstRow.totalCount,
          activeConsumers: firstRow.activeConsumers,
          customizedQuotaConsumers: firstRow.customizedQuotaConsumers,
        };
      }

      // The summary is embedded in the query results,
      // so we need to evaluate it independently when the filtered result set is empty.
      const [emptyPageCounts] = await readModelDB
        .with(consumerLoad, scope)
        .select({
          totalCount:
            sql<number>`COUNT(*) FILTER (WHERE ${nameFilter ?? sql`true`})`.mapWith(
              Number
            ),
          activeConsumers: sql<number>`COUNT(*)`.mapWith(Number),
          customizedQuotaConsumers:
            sql<number>`COUNT(*) FILTER (WHERE ${scope.customizedDailyCallsPerConsumer} IS NOT NULL)`.mapWith(
              Number
            ),
        })
        .from(scope);

      return {
        results,
        totalCount: emptyPageCounts?.totalCount ?? 0,
        activeConsumers: emptyPageCounts?.activeConsumers ?? 0,
        customizedQuotaConsumers:
          emptyPageCounts?.customizedQuotaConsumers ?? 0,
      };
    },
    async getWaitingForApprovalPurposesCounts(
      eserviceId: EServiceId,
      descriptorId: DescriptorId
    ): Promise<{ newPurposes: number; quotaChanges: number }> {
      // A purpose waiting for approval is "new" if it has no Active/Suspended version,
      // a "quota change" otherwise. Each purpose is counted once.
      const hasApprovedVersion = purposeHasApprovedVersion(readModelDB);

      const [result] = await addWaitingForApprovalPurposesJoinsAndFilters(
        readModelDB,
        readModelDB
          .select({
            newPurposes:
              sql`COUNT(DISTINCT ${purposeInReadmodelPurpose.id}) FILTER (WHERE NOT ${hasApprovedVersion})`.mapWith(
                Number
              ),
            quotaChanges:
              sql`COUNT(DISTINCT ${purposeInReadmodelPurpose.id}) FILTER (WHERE ${hasApprovedVersion})`.mapWith(
                Number
              ),
          })
          .from(purposeInReadmodelPurpose)
          .$dynamic(),
        eserviceId,
        descriptorId
      );

      return {
        newPurposes: result?.newPurposes ?? 0,
        quotaChanges: result?.quotaChanges ?? 0,
      };
    },
    async getConsumerWaitingForApprovalPurposesCount(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      consumerId: TenantId
    ): Promise<number> {
      // Same rule of getWaitingForApprovalPurposesCounts restricted to a consumer:
      // new purposes and quota changes are disjoint, so their sum is the number
      // of distinct purposes waiting for approval
      const [result] = await addWaitingForApprovalPurposesJoinsAndFilters(
        readModelDB,
        readModelDB
          .select({
            waitingForApprovalPurposes:
              sql`COUNT(DISTINCT ${purposeInReadmodelPurpose.id})`.mapWith(
                Number
              ),
          })
          .from(purposeInReadmodelPurpose)
          .$dynamic(),
        eserviceId,
        descriptorId,
        consumerId
      );

      return result?.waitingForApprovalPurposes ?? 0;
    },
    async hasLoadAgreementOnDescriptor(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      consumerId: TenantId
    ): Promise<boolean> {
      // Same agreement states of the descriptor load (purposeAgreementLoadCondition):
      // the consumer has an Active or Suspended agreement on the descriptor
      const [result] = await readModelDB
        .select({ id: agreementInReadmodelAgreement.id })
        .from(agreementInReadmodelAgreement)
        .where(
          and(
            eq(agreementInReadmodelAgreement.eserviceId, eserviceId),
            eq(agreementInReadmodelAgreement.descriptorId, descriptorId),
            eq(agreementInReadmodelAgreement.consumerId, consumerId),
            inArray(agreementInReadmodelAgreement.state, loadAgreementStates)
          )
        )
        .limit(1);
      return result !== undefined;
    },
    async getProducerEServiceMonitoringConsumerPurposes(
      eserviceId: EServiceId,
      consumerId: TenantId,
      {
        q,
        sortBy,
        states,
        includeArchived,
      }: {
        q: string | undefined;
        sortBy: DateNameSortBy;
        states: PurposeVersionState[];
        includeArchived: boolean;
      },
      { offset, limit }: { offset: number; limit: number }
    ): Promise<ListResult<ProducerEServiceMonitoringConsumerPurpose>> {
      const displayedVersionPriority = sql`CASE
        WHEN ${inArray(purposeVersionInReadmodelPurpose.state, [
          purposeVersionState.active,
          purposeVersionState.suspended,
          purposeVersionState.archived,
        ])} THEN 0
        WHEN ${eq(
          purposeVersionInReadmodelPurpose.state,
          purposeVersionState.waitingForApproval
        )} THEN 1
        ELSE 2
      END`;

      const displayedVersion = readModelDB
        .$with("consumer_purposes_displayed_version")
        .as(
          readModelDB
            .selectDistinctOn([purposeVersionInReadmodelPurpose.purposeId], {
              purposeId:
                sql<string>`${purposeVersionInReadmodelPurpose.purposeId}`.as(
                  "consumer_purposes_displayed_version_purpose_id"
                ),
              state: sql<string>`${purposeVersionInReadmodelPurpose.state}`.as(
                "consumer_purposes_displayed_version_state"
              ),
              dailyCalls:
                sql<number>`${purposeVersionInReadmodelPurpose.dailyCalls}`.as(
                  "consumer_purposes_displayed_version_daily_calls"
                ),
              // Same quota change rule of the D3 counter, evaluated on all the
              // versions of the purpose: window functions are computed before
              // DISTINCT ON discards the versions not displayed
              hasPendingQuotaChange: sql<boolean>`(bool_or(${eq(
                purposeVersionInReadmodelPurpose.state,
                waitingForApprovalLoadVersionState
              )}) OVER (PARTITION BY ${purposeVersionInReadmodelPurpose.purposeId}) AND bool_or(${inArray(
                purposeVersionInReadmodelPurpose.state,
                quotaChangeApprovedVersionStates
              )}) OVER (PARTITION BY ${purposeVersionInReadmodelPurpose.purposeId}))`.as(
                "consumer_purposes_displayed_version_has_pending_quota_change"
              ),
              purposeVersionCreatedAt: sql<
                string | null
              >`${purposeVersionStampInReadmodelPurpose.when}`.as(
                "consumer_purposes_displayed_version_purpose_version_created_at"
              ),
            })
            .from(purposeVersionInReadmodelPurpose)
            .innerJoin(
              purposeInReadmodelPurpose,
              eq(
                purposeInReadmodelPurpose.id,
                purposeVersionInReadmodelPurpose.purposeId
              )
            )
            .leftJoin(
              purposeVersionStampInReadmodelPurpose,
              and(
                eq(
                  purposeVersionStampInReadmodelPurpose.purposeVersionId,
                  purposeVersionInReadmodelPurpose.id
                ),
                eq(
                  purposeVersionStampInReadmodelPurpose.kind,
                  PurposeVersionStampKind.enum.creation
                )
              )
            )
            .where(
              and(
                eq(purposeInReadmodelPurpose.eserviceId, eserviceId),
                eq(purposeInReadmodelPurpose.consumerId, consumerId),
                inArray(
                  purposeVersionInReadmodelPurpose.state,
                  consumerPurposeDisplayableVersionStates
                )
              )
            )
            .orderBy(
              purposeVersionInReadmodelPurpose.purposeId,
              displayedVersionPriority,
              desc(purposeVersionInReadmodelPurpose.createdAt)
            )
        );

      // states and includeArchived are applied in AND to the displayed version
      const filters = and(
        q
          ? ilikeEscaped(
              purposeInReadmodelPurpose.title,
              `%${escapeSqlLike(q)}%`
            )
          : undefined,
        states.length > 0 ? inArray(displayedVersion.state, states) : undefined,
        includeArchived
          ? undefined
          : ne(displayedVersion.state, purposeVersionState.archived)
      );

      const titleLower = sql`lower(${purposeInReadmodelPurpose.title})`;
      // The purpose id is always the last tie-breaker, ascending. Purposes
      // without a creation date are listed last in both date directions
      const orderBy = match(sortBy)
        .with(
          "DATE_DESC",
          () => sql`${displayedVersion.purposeVersionCreatedAt} desc nulls last`
        )
        .with(
          "DATE_ASC",
          () => sql`${displayedVersion.purposeVersionCreatedAt} asc nulls last`
        )
        .with("NAME_ASC", () => asc(titleLower))
        .with("NAME_DESC", () => desc(titleLower))
        .exhaustive();

      const rows = await readModelDB
        .with(displayedVersion)
        .select({
          purposeId: purposeInReadmodelPurpose.id,
          title: purposeInReadmodelPurpose.title,
          suspendedByConsumer: purposeInReadmodelPurpose.suspendedByConsumer,
          suspendedByProducer: purposeInReadmodelPurpose.suspendedByProducer,
          purposeVersionCreatedAt: displayedVersion.purposeVersionCreatedAt,
          state: displayedVersion.state,
          // Same rule of the consumer summary (approvedDailyCalls): only the
          // daily calls of the Active versions are counted, so the purposes
          // displayed in any other state (e.g. Suspended) show zero
          dailyCalls:
            sql<number>`CASE WHEN ${displayedVersion.state} = ${purposeVersionState.active} THEN ${displayedVersion.dailyCalls} ELSE 0 END`.mapWith(
              Number
            ),
          hasPendingQuotaChange: displayedVersion.hasPendingQuotaChange,
          totalCount: sql<number>`COUNT(*) OVER ()`.mapWith(Number),
        })
        .from(purposeInReadmodelPurpose)
        .innerJoin(
          displayedVersion,
          eq(displayedVersion.purposeId, purposeInReadmodelPurpose.id)
        )
        .where(filters)
        .orderBy(orderBy, asc(purposeInReadmodelPurpose.id))
        .limit(limit)
        .offset(offset);

      const results = rows.map((row) => ({
        purposeId: unsafeBrandId<PurposeId>(row.purposeId),
        title: row.title,
        dailyCalls: row.dailyCalls,
        state: row.state as PurposeVersionState,
        suspendedByConsumer: row.suspendedByConsumer ?? undefined,
        suspendedByProducer: row.suspendedByProducer ?? undefined,
        purposeVersionCreatedAt: stringToDate(row.purposeVersionCreatedAt),
        hasPendingQuotaChange: row.hasPendingQuotaChange,
      }));

      const [firstRow] = rows;
      if (firstRow) {
        return createListResult(results, firstRow.totalCount);
      }

      // The window value is absent when the requested page has no rows:
      // compute the filtered count independently
      const [emptyPageCount] = await readModelDB
        .with(displayedVersion)
        .select({ totalCount: sql<number>`COUNT(*)`.mapWith(Number) })
        .from(purposeInReadmodelPurpose)
        .innerJoin(
          displayedVersion,
          eq(displayedVersion.purposeId, purposeInReadmodelPurpose.id)
        )
        .where(filters);

      return createListResult(results, emptyPageCount?.totalCount);
    },
    async getCertifiedAttributesByIds(
      attributeIds: AttributeId[]
    ): Promise<Attribute[]> {
      if (attributeIds.length === 0) {
        return [];
      }
      const res = await readModelDB
        .select()
        .from(attributeInReadmodelAttribute)
        .where(
          and(
            inArray(attributeInReadmodelAttribute.id, attributeIds),
            inArray(attributeInReadmodelAttribute.kind, [
              attributeKind.certified,
              attributeKind.certifiedDiscrete,
            ])
          )
        )
        .orderBy(
          attributeInReadmodelAttribute.name,
          attributeInReadmodelAttribute.id
        );

      return aggregateAttributeArray(res).map((attribute) => attribute.data);
    },
  };
}

export type ReadModelServiceSQL = ReturnType<typeof readModelServiceBuilderSQL>;
