import {
  catalogErrorCodes,
  personalDataRejectedCode,
} from "pagopa-interop-commons";
import { serviceName } from "pagopa-interop-models";

export type PersonalDataFieldLabel = Readonly<Record<"it" | "en", string>>;

export type PersonalDataRejectionRegistry = {
  // Full Problem error codes of the processes that reject personal data.
  rejectionCodes: ReadonlySet<string>;
  // BFF endpoint -> fieldId sent by the process -> user-facing field label.
  // Field order is the order used when no field-specific metadata is usable.
  fieldsByEndpoint: Readonly<
    Record<string, Readonly<Record<string, PersonalDataFieldLabel>> | undefined>
  >;
};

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
  rejectionCodes: new Set([
    personalDataRejectedCode(serviceName.CATALOG_PROCESS, catalogErrorCodes),
  ]),
  fieldsByEndpoint: {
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
