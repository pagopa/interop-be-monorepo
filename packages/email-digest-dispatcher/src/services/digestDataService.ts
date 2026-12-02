import { Logger } from "pagopa-interop-commons";
import {
  agreementState,
  TenantId,
  UserId,
  purposeVersionState,
  delegationState,
} from "pagopa-interop-models";

import {
  receivedAgreementsToBaseDigest,
  sentAgreementsToBaseDigest,
  eserviceTemplateToBaseDigest,
  eserviceToBaseDigest,
  verifiedAttributeToDigest,
  certifiedAttributeToDigest,
  combineAttributeDigests,
  sentPurposesToBaseDigest,
  receivedPurposesToBaseDigest,
  receivedDelegationsToDigest,
  waitingForApprovalDelegatedEservicesToDigest,
  archivingEservicesToDigest,
  receivedDelegationArchivingRequestsToDigest,
  approvedRiskAnalysisToDigest,
  rejectedRiskAnalysisToDigest,
  reviewerRiskAnalysesToDigest,
  reviewerRiskAnalysesWithEserviceLinkToDigest,
} from "../model/digestDataConverter.js";
import {
  viewAllNewUpdatedEservicesLink,
  viewAllSentAgreementsLink,
  viewAllSentPurposesLink,
  viewAllRiskAnalysisPurposesLink,
  viewAllReviewerRiskAnalysesLink,
  viewAllReceivedAgreementsLink,
  viewAllReceivedPurposesLink,
  viewAllReceivedDelegationsLink,
  viewAllAttributesLink,
  viewAllUpdatedEserviceTemplatesLink,
  viewAllArchivingProducerLink,
  notificationSettingsLink,
} from "./deeplinkBuilder.js";
import { NewEservice, ReadModelService } from "./readModelService.js";
import { SimpleCache } from "./simpleCache.js";

export type BaseDigest = {
  items: Array<{
    id?: string;
    name: string;
    producerName: string;
    link: string;
  }>;
  totalCount: number;
};

export type DelegationDigest = BaseDigest & {
  items: Array<{
    delegationKind: "erogazione" | "fruizione";
  }>;
};

export type ReceivedPurposeDigest = BaseDigest & {
  items: Array<{
    consumerName: string;
  }>;
};

export type AttributeDigest = BaseDigest & {
  items: Array<{
    attributeKind: "certified" | "verified";
    attributeKindLabel: string;
  }>;
};

export type DelegatedEserviceDigest = BaseDigest & {
  items: Array<{
    delegatedName: string;
  }>;
};

type ArchivingItem = {
  id: string;
  eserviceName: string;
  version: string;
  scope: "Descriptor" | "EService";
  isEserviceScope: boolean;
  archivableOn: string;
  link: string;
};

export type ArchivingDigest = {
  items: ArchivingItem[];
  totalCount: number;
};

export type DelegationArchivingRequestDigest = BaseDigest & {
  items: Array<{
    eserviceName: string;
    descriptorVersion: string | null;
    eserviceId: string;
    descriptorId: string | null;
  }>;
  totalCount: number;
};

export type ApprovedRiskAnalysisDigest = BaseDigest & {
  items: Array<{
    signedAt: string;
  }>;
};

export type RejectedRiskAnalysisDigest = BaseDigest & {
  items: Array<{
    rejectedAt: string;
  }>;
};

type ReviewerRiskAnalysisItem = {
  purposeTitle: string;
  purposeLink: string;
  eserviceName: string;
  eserviceLink?: string;
};

export type ReviewerRiskAnalysisDigest = {
  items: ReviewerRiskAnalysisItem[];
  totalCount: number;
};

// Built per user, unlike TenantDigestData
export type ReviewerDigestData = {
  tenantId: TenantId;
  tenantName: string;
  notificationSettingsLink: string;
  viewAllReviewerPurposesLink: string;
  riskAnalysesToApprove?: ReviewerRiskAnalysisDigest;
  riskAnalysesToFill?: ReviewerRiskAnalysisDigest;
  publishedReviewerPurposes?: ReviewerRiskAnalysisDigest;
  riskAnalysesSignedByOtherReviewer?: ReviewerRiskAnalysisDigest;
};

