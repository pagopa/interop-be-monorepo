import {
  catalogErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import { serviceName } from "pagopa-interop-models";

type PersonalDataFieldLabel = Readonly<Record<"it" | "en", string>>;

// fieldId sent by the process -> user-facing field label.
// A key ending in ".*" matches every fieldId with that prefix.
// Field order is the order used when no field-specific metadata is usable.
export type PersonalDataFieldLabels = Readonly<
  Record<string, PersonalDataFieldLabel>
>;

// Full Problem error code of a process that rejects personal data -> BFF
// endpoint -> field labels. Labels depend on both, so two processes can label
// the same fieldId differently, and only the registered pairs need a message.
export type PersonalDataRejectionRegistry = Readonly<
  Record<string, Readonly<Record<string, PersonalDataFieldLabels | undefined>>>
>;

const catalogRejectionCode = personalDataRejectedCode(
  serviceName.CATALOG_PROCESS,
  catalogErrorCodes
);

const eserviceName: PersonalDataFieldLabel = {
  it: "Nome dell’e-service",
  en: "E-service name",
};
const eserviceDescription: PersonalDataFieldLabel = {
  it: "Descrizione dell’e-service",
  en: "E-service description",
};
const descriptorDescription: PersonalDataFieldLabel = {
  it: "Descrizione della versione",
  en: "Version description",
};
const riskAnalysisName: PersonalDataFieldLabel = {
  it: "Nome dell’analisi del rischio",
  en: "Risk analysis name",
};
const riskAnalysisAnswers: PersonalDataFieldLabel = {
  it: "Risposte dell’analisi del rischio",
  en: "Risk analysis answers",
};
const archivingReason: PersonalDataFieldLabel = {
  it: "Motivazione dell’archiviazione",
  en: "Archiving reason",
};
const rejectionReason: PersonalDataFieldLabel = {
  it: "Motivazione del rifiuto",
  en: "Rejection reason",
};
const instanceLabel: PersonalDataFieldLabel = {
  it: "Etichetta dell’istanza",
  en: "Instance label",
};
const documentName: PersonalDataFieldLabel = {
  it: "Nome documento",
  en: "Document name",
};
const documentFileName: PersonalDataFieldLabel = {
  it: "Nome del file",
  en: "File name",
};

const riskAnalysisFields = {
  name: riskAnalysisName,
  "riskAnalysisForm.answers.*": riskAnalysisAnswers,
};

// Endpoint message templates stay in the error-messages CSV.
export const personalDataRejectionRegistry: PersonalDataRejectionRegistry = {
  [catalogRejectionCode]: {
    "POST /eservices": {
      name: eserviceName,
      description: eserviceDescription,
      "descriptor.description": descriptorDescription,
    },
    "PUT /eservices/:eServiceId": {
      name: eserviceName,
      description: eserviceDescription,
    },
    "PATCH /eservices/:eServiceId": {
      name: eserviceName,
      description: eserviceDescription,
    },
    // The import prefixes the fieldIds of the risk analyses (see
    // prefixPersonalDataFieldIds), which reuse "name".
    "POST /import/eservices": {
      name: eserviceName,
      description: eserviceDescription,
      "descriptor.description": descriptorDescription,
      "riskAnalysis.name": riskAnalysisName,
      "riskAnalysis.riskAnalysisForm.answers.*": riskAnalysisAnswers,
      prettyName: documentName,
      fileName: documentFileName,
    },
    "POST /eservices/:eServiceId/name/update": { name: eserviceName },
    "POST /eservices/:eServiceId/description/update": {
      description: eserviceDescription,
    },
    "POST /eservices/:eServiceId/descriptors": {
      description: descriptorDescription,
    },
    "PUT /eservices/:eServiceId/descriptors/:descriptorId": {
      description: descriptorDescription,
    },
    "POST /eservices/:eServiceId/descriptors/:descriptorId/documents": {
      prettyName: documentName,
      fileName: documentFileName,
    },
    "POST /eservices/:eServiceId/descriptors/:descriptorId/documents/:documentId/update":
      { prettyName: documentName },
    "POST /eservices/:eServiceId/riskAnalysis": riskAnalysisFields,
    "POST /eservices/:eServiceId/riskAnalysis/:riskAnalysisId":
      riskAnalysisFields,
    "POST /eservices/:eServiceId/scheduleArchive": { archivingReason },
    "POST /eservices/:eServiceId/submitDelegatedArchiving": { archivingReason },
    "POST /eservices/:eServiceId/rejectDelegatedArchiving": { rejectionReason },
    "POST /eservices/:eServiceId/descriptors/:descriptorId/rejectDelegatedArchiving":
      { rejectionReason },
    "POST /eservices/:eServiceId/descriptors/:descriptorId/reject": {
      rejectionReason,
    },
    "POST /templates/:templateId/eservices": { instanceLabel },
    "POST /templates/eservices/:eServiceId": { instanceLabel },
    "POST /templates/eservices/:eServiceId/instanceLabel/update": {
      instanceLabel,
    },
  },
};
