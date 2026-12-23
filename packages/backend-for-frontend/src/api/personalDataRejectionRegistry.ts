import {
  attributeRegistryErrorCodes,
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

const attributeRejectionCode = personalDataRejectedCode(
  serviceName.ATTRIBUTE_REGISTRY_PROCESS,
  attributeRegistryErrorCodes
);

const attributeName: PersonalDataFieldLabel = {
  it: "Nome dell’attributo",
  en: "Attribute name",
};
const attributeDescription: PersonalDataFieldLabel = {
  it: "Descrizione dell’attributo",
  en: "Attribute description",
};
const attributeFields = {
  name: attributeName,
  description: attributeDescription,
};

// Endpoint message templates stay in the error-messages CSV.
export const personalDataRejectionRegistry: PersonalDataRejectionRegistry = {
  [attributeRejectionCode]: {
    "POST /certifiedAttributes": attributeFields,
    "POST /certifiedDiscreteAttributes": attributeFields,
    "POST /declaredAttributes": attributeFields,
    "POST /verifiedAttributes": attributeFields,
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