export type TenantDigestData = {
  tenantId: TenantId;
  tenantName: string;
  notificationSettingsLink: string;
  viewAllNewEservicesLink: string;
  viewAllUpdatedEservicesLink: string;
  viewAllSentAgreementsLink: string;
  viewAllSentPurposesLink: string;
  viewAllReceivedAgreementsLink: string;
  viewAllReceivedPurposesLink: string;
  viewAllReceivedDelegationsLink: string;
  viewAllAttributesLink: string;
  viewAllUpdatedEserviceTemplatesLink: string;
  viewAllArchivingProducerLink: string;
  viewAllRiskAnalysisPurposes: string;
  newEservices?: BaseDigest;
  updatedEservices?: BaseDigest;
  updatedEserviceTemplates?: BaseDigest;
  acceptedSentAgreements?: BaseDigest;
  rejectedSentAgreements?: BaseDigest;
  suspendedSentAgreements?: BaseDigest;
  publishedSentPurposes?: BaseDigest;
  rejectedSentPurposes?: BaseDigest;
  waitingForApprovalSentPurposes?: BaseDigest;
  waitingForApprovalReceivedAgreements?: BaseDigest;
  publishedReceivedPurposes?: ReceivedPurposeDigest;
  waitingForApprovalReceivedPurposes?: ReceivedPurposeDigest;
  waitingForApprovalReceivedDelegations?: DelegationDigest;
  waitingForApprovalDelegatedEservices?: DelegatedEserviceDigest;
  receivedAttributes?: AttributeDigest;
  revokedAttributes?: AttributeDigest;
  archivingImminentEservices?: ArchivingDigest;
  archivingInProgressEservices?: ArchivingDigest;
  archivingEserviceScopeCount?: number;
  archivingDescriptorScopeCount?: number;
  archivingConsumerImminentEservices?: ArchivingDigest;
  archivingConsumerInProgressEservices?: ArchivingDigest;
  archivingConsumerEserviceScopeCount?: number;
  archivingConsumerDescriptorScopeCount?: number;
  archivingRequests?: DelegationArchivingRequestDigest;
  approvedArchivingRequests?: DelegationArchivingRequestDigest;
  rejectedArchivingRequests?: DelegationArchivingRequestDigest;
  approvedRiskAnalysis?: ApprovedRiskAnalysisDigest;
  rejectedRiskAnalysis?: RejectedRiskAnalysisDigest;
};

