import {
  authorizationErrorCodes,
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

const authorizationRejectionCode = personalDataRejectedCode(
  serviceName.AUTHORIZATION_PROCESS,
  authorizationErrorCodes
);

const clientFields: PersonalDataFieldLabels = {
  name: { it: "Nome del client", en: "Client name" },
  description: { it: "Descrizione del client", en: "Client description" },
};

const producerKeychainFields: PersonalDataFieldLabels = {
  name: { it: "Nome del portachiavi", en: "Keychain name" },
  description: {
    it: "Descrizione del portachiavi",
    en: "Keychain description",
  },
};

const keyFields: PersonalDataFieldLabels = {
  name: { it: "Nome della chiave", en: "Key name" },
};

// Endpoint message templates stay in the error-messages CSV.
export const personalDataRejectionRegistry: PersonalDataRejectionRegistry = {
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
  [authorizationRejectionCode]: {
    "POST /clientsConsumer": clientFields,
    "POST /clientsApi": clientFields,
    "PATCH /clients/:clientId": clientFields,
    "POST /producerKeychains": producerKeychainFields,
    "PATCH /producerKeychains/:producerKeychainId": producerKeychainFields,
    "POST /clients/:clientId/keys": keyFields,
    "POST /producerKeychains/:producerKeychainId/keys": keyFields,
  },
};
