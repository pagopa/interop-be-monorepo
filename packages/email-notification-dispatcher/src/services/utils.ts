import {
  Attribute,
  EService,
  EServiceId,
  Tenant,
  TenantId,
} from "pagopa-interop-models";
import {
  tenantNotFound,
  eserviceNotFound,
} from "pagopa-interop-notification-commons";
import { match, P } from "ts-pattern";

import {
  ANAC_ORIGIN_NAME,
  IPA_ORIGIN_NAME,
  ISTAT_ORIGIN_NAME,
  IVASS_ORIGIN_NAME,
  SELFCARE_ORIGIN_NAME,
} from "../config/constants.js";
import { ReadModelServiceSQL } from "./readModelServiceSQL.js";

export const getAttributeSourceName = (
  attribute: Pick<Attribute, "origin">,
  originalName: string
): string =>
  match(attribute)
    .with({ origin: SELFCARE_ORIGIN_NAME }, () => "Registro Imprese")
    .with(
      {
        origin: P.union(
          IPA_ORIGIN_NAME,
          ANAC_ORIGIN_NAME,
          IVASS_ORIGIN_NAME,
          ISTAT_ORIGIN_NAME
        ),
      },
      ({ origin }) => origin
    )
    .otherwise(() => originalName);

export async function retrieveTenant(
  tenantId: TenantId,
  readModelService: ReadModelServiceSQL
): Promise<Tenant> {
  const tenant = await readModelService.getTenantById(tenantId);
  if (!tenant) {
    throw tenantNotFound(tenantId);
  }
  return tenant;
}

export const retrieveEService = async (
  eserviceId: EServiceId,
  readModelService: ReadModelServiceSQL
): Promise<EService> => {
  const eservice = await readModelService.getEServiceById(eserviceId);
  if (!eservice) {
    throw eserviceNotFound(eserviceId);
  }
  return eservice;
};
