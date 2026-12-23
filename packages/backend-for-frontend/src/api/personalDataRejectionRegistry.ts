import {
  agreementErrorCodes,
  catalogErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import { serviceName } from "pagopa-interop-models";

type PersonalDataFieldLabel = Readonly<Record<"it" | "en", string>>;

// fieldId sent by the process -> user-facing field label.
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

const agreementRejectionCode = personalDataRejectedCode(
  serviceName.AGREEMENT_PROCESS,
  agreementErrorCodes
);

const agreementConsumerNotes: PersonalDataFieldLabel = {
  it: "Messaggio per l’erogatore",
  en: "Message for the producer",
};
const agreementRejectionReason: PersonalDataFieldLabel = {
  it: "Motivazione del rifiuto",
  en: "Rejection reason",
};
const agreementDocumentName: PersonalDataFieldLabel = {
  it: "Nome documento",
  en: "Document name",
};
const agreementDocumentFileName: PersonalDataFieldLabel = {
  it: "Nome del file",
  en: "File name",
};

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

// Endpoint message templates stay in the error-messages CSV.
export const personalDataRejectionRegistry: PersonalDataRejectionRegistry = {
  [agreementRejectionCode]: {
    "POST /agreements/:agreementId/submit": {
      consumerNotes: agreementConsumerNotes,
    },
    "POST /agreements/:agreementId/update": {
      consumerNotes: agreementConsumerNotes,
    },
    "POST /agreements/:agreementId/reject": {
      reason: agreementRejectionReason,
    },
    "POST /agreements/:agreementId/consumer-documents": {
      prettyName: agreementDocumentName,
      name: agreementDocumentFileName,
    },
  },
  [catalogRejectionCode]: {
    "POST /eservices": { name: eserviceName, description: eserviceDescription },
    "PUT /eservices/:eServiceId": {
      name: eserviceName,
      description: eserviceDescription,
    },
    "PATCH /eservices/:eServiceId": {
      name: eserviceName,
      description: eserviceDescription,
    },
    "POST /import/eservices": {
      name: eserviceName,
      description: eserviceDescription,
    },
    "POST /eservices/:eServiceId/name/update": { name: eserviceName },
    "POST /eservices/:eServiceId/description/update": {
      description: eserviceDescription,
    },
  },
};
