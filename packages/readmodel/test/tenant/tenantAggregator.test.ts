/* eslint-disable @typescript-eslint/explicit-function-return-type */
import {
  getMockCertifiedDiscreteTenantAttribute,
  getMockCertifiedTenantAttribute,
  getMockDeclaredTenantAttribute,
  getMockTenant,
  getMockTenantMail,
  getMockTenantRemoteId,
  getMockVerifiedTenantAttribute,
} from "pagopa-interop-commons-test";
import {
  CertifiedDiscreteTenantAttribute,
  CertifiedTenantAttribute,
  ContactId,
  DeclaredTenantAttribute,
  DelegationId,
  ExternalId,
  generateId,
  Tenant,
  TenantId,
  TenantFeatureCertifier,
  TenantFeatureDelegatedConsumer,
  TenantFeatureDelegatedProducer,
  tenantFeatureType,
  tenantKind,
  TenantMail,
  TenantRemoteId,
  TenantRevoker,
  tenantUnitType,
  TenantVerifier,
  VerifiedTenantAttribute,
} from "pagopa-interop-models";
import { describe, it, expect } from "vitest";

import { aggregateTenant } from "../../src/tenant/aggregators.js";
import { splitTenantIntoObjectsSQL } from "../../src/tenant/splitters.js";

