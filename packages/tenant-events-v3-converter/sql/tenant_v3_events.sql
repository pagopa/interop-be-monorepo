-- Temporary target of the tenant-events-v3-converter. Same columns as
-- tenant.events, but sequence_num is copied from the source instead of
-- being generated.
CREATE SCHEMA IF NOT EXISTS tenant_v3;

CREATE TABLE IF NOT EXISTS tenant_v3.events (
    sequence_num bigint NOT NULL,

    stream_id uuid NOT NULL,
    version bigint NOT NULL,

    correlation_id text,

    type text NOT NULL,
    event_version int NOT NULL,
    data bytea NOT NULL,

    log_date timestamptz NOT NULL,

    PRIMARY KEY (sequence_num),
    UNIQUE (stream_id, version)
);