// eslint-disable-next-line @typescript-eslint/explicit-function-return-type
export function digestDataServiceBuilder(
  readModelService: ReadModelService,
  logger: Logger,
  priorityProducerIds: TenantId[]
) {
  const newEservicesCache = new SimpleCache<NewEservice>(
    logger,
    "New e-services"
  );

  /**
   * Constructs a digest for new e-services (same for all users)
   * Uses in-memory cache with 3-hour TTL to avoid repeated database queries.
   */
  async function getNewEservicesDigest(
    priorityProducerIds: TenantId[],
    selfcareId: string | null
  ): Promise<BaseDigest> {
    logger.info("Building new e-services digest");

    const cachedData = newEservicesCache.get();
    if (cachedData !== null) {
      logger.info("Cache hit - using cached new e-services data");
      return eserviceToBaseDigest(cachedData, readModelService, selfcareId);
    }

    // Cache miss - fetch from database
    logger.info("Cache miss - fetching new e-services from database");
    const fetchedData =
      await readModelService.getNewEservices(priorityProducerIds);

    // Store in cache
    newEservicesCache.set(fetchedData);
    return eserviceToBaseDigest(fetchedData, readModelService, selfcareId);
  }

  return {
    async getDigestDataForTenant(
      tenantId: TenantId
    ): Promise<TenantDigestData> {
      logger.info(`Retrieving digest data for tenant ${tenantId}`);

      // Fetch all data in parallel for performance
      const [
        updatedEservices,
        updatedEserviceTemplates,
        tenantDataMap,
        sentAgreements,
        receivedAgreements,
        sentPurposes,
        receivedPurposes,
        receivedDelegations,
        verifiedAssignedAttributes,
        verifiedRevokedAttributes,
        certifiedAssignedAttributes,
        certifiedRevokedAttributes,
        waitingForApprovalDelegatedDescriptors,
        archivingInProgressEservices,
        archivingImminentEservices,
        archivingScopeCounts,
        archivingConsumerInProgressEservices,
        archivingConsumerImminentEservices,
        archivingConsumerScopeCounts,
        archivingRequests,
        approvedArchivingRequests,
        rejectedArchivingRequests,
        approvedRiskAnalysis,
        rejectedRiskAnalysis,
      ] = await Promise.all([
        readModelService.getNewVersionEservices(tenantId),
        readModelService.getNewEserviceTemplates(tenantId),
        readModelService.getTenantsByIds([tenantId]),
        readModelService.getSentAgreements(tenantId), // tenantId as consumerId
        readModelService.getReceivedAgreements(tenantId), // tenantId as producerId
        readModelService.getSentPurposes(tenantId), // tenantId as consumerId
        readModelService.getReceivedPurposes(tenantId), // tenantId as producerId
        readModelService.getReceivedDelegations(tenantId), // tenantId as delegateId
        readModelService.getVerifiedAssignedAttributes(tenantId),
        readModelService.getVerifiedRevokedAttributes(tenantId),
        readModelService.getCertifiedAssignedAttributes(tenantId),
        readModelService.getCertifiedRevokedAttributes(tenantId),
        readModelService.getWaitingForApprovalDelegatedDescriptors(tenantId), // tenantId as delegatorId
        readModelService.getArchivingInProgressEservices(tenantId), // tenantId as producerId
        readModelService.getArchivingImminentEservices(tenantId), // tenantId as producerId
        readModelService.getArchivingScopeCounts(tenantId), // tenantId as producerId
        readModelService.getConsumerArchivingInProgressEservices(tenantId), // tenantId as consumerId
        readModelService.getConsumerArchivingImminentEservices(tenantId), // tenantId as consumerId
        readModelService.getConsumerArchivingScopeCounts(tenantId), // tenantId as consumerId
        readModelService.getReceivedDelegationArchivingRequests(tenantId),
        readModelService.getApprovedDelegationArchivingRequests(tenantId),
        readModelService.getRejectedDelegationArchivingRequests(tenantId),
        readModelService.getApprovedRiskAnalysis(tenantId),
        readModelService.getRejectedRiskAnalysis(tenantId),
      ]);

      const tenantData = tenantDataMap.get(tenantId);
      const tenantName = tenantData?.name ?? "Tenant Name Placeholder";
      const selfcareId = tenantData?.selfcareId ?? null;

      // Fetch new e-services with selfcareId (needs to be after we have selfcareId)
      const newEservices = await getNewEservicesDigest(
        priorityProducerIds,
        selfcareId
      );

      const [
        archivingRequestsDigest,
        approvedArchivingRequestsDigest,
        rejectedArchivingRequestsDigest,
      ] = await Promise.all([
        receivedDelegationArchivingRequestsToDigest(
          archivingRequests,
          readModelService,
          selfcareId
        ),
        receivedDelegationArchivingRequestsToDigest(
          approvedArchivingRequests,
          readModelService,
          selfcareId
        ),
        receivedDelegationArchivingRequestsToDigest(
          rejectedArchivingRequests,
          readModelService,
          selfcareId
        ),
      ]);

      return {
        tenantId,
        tenantName,
        notificationSettingsLink: notificationSettingsLink(selfcareId),
        viewAllNewEservicesLink: viewAllNewUpdatedEservicesLink(selfcareId),
        viewAllUpdatedEservicesLink: viewAllNewUpdatedEservicesLink(selfcareId),
        viewAllSentAgreementsLink: viewAllSentAgreementsLink(selfcareId),
        viewAllSentPurposesLink: viewAllSentPurposesLink(selfcareId),
        viewAllReceivedAgreementsLink:
          viewAllReceivedAgreementsLink(selfcareId),
        viewAllReceivedPurposesLink: viewAllReceivedPurposesLink(selfcareId),
        viewAllReceivedDelegationsLink:
          viewAllReceivedDelegationsLink(selfcareId),
        viewAllAttributesLink: viewAllAttributesLink(selfcareId),
        viewAllUpdatedEserviceTemplatesLink:
          viewAllUpdatedEserviceTemplatesLink(selfcareId),
        viewAllArchivingProducerLink: viewAllArchivingProducerLink(selfcareId),
        newEservices,
        viewAllRiskAnalysisPurposes:
          viewAllRiskAnalysisPurposesLink(selfcareId),
        updatedEservices: await eserviceToBaseDigest(
          updatedEservices,
          readModelService,
          selfcareId
        ),
        updatedEserviceTemplates: await eserviceTemplateToBaseDigest(
          updatedEserviceTemplates,
          readModelService,
          selfcareId
        ),
        acceptedSentAgreements: await sentAgreementsToBaseDigest(
          sentAgreements,
          agreementState.active,
          readModelService,
          selfcareId
        ),
        rejectedSentAgreements: await sentAgreementsToBaseDigest(
          sentAgreements,
          agreementState.rejected,
          readModelService,
          selfcareId
        ),
        suspendedSentAgreements: await sentAgreementsToBaseDigest(
          sentAgreements,
          agreementState.suspended,
          readModelService,
          selfcareId
        ),
        publishedSentPurposes: sentPurposesToBaseDigest(
          sentPurposes,
          purposeVersionState.active,
          selfcareId
        ),
        rejectedSentPurposes: sentPurposesToBaseDigest(
          sentPurposes,
          purposeVersionState.rejected,
          selfcareId
        ),
        waitingForApprovalSentPurposes: sentPurposesToBaseDigest(
          sentPurposes,
          purposeVersionState.waitingForApproval,
          selfcareId
        ),
        waitingForApprovalReceivedAgreements:
          await receivedAgreementsToBaseDigest(
            receivedAgreements,
            readModelService,
            selfcareId
          ),
        publishedReceivedPurposes: receivedPurposesToBaseDigest(
          receivedPurposes,
          purposeVersionState.active,
          selfcareId
        ),
        waitingForApprovalReceivedPurposes: receivedPurposesToBaseDigest(
          receivedPurposes,
          purposeVersionState.waitingForApproval,
          selfcareId
        ),
        waitingForApprovalReceivedDelegations:
          await receivedDelegationsToDigest(
            receivedDelegations,
            delegationState.waitingForApproval,
            readModelService,
            selfcareId
          ),
        waitingForApprovalDelegatedEservices:
          await waitingForApprovalDelegatedEservicesToDigest(
            waitingForApprovalDelegatedDescriptors,
            selfcareId
          ),
        receivedAttributes: combineAttributeDigests(
          await verifiedAttributeToDigest(
            verifiedAssignedAttributes,
            readModelService,
            selfcareId
          ),
          certifiedAttributeToDigest(certifiedAssignedAttributes, selfcareId)
        ),
        revokedAttributes: combineAttributeDigests(
          await verifiedAttributeToDigest(
            verifiedRevokedAttributes,
            readModelService,
            selfcareId
          ),
          certifiedAttributeToDigest(certifiedRevokedAttributes, selfcareId)
        ),
        archivingInProgressEservices: archivingEservicesToDigest(
          archivingInProgressEservices,
          selfcareId
        ),
        archivingImminentEservices: archivingEservicesToDigest(
          archivingImminentEservices,
          selfcareId
        ),
        archivingEserviceScopeCount: archivingScopeCounts.eserviceScopeCount,
        archivingDescriptorScopeCount:
          archivingScopeCounts.descriptorScopeCount,
        archivingConsumerInProgressEservices: archivingEservicesToDigest(
          archivingConsumerInProgressEservices,
          selfcareId
        ),
        archivingConsumerImminentEservices: archivingEservicesToDigest(
          archivingConsumerImminentEservices,
          selfcareId
        ),
        archivingConsumerEserviceScopeCount:
          archivingConsumerScopeCounts.eserviceScopeCount,
        archivingConsumerDescriptorScopeCount:
          archivingConsumerScopeCounts.descriptorScopeCount,
        archivingRequests: archivingRequestsDigest,
        approvedArchivingRequests: approvedArchivingRequestsDigest,
        rejectedArchivingRequests: rejectedArchivingRequestsDigest,
        approvedRiskAnalysis: await approvedRiskAnalysisToDigest(
          approvedRiskAnalysis,
          selfcareId
        ),
        rejectedRiskAnalysis: await rejectedRiskAnalysisToDigest(
          rejectedRiskAnalysis,
          selfcareId
        ),
      };
    },

    async getReviewerDigestData(
      tenantId: TenantId,
      reviewerId: UserId
    ): Promise<ReviewerDigestData> {
      logger.info(
        `Retrieving reviewer digest data for user ${reviewerId} of tenant ${tenantId}`
      );

      const [
        tenantDataMap,
        riskAnalysesToApproveRows,
        riskAnalysesToFillRows,
        publishedReviewerPurposesRows,
        riskAnalysesSignedByOtherReviewerRows,
      ] = await Promise.all([
        readModelService.getTenantsByIds([tenantId]),
        readModelService.getReviewerRiskAnalysesToApprove(tenantId, reviewerId),
        readModelService.getReviewerRiskAnalysesToFill(tenantId, reviewerId),
        readModelService.getReviewerPublishedPurposes(tenantId, reviewerId),
        readModelService.getReviewerRiskAnalysesSignedByOthers(
          tenantId,
          reviewerId
        ),
      ]);

      const tenantData = tenantDataMap.get(tenantId);
      const selfcareId = tenantData?.selfcareId ?? null;

      return {
        tenantId,
        tenantName: tenantData?.name ?? "Tenant Name Placeholder",
        notificationSettingsLink: notificationSettingsLink(selfcareId),
        viewAllReviewerPurposesLink:
          viewAllReviewerRiskAnalysesLink(selfcareId),
        riskAnalysesToApprove:
          await reviewerRiskAnalysesWithEserviceLinkToDigest(
            riskAnalysesToApproveRows,
            selfcareId,
            "approval",
            readModelService
          ),
        riskAnalysesToFill: reviewerRiskAnalysesToDigest(
          riskAnalysesToFillRows,
          selfcareId,
          "infoCompile"
        ),
        publishedReviewerPurposes: reviewerRiskAnalysesToDigest(
          publishedReviewerPurposesRows,
          selfcareId,
          "details"
        ),
        riskAnalysesSignedByOtherReviewer: reviewerRiskAnalysesToDigest(
          riskAnalysesSignedByOtherReviewerRows,
          selfcareId,
          "details"
        ),
      };
    },

    hasReviewerDigestContent(data: ReviewerDigestData): boolean {
      return Boolean(
        data.riskAnalysesToApprove?.totalCount ||
        data.riskAnalysesToFill?.totalCount ||
        data.publishedReviewerPurposes?.totalCount ||
        data.riskAnalysesSignedByOtherReviewer?.totalCount
      );
    },

    hasDigestContent(data: TenantDigestData): boolean {
      return !!(
        data.newEservices?.totalCount ||
        data.updatedEservices?.totalCount ||
        data.updatedEserviceTemplates?.totalCount ||
        data.acceptedSentAgreements?.totalCount ||
        data.rejectedSentAgreements?.totalCount ||
        data.suspendedSentAgreements?.totalCount ||
        data.publishedSentPurposes?.totalCount ||
        data.rejectedSentPurposes?.totalCount ||
        data.waitingForApprovalSentPurposes?.totalCount ||
        data.waitingForApprovalReceivedAgreements?.totalCount ||
        data.publishedReceivedPurposes?.totalCount ||
        data.waitingForApprovalReceivedPurposes?.totalCount ||
        data.waitingForApprovalReceivedDelegations?.totalCount ||
        data.waitingForApprovalDelegatedEservices?.totalCount ||
        data.receivedAttributes?.totalCount ||
        data.revokedAttributes?.totalCount ||
        data.archivingInProgressEservices?.totalCount ||
        data.archivingImminentEservices?.totalCount ||
        data.archivingConsumerInProgressEservices?.totalCount ||
        data.archivingConsumerImminentEservices?.totalCount ||
        data.archivingRequests?.totalCount ||
        data.approvedArchivingRequests?.totalCount ||
        data.rejectedArchivingRequests?.totalCount ||
        data.approvedRiskAnalysis?.totalCount ||
        data.rejectedRiskAnalysis?.totalCount ||
        data.archivingConsumerImminentEservices?.totalCount
      );
    },
  };
}
