import { featureFlagNotEnabled } from "pagopa-interop-models";
import { z } from "zod";

export const FeatureFlagAgreementApprovalPolicyUpdateConfig = z
  .object({
    FEATURE_FLAG_AGREEMENT_APPROVAL_POLICY_UPDATE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagAgreementApprovalPolicyUpdate:
      c.FEATURE_FLAG_AGREEMENT_APPROVAL_POLICY_UPDATE ?? false,
  }));
export type FeatureFlagAgreementApprovalPolicyUpdateConfig = z.infer<
  typeof FeatureFlagAgreementApprovalPolicyUpdateConfig
>;

export const FeatureFlagApplicationAuditStrictConfig = z
  .object({
    FEATURE_FLAG_APPLICATION_AUDIT_STRICT_STRICT: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .transform((c) => ({
    featureFlagApplicationAuditStrict:
      c.FEATURE_FLAG_APPLICATION_AUDIT_STRICT_STRICT ?? false,
  }));

export type FeatureFlagApplicationAuditStrictConfig = z.infer<
  typeof FeatureFlagApplicationAuditStrictConfig
>;

export const FeatureFlagImprovedProducerVerificationClaimsConfig = z
  .object({
    FEATURE_FLAG_IMPROVED_PRODUCER_VERIFICATION_CLAIMS: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .transform((c) => ({
    featureFlagImprovedProducerVerificationClaims:
      c.FEATURE_FLAG_IMPROVED_PRODUCER_VERIFICATION_CLAIMS ?? false,
  }));
export type FeatureFlagImprovedProducerVerificationClaimsConfig = z.infer<
  typeof FeatureFlagImprovedProducerVerificationClaimsConfig
>;

export const FeatureFlagClientAssertionStrictClaimsValidationConfig = z
  .object({
    FEATURE_FLAG_CLIENT_ASSERTION_STRICT_CLAIMS_VALIDATION: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .transform((c) => ({
    featureFlagClientAssertionStrictClaimsValidation:
      c.FEATURE_FLAG_CLIENT_ASSERTION_STRICT_CLAIMS_VALIDATION ?? false,
  }));
export type FeatureFlagClientAssertionStrictClaimsValidationConfig = z.infer<
  typeof FeatureFlagClientAssertionStrictClaimsValidationConfig
>;

export const FeatureFlagDpopClientAssertionDebuggerConfig = z
  .discriminatedUnion("FEATURE_FLAG_DPOP_CLIENT_ASSERTION_DEBUGGER", [
    z.object({
      FEATURE_FLAG_DPOP_CLIENT_ASSERTION_DEBUGGER: z.literal("true"),
      DPOP_HTU_BASE: z.string(),
      DPOP_IAT_TOLERANCE_SECONDS: z.coerce.number(),
      DPOP_DURATION_SECONDS: z.coerce.number(),
    }),
    z.object({
      FEATURE_FLAG_DPOP_CLIENT_ASSERTION_DEBUGGER: z
        .literal("false")
        .optional()
        .default("false"),
    }),
  ])
  .transform((c) =>
    c.FEATURE_FLAG_DPOP_CLIENT_ASSERTION_DEBUGGER === "true"
      ? {
          featureFlagDpopClientAssertionDebugger: true as const,
          dpopHtuBase: c.DPOP_HTU_BASE,
          dpopIatToleranceSeconds: c.DPOP_IAT_TOLERANCE_SECONDS,
          dpopDurationSeconds: c.DPOP_DURATION_SECONDS,
        }
      : { featureFlagDpopClientAssertionDebugger: false as const }
  );
export type FeatureFlagDpopClientAssertionDebuggerConfig = z.infer<
  typeof FeatureFlagDpopClientAssertionDebuggerConfig
>;

export const FeatureFlagAsyncExchangeConfig = z
  .object({
    FEATURE_FLAG_ASYNC_EXCHANGE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagAsyncExchange: c.FEATURE_FLAG_ASYNC_EXCHANGE ?? false,
  }));
export type FeatureFlagAsyncExchangeConfig = z.infer<
  typeof FeatureFlagAsyncExchangeConfig
>;

export const FeatureFlagTenantKindInRiskAnalysisConfig = z
  .object({
    FEATURE_FLAG_TENANT_KIND_IN_RISK_ANALYSIS: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagTenantKindInRiskAnalysis:
      c.FEATURE_FLAG_TENANT_KIND_IN_RISK_ANALYSIS ?? false,
  }));
export type FeatureFlagTenantKindInRiskAnalysisConfig = z.infer<
  typeof FeatureFlagTenantKindInRiskAnalysisConfig
>;

export const FeatureFlagDelegationsProcessContractBuilderConfig = z
  .object({
    FEATURE_FLAG_DELEGATIONS_CONTRACT_BUILDER: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagDelegationsContractBuilder:
      c.FEATURE_FLAG_DELEGATIONS_CONTRACT_BUILDER ?? false,
  }));
export type FeatureFlagDelegationsProcessContractBuilderConfig = z.infer<
  typeof FeatureFlagDelegationsProcessContractBuilderConfig
>;

export const FeatureFlagAgreementsProcessContractBuilderConfig = z
  .object({
    FEATURE_FLAG_AGREEMENTS_CONTRACT_BUILDER: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagAgreementsContractBuilder:
      c.FEATURE_FLAG_AGREEMENTS_CONTRACT_BUILDER ?? false,
  }));
export type FeatureFlagAgreementsProcessContractBuilderConfig = z.infer<
  typeof FeatureFlagAgreementsProcessContractBuilderConfig
>;

export const FeatureFlagPurposesProcessContractBuilderConfig = z
  .object({
    FEATURE_FLAG_PURPOSES_CONTRACT_BUILDER: z
      .enum(["true", "false"])
      .default("true")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagPurposesContractBuilder:
      c.FEATURE_FLAG_PURPOSES_CONTRACT_BUILDER ?? false,
  }));
export type FeatureFlagPurposesProcessContractBuilderConfig = z.infer<
  typeof FeatureFlagPurposesProcessContractBuilderConfig
>;

export const FeatureFlagDelegationConstraintSkipConfig = z
  .object({
    FEATURE_FLAG_DELEGATION_CONSTRAINT_SKIP: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagDelegationConstraintSkip:
      c.FEATURE_FLAG_DELEGATION_CONSTRAINT_SKIP ?? false,
  }));
