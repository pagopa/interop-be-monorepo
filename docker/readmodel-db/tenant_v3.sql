CREATE SCHEMA IF NOT EXISTS readmodel_tenant_v3;

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant (
  id UUID,
  metadata_version INTEGER NOT NULL,
  kind VARCHAR,
  selfcare_id VARCHAR,
  external_id_origin VARCHAR NOT NULL,
  external_id_value VARCHAR NOT NULL,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL,
  updated_at TIMESTAMP WITH TIME ZONE,
  name VARCHAR NOT NULL,
  onboarded_at TIMESTAMP WITH TIME ZONE,
  sub_unit_type VARCHAR,
  selfcare_institution_type VARCHAR,
  contact_id UUID,
  parent_tenant_id UUID,
  root_tenant_id UUID,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('public.italian_unaccent', public.normalize_text(name)), 'A')
  ) STORED,
  PRIMARY KEY (id),
  CONSTRAINT tenant_id_metadata_version_unique UNIQUE (id, metadata_version)
);

CREATE INDEX IF NOT EXISTS tenant_search_vector_gin
  ON readmodel_tenant_v3.tenant USING GIN (search_vector);
CREATE INDEX IF NOT EXISTS tenant_name_trgm
  ON readmodel_tenant_v3.tenant USING GIN (public.normalize_text(name) public.gin_trgm_ops);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_remote_id (
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  origin VARCHAR NOT NULL,
  value VARCHAR NOT NULL,
  assignment_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  PRIMARY KEY (tenant_id, origin),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_certified_attribute (
  attribute_id UUID NOT NULL,
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  assignment_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  revocation_timestamp TIMESTAMP WITH TIME ZONE,
  PRIMARY KEY (attribute_id, tenant_id),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_declared_attribute (
  attribute_id UUID,
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  assignment_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  revocation_timestamp TIMESTAMP WITH TIME ZONE,
  delegation_id UUID,
  PRIMARY KEY (attribute_id, tenant_id),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_verified_attribute (
  attribute_id UUID,
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  assignment_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  PRIMARY KEY (attribute_id, tenant_id),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_certified_discrete_attribute (
  attribute_id UUID NOT NULL,
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  assignment_timestamp TIMESTAMP WITH TIME ZONE NOT NULL,
  revocation_timestamp TIMESTAMP WITH TIME ZONE,
  certified_discrete_value INTEGER NOT NULL,
  PRIMARY KEY (attribute_id, tenant_id),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_verified_attribute_verifier (
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  tenant_verifier_id UUID NOT NULL,
  tenant_verified_attribute_id UUID NOT NULL,
  verification_date TIMESTAMP WITH TIME ZONE NOT NULL,
  expiration_date TIMESTAMP WITH TIME ZONE,
  extension_date TIMESTAMP WITH TIME ZONE,
  delegation_id UUID,
  FOREIGN KEY (tenant_id, tenant_verified_attribute_id) REFERENCES readmodel_tenant_v3.tenant_verified_attribute (tenant_id, attribute_id),
  FOREIGN KEY (tenant_verifier_id) REFERENCES readmodel_tenant_v3.tenant (id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_verified_attribute_revoker (
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  tenant_revoker_id UUID NOT NULL,
  tenant_verified_attribute_id UUID NOT NULL,
  verification_date TIMESTAMP WITH TIME ZONE NOT NULL,
  expiration_date TIMESTAMP WITH TIME ZONE,
  extension_date TIMESTAMP WITH TIME ZONE,
  revocation_date TIMESTAMP WITH TIME ZONE NOT NULL,
  delegation_id UUID,
  FOREIGN KEY (tenant_id, tenant_verified_attribute_id) REFERENCES readmodel_tenant_v3.tenant_verified_attribute (tenant_id, attribute_id),
  FOREIGN KEY (tenant_revoker_id) REFERENCES readmodel_tenant_v3.tenant (id) DEFERRABLE INITIALLY DEFERRED,
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS readmodel_tenant_v3.tenant_feature (
  tenant_id UUID NOT NULL REFERENCES readmodel_tenant_v3.tenant (id) ON DELETE CASCADE,
  metadata_version INTEGER NOT NULL,
  kind VARCHAR NOT NULL,
  certifier_id VARCHAR,
  availability_timestamp TIMESTAMP WITH TIME ZONE,
  PRIMARY KEY (tenant_id, kind),
  FOREIGN KEY (tenant_id, metadata_version) REFERENCES readmodel_tenant_v3.tenant (id, metadata_version) DEFERRABLE INITIALLY DEFERRED
);

CREATE INDEX IF NOT EXISTS idx_tenant_feature_tenant_id ON readmodel_tenant_v3.tenant_feature (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_certified_attribute_tenant_id ON readmodel_tenant_v3.tenant_certified_attribute (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_declared_attribute_tenant_id ON readmodel_tenant_v3.tenant_declared_attribute (tenant_id);
CREATE INDEX IF NOT EXISTS idx_tenant_verified_attribute_tenant_id ON readmodel_tenant_v3.tenant_verified_attribute (tenant_id);
CREATE INDEX IF NOT EXISTS idx_verifier_attr_id ON readmodel_tenant_v3.tenant_verified_attribute_verifier (tenant_verified_attribute_id);
CREATE INDEX IF NOT EXISTS idx_revoker_attr_id ON readmodel_tenant_v3.tenant_verified_attribute_revoker (tenant_verified_attribute_id);
