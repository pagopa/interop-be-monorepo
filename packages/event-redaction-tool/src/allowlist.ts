/**
 * Free-text fields subject to replacement (ANALISI-006, "Campi soggetti a
 * sostituzione"), keyed by qualified protobuf path `<typeName>.<field name>`.
 *
 * The search covers every string of a payload, but only these fields are
 * rewritten: the same field name can mean different things in different
 * messages (e.g. `name` of a document is the original file name and is
 * excluded, while `name` of an e-service is free text). Identifiers, enums,
 * dates, document `name`/`path`/`checksum`/`contentType`, key
 * `encodedPem`/`kid`, `audience`, `serverUrls`, `contactUrl`,
 * `termsAndConditionsUrl` and IPA/Selfcare data are excluded on purpose.
 *
 * Messages shared across domains (e.g. e-service documents and risk
 * analysis inside e-service templates) are listed once, under the package
 * that defines them.
 */
const eserviceV1 = [
  "eservice.EServiceV1.name",
  "eservice.EServiceV1.description",
  "eservice.EServiceDescriptorV1.description",
  "eservice.EServiceDocumentV1.prettyName",
  "eservice.EServiceRiskAnalysisV1.name",
  "eservice.EServiceRiskAnalysisSingleAnswerV1.value",
  "eservice.EServiceRiskAnalysisMultiAnswerV1.values",
];

const eserviceV2 = [
  "eservice.v2.EServiceV2.name",
  "eservice.v2.EServiceV2.description",
  "eservice.v2.EServiceV2.instanceLabel",
  "eservice.v2.EServiceV2.archivingReason",
  "eservice.v2.EServiceDescriptorV2.description",
  "eservice.v2.EServiceDescriptorV2.serverUrlsDescriptions",
  "eservice.v2.DescriptorRejectionReasonV2.rejectionReason",
  "eservice.v2.DelegatedDescriptorArchivingRequestV2.rejectionReason",
  "eservice.v2.DelegatedEServiceArchivingRequestV2.rejectionReason",
  "eservice.v2.DelegatedEServiceArchivingRequestV2.archivingReason",
  "eservice.v2.EServiceRiskAnalysisV2.name",
  "eservice.v2.EServiceRiskAnalysisSingleAnswerV2.value",
  "eservice.v2.EServiceRiskAnalysisMultiAnswerV2.values",
  "eservice.v2.TemplateInstanceInterfaceMetadataV2.contactName",
  "eservice.v2.TemplateInstanceInterfaceMetadataV2.contactEmail",
  "eservice.v2.EServiceDocumentV2.prettyName",
  "eservice.v2.EServiceNameUpdatedV2.oldName",
  "eservice.v2.EServiceNameUpdatedByTemplateUpdateV2.oldName",
  "eservice.v2.MaintenanceEServicePersonalDataFlagResetV2.reason",
];

const agreement = [
  "agreement.AgreementV1.consumerNotes",
  "agreement.AgreementV1.rejectionReason",
  "agreement.AgreementDocumentV1.prettyName",
  "agreement.v2.AgreementV2.consumerNotes",
  "agreement.v2.AgreementV2.rejectionReason",
  "agreement.v2.AgreementDocumentV2.prettyName",
  "agreement.v2.AgreementSignedContractV2.prettyName",
];

// Purpose version documents have no prettyName, neither in V1 nor in V2.
const purpose = [
  "purpose.PurposeV1.title",
  "purpose.PurposeV1.description",
  "purpose.PurposeV1.freeOfChargeReason",
  "purpose.PurposeVersionV1.rejectionReason",
  "purpose.RiskAnalysisSingleAnswerV1.value",
  "purpose.RiskAnalysisMultiAnswerV1.values",
  "purpose.v2.PurposeV2.title",
  "purpose.v2.PurposeV2.description",
  "purpose.v2.PurposeV2.freeOfChargeReason",
  "purpose.v2.PurposeVersionV2.rejectionReason",
  "purpose.v2.ReviewerWorkflowV2.rejectionReason",
  "purpose.v2.RiskAnalysisSingleAnswerV2.value",
  "purpose.v2.RiskAnalysisMultiAnswerV2.values",
];

const authorization = [
  "authorization.ClientV1.name",
  "authorization.ClientV1.description",
  "authorization.KeyV1.name",
  "authorization.v2.ClientV2.name",
  "authorization.v2.ClientV2.description",
  "authorization.v2.ProducerKeychainV2.name",
  "authorization.v2.ProducerKeychainV2.description",
  "authorization.v2.KeyV2.name",
];

const attribute = [
  "attribute.AttributeV1.name",
  "attribute.AttributeV1.description",
];

const delegation = [
  "delegation.v2.DelegationV2.rejectionReason",
  "delegation.v2.DelegationContractDocumentV2.prettyName",
  "delegation.v2.DelegationSignedContractDocumentV2.prettyName",
];

// Documents, interfaces and risk analysis forms reuse the e-service messages.
const eserviceTemplate = [
  "eservice.template.v2.EServiceTemplateV2.name",
  "eservice.template.v2.EServiceTemplateV2.intendedTarget",
  "eservice.template.v2.EServiceTemplateV2.description",
  "eservice.template.v2.EServiceTemplateVersionV2.description",
  "eservice.template.v2.EServiceTemplateRiskAnalysisV2.name",
  "eservice.template.v2.EServiceTemplateNameUpdatedV2.oldName",
];

const purposeTemplate = [
  "purpose.template.v2.PurposeTemplateV2.targetDescription",
  "purpose.template.v2.PurposeTemplateV2.purposeTitle",
  "purpose.template.v2.PurposeTemplateV2.purposeDescription",
  "purpose.template.v2.PurposeTemplateV2.purposeFreeOfChargeReason",
  "purpose.template.v2.RiskAnalysisTemplateAnswerAnnotationV2.text",
  "purpose.template.v2.RiskAnalysisTemplateAnswerAnnotationDocumentV2.prettyName",
  "purpose.template.v2.RiskAnalysisTemplateDocumentV2.prettyName",
  "purpose.template.v2.RiskAnalysisTemplateSignedDocumentV2.prettyName",
  // Risk analysis answers: value(s) and suggested values, never the key.
  "purpose.template.v2.RiskAnalysisTemplateSingleAnswerV2.value",
  "purpose.template.v2.RiskAnalysisTemplateSingleAnswerV2.suggestedValues",
  "purpose.template.v2.RiskAnalysisTemplateMultiAnswerV2.values",
];

export const replaceableFields: ReadonlySet<string> = new Set([
  ...eserviceV1,
  ...eserviceV2,
  ...agreement,
  ...purpose,
  ...authorization,
  ...attribute,
  ...delegation,
  ...eserviceTemplate,
  ...purposeTemplate,
]);

export const isReplaceable = (typeName: string, fieldName: string): boolean =>
  replaceableFields.has(`${typeName}.${fieldName}`);