export type FeatureFlagDelegationConstraintSkipConfig = z.infer<
  typeof FeatureFlagDelegationConstraintSkipConfig
>;

export const FeatureFlagUseSignedDocumentConfig = z
  .object({
    FEATURE_FLAG_USE_SIGNED_DOCUMENT: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagUseSignedDocument: c.FEATURE_FLAG_USE_SIGNED_DOCUMENT ?? false,
  }));
export type FeatureFlagUseSignedDocumentConfig = z.infer<
  typeof FeatureFlagUseSignedDocumentConfig
>;

export const FeatureFlagAttributeCertifiedDiscreteConfig = z
  .object({
    FEATURE_FLAG_ATTRIBUTE_CERTIFIED_DISCRETE: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagAttributeCertifiedDiscrete:
      c.FEATURE_FLAG_ATTRIBUTE_CERTIFIED_DISCRETE ?? false,
  }));
export type FeatureFlagAttributeCertifiedDiscreteConfig = z.infer<
  typeof FeatureFlagAttributeCertifiedDiscreteConfig
>;

export const FeatureFlagNewOperatorsConfig = z
  .object({
    FEATURE_FLAG_NEW_OPERATORS: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagNewOperators: c.FEATURE_FLAG_NEW_OPERATORS ?? false,
  }));
export type FeatureFlagNewOperatorsConfig = z.infer<
  typeof FeatureFlagNewOperatorsConfig
>;

