import {
  ParentTenants,
  Tenant,
  TenantFeatureType,
} from "pagopa-interop-models";

export type TenantHierarchy = {
  parentTenants?: ParentTenants;
};

export type TenantWithHierarchy = Tenant & TenantHierarchy;

export type ApiGetTenantsFilters = {
  name: string | undefined;
  features: TenantFeatureType[];
  externalIdOrigin: string | undefined;
  externalIdValue: string | undefined;
  offset: number;
  limit: number;
};