describe("Tenant aggregators", () => {
  it("should convert Tenant SQL objects item into a Tenant", () => {
    const tenantMail: TenantMail = {
      ...getMockTenantMail(),
      description: "mail description",
    };
    const tenantCertifiedAttribute: CertifiedTenantAttribute = {
      ...getMockCertifiedTenantAttribute(),
      assignmentTimestamp: new Date(),
      revocationTimestamp: new Date(),
    };
    const delegationId = generateId<DelegationId>();
    const tenantDeclaredAttribute: DeclaredTenantAttribute = {
      ...getMockDeclaredTenantAttribute(),
      assignmentTimestamp: new Date(),
      revocationTimestamp: new Date(),
      delegationId,
    };

    const tenantVerifier: TenantVerifier = {
      id: generateId(),
      verificationDate: new Date(),
      expirationDate: new Date(),
      extensionDate: new Date(),
      delegationId,
    };
    const tenantRevoker: TenantRevoker = {
      id: generateId(),
      verificationDate: new Date(),
      revocationDate: new Date(),
      expirationDate: new Date(),
      extensionDate: new Date(),
      delegationId,
    };

    const tenantVerifiedAttribute: VerifiedTenantAttribute = {
      ...getMockVerifiedTenantAttribute(),
      verifiedBy: [tenantVerifier],
      revokedBy: [tenantRevoker],
      assignmentTimestamp: new Date(),
    };

    const tenantCertifiedDiscreteAttribute: CertifiedDiscreteTenantAttribute = {
      ...getMockCertifiedDiscreteTenantAttribute(),
      assignmentTimestamp: new Date(),
      revocationTimestamp: new Date(),
      discreteValue: 1234,
    };

    const tenantRemoteId: TenantRemoteId = {
      ...getMockTenantRemoteId(),
      origin: "ISTAT",
      value: "codice-001",
    };

    const tenantFeatureCertifier: TenantFeatureCertifier = {
      type: tenantFeatureType.persistentCertifier,
      certifierId: generateId(),
    };

    const TenantFeatureDelegatedConsumer: TenantFeatureDelegatedConsumer = {
      type: tenantFeatureType.delegatedConsumer,
      availabilityTimestamp: new Date(),
    };

    const TenantFeatureDelegatedProducer: TenantFeatureDelegatedProducer = {
      type: tenantFeatureType.delegatedProducer,
      availabilityTimestamp: new Date(),
    };

    const selfcareId = generateId();

    const externalId: ExternalId = {
      origin: "IPA",
      value: generateId(),
    };
    const tenant: Tenant = {
      ...getMockTenant(),
      selfcareId,
      kind: tenantKind.PA,
      subUnitType: tenantUnitType.AOO,
      selfcareInstitutionType: "SCP",
      externalId,
      updatedAt: new Date(),
      mails: [tenantMail],
      contactId: generateId<ContactId>(),
      attributes: [
        tenantCertifiedAttribute,
        tenantCertifiedDiscreteAttribute,
        tenantDeclaredAttribute,
        tenantVerifiedAttribute,
      ],
      features: [
        tenantFeatureCertifier,
        TenantFeatureDelegatedConsumer,
        TenantFeatureDelegatedProducer,
      ],
      remoteIds: [tenantRemoteId],
      parentTenantId: generateId<TenantId>(),
      rootTenantId: generateId<TenantId>(),
    };

    const {
      tenantSQL,
      mailsSQL,
      certifiedAttributesSQL,
      declaredAttributesSQL,
      verifiedAttributesSQL,
      verifiedAttributeVerifiersSQL,
      verifiedAttributeRevokersSQL,
      featuresSQL,
      certifiedDiscreteAttributesSQL,
      remoteIdsSQL,
    } = splitTenantIntoObjectsSQL(tenant, 1);

    const aggregatedTenant = aggregateTenant({
      tenantSQL,
      mailsSQL,
      certifiedAttributesSQL,
      declaredAttributesSQL,
      verifiedAttributesSQL,
      verifiedAttributeVerifiersSQL,
      verifiedAttributeRevokersSQL,
      featuresSQL,
      certifiedDiscreteAttributesSQL,
      remoteIdsSQL,
    });

    expect(aggregatedTenant).toStrictEqual({
      data: tenant,
      metadata: { version: 1 },
    });
  });
  it("should convert Tenant SQL objects with null values into a Tenant without these props", () => {
    const tenantMail: TenantMail = {
      ...getMockTenantMail(),
    };
    const tenantCertifiedAttribute: CertifiedTenantAttribute = {
      ...getMockCertifiedTenantAttribute(),
      assignmentTimestamp: new Date(),
    };
    const delegationId = generateId<DelegationId>();
    const tenantDeclaredAttribute: DeclaredTenantAttribute = {
      ...getMockDeclaredTenantAttribute(),
      assignmentTimestamp: new Date(),
      delegationId,
    };

    const tenantVerifier: TenantVerifier = {
      id: generateId(),
      verificationDate: new Date(),
      delegationId,
    };
    const tenantRevoker: TenantRevoker = {
      id: generateId(),
      verificationDate: new Date(),
      revocationDate: new Date(),
      delegationId,
    };

    const tenantVerifiedAttribute: VerifiedTenantAttribute = {
      ...getMockVerifiedTenantAttribute(),
      verifiedBy: [tenantVerifier],
      revokedBy: [tenantRevoker],
      assignmentTimestamp: new Date(),
    };

    const tenantFeatureCertifier: TenantFeatureCertifier = {
      type: tenantFeatureType.persistentCertifier,
      certifierId: generateId(),
    };

    const TenantFeatureDelegatedConsumer: TenantFeatureDelegatedConsumer = {
      type: tenantFeatureType.delegatedConsumer,
      availabilityTimestamp: new Date(),
    };

    const TenantFeatureDelegatedProducer: TenantFeatureDelegatedProducer = {
      type: tenantFeatureType.delegatedProducer,
      availabilityTimestamp: new Date(),
    };

    const selfcareId = generateId();

    const externalId: ExternalId = {
      origin: "IPA",
      value: generateId(),
    };
    const tenant: Tenant = {
      ...getMockTenant(),
      selfcareId,
      externalId,
      selfcareInstitutionType: "SCP",
      mails: [tenantMail],
      attributes: [
        tenantCertifiedAttribute,
        tenantDeclaredAttribute,
        tenantVerifiedAttribute,
      ],
      features: [
        tenantFeatureCertifier,
        TenantFeatureDelegatedConsumer,
        TenantFeatureDelegatedProducer,
      ],
    };

    const {
      tenantSQL,
      mailsSQL,
      certifiedAttributesSQL,
      declaredAttributesSQL,
      verifiedAttributesSQL,
      verifiedAttributeVerifiersSQL,
      verifiedAttributeRevokersSQL,
      featuresSQL,
      certifiedDiscreteAttributesSQL,
      remoteIdsSQL,
    } = splitTenantIntoObjectsSQL(tenant, 1);

    const aggregatedTenant = aggregateTenant({
      tenantSQL,
      mailsSQL,
      certifiedAttributesSQL,
      declaredAttributesSQL,
      verifiedAttributesSQL,
      verifiedAttributeVerifiersSQL,
      verifiedAttributeRevokersSQL,
      featuresSQL,
      certifiedDiscreteAttributesSQL,
      remoteIdsSQL,
    });

    expect(aggregatedTenant).toStrictEqual({
      data: tenant,
      metadata: { version: 1 },
    });
  });
});