export const FeatureFlagAooUoAttributesConfig = z
  .object({
    FEATURE_FLAG_AOO_UO_ATTRIBUTES: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagAooUoAttributes: c.FEATURE_FLAG_AOO_UO_ATTRIBUTES ?? false,
  }));
export type FeatureFlagAooUoAttributesConfig = z.infer<
  typeof FeatureFlagAooUoAttributesConfig
>;

export const FeatureFlagTenantEventsV3Config = z
  .object({
    FEATURE_FLAG_TENANT_EVENTS_V3: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagTenantEventsV3: c.FEATURE_FLAG_TENANT_EVENTS_V3 ?? false,
  }));
export type FeatureFlagTenantEventsV3Config = z.infer<
  typeof FeatureFlagTenantEventsV3Config
>;

export const FeatureFlagPersonalDataPreventionConfig = z
  .object({
    FEATURE_FLAG_PERSONAL_DATA_PREVENTION: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true"),
  })
  .transform((c) => ({
    featureFlagPersonalDataPrevention: c.FEATURE_FLAG_PERSONAL_DATA_PREVENTION,
  }));
export type FeatureFlagPersonalDataPreventionConfig = z.infer<
  typeof FeatureFlagPersonalDataPreventionConfig
>;


export const FeatureFlagProducerDashboardConfig = z
  .object({
    FEATURE_FLAG_PRODUCER_DASHBOARD: z
      .enum(["true", "false"])
      .default("false")
      .transform((value) => value === "true")
      .optional(),
  })
  .transform((c) => ({
    featureFlagProducerDashboard: c.FEATURE_FLAG_PRODUCER_DASHBOARD ?? false,
  }));
export type FeatureFlagProducerDashboardConfig = z.infer<
  typeof FeatureFlagProducerDashboardConfig
>;

type FeatureFlags = FeatureFlagAgreementApprovalPolicyUpdateConfig &
  FeatureFlagApplicationAuditStrictConfig &
  FeatureFlagImprovedProducerVerificationClaimsConfig &
  FeatureFlagClientAssertionStrictClaimsValidationConfig &
  FeatureFlagAsyncExchangeConfig &
  FeatureFlagDpopClientAssertionDebuggerConfig &
  FeatureFlagDelegationsProcessContractBuilderConfig &
  FeatureFlagAgreementsProcessContractBuilderConfig &
  FeatureFlagPurposesProcessContractBuilderConfig &
  FeatureFlagUseSignedDocumentConfig &
  FeatureFlagDelegationConstraintSkipConfig &
  FeatureFlagAttributeCertifiedDiscreteConfig &
  FeatureFlagTenantKindInRiskAnalysisConfig &
  FeatureFlagNewOperatorsConfig &
  FeatureFlagAooUoAttributesConfig &
  FeatureFlagTenantEventsV3Config &
  FeatureFlagPersonalDataPreventionConfig &
  FeatureFlagProducerDashboardConfig;

export type FeatureFlagKeys = keyof FeatureFlags & `featureFlag${string}`;

/**
 * isFeatureFlagEnabled and assertFeatureFlagEnabled check if a feature flag is enabled in the config.
 * the flags have to start with featureFlag and be exported from the featureFlagsConfig file
 * i.e. assertFeatureFlagEnabled(config, "notExistentFeatureFlag"); will raise a compile error
 */
export const isFeatureFlagEnabled = <K extends string>(
  config: Record<K, unknown>,
  featureFlagName: K & FeatureFlagKeys
): boolean => {
  const featureFlag = config[featureFlagName];

  if (featureFlag === undefined) {
    return false;
  }

  return featureFlag === true;
};
export const assertFeatureFlagEnabled = <K extends string>(
  config: Record<K, unknown>,
  featureFlagName: K & FeatureFlagKeys
): void => {
  if (!isFeatureFlagEnabled(config, featureFlagName)) {
    throw featureFlagNotEnabled(featureFlagName);
  }
};
