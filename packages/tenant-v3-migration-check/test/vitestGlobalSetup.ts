import type { TestProject } from "vitest/node";

import { EventStoreConfig, ReadModelSQLDbConfig } from "pagopa-interop-commons";
import {
  postgreSQLContainer,
  postgreSQLReadModelContainer,
  setupContactDataDB,
  TEST_POSTGRES_DB_PORT,
} from "pagopa-interop-commons-test";

declare module "vitest" {
  export interface ProvidedContext {
    eventStoreContainerId: string;
  }
}

export default async function setup(
  project: TestProject
): Promise<() => Promise<void>> {
  const teardownContactDataDB = await setupContactDataDB(project);

  // "readModelSQLConfig" is declared in the ProvidedContext by commons-test.
  const readModelSQLConfig = ReadModelSQLDbConfig.parse({});
  const readModelContainer =
    await postgreSQLReadModelContainer(readModelSQLConfig).start();

  project.provide("readModelSQLConfig", {
    ...readModelSQLConfig,
    readModelSQLDbHost: readModelContainer.getHost(),
    readModelSQLDbPort: readModelContainer.getMappedPort(TEST_POSTGRES_DB_PORT),
  });

  // The container creates the source schema (tenant.events) from
  // docker/event-store-init.sql.
  const eventStoreConfig = EventStoreConfig.parse({
    EVENTSTORE_DB_HOST: "localhost",
    EVENTSTORE_DB_NAME: "root",
    EVENTSTORE_DB_USERNAME: "root",
    EVENTSTORE_DB_PASSWORD: "root",
    EVENTSTORE_DB_PORT: "5432",
    EVENTSTORE_DB_SCHEMA: "tenant",
    EVENTSTORE_DB_USE_SSL: "false",
  });
  const eventStoreContainer =
    await postgreSQLContainer(eventStoreConfig).start();

  project.provide("eventStoreConfig", {
    ...eventStoreConfig,
    eventStoreDbHost: eventStoreContainer.getHost(),
    eventStoreDbPort: eventStoreContainer.getMappedPort(TEST_POSTGRES_DB_PORT),
  });

  project.provide("eventStoreContainerId", eventStoreContainer.getId());

  return async () => {
    await eventStoreContainer.stop();
    await readModelContainer.stop();
    await teardownContactDataDB();
  };
}
