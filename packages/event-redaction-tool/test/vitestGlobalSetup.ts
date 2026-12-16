import type { TestProject } from "vitest/node";

import { EventStoreConfig } from "pagopa-interop-commons";
import {
  postgreSQLContainer,
  TEST_POSTGRES_DB_PORT,
} from "pagopa-interop-commons-test";

/** Starts only the event store: the job reads nothing else. */
export default async function setup(
  project: TestProject
): Promise<() => Promise<void>> {
  const eventStoreConfig = EventStoreConfig.parse(process.env);
  const container = await postgreSQLContainer(eventStoreConfig).start();
  project.provide("eventStoreConfig", {
    ...eventStoreConfig,
    eventStoreDbHost: container.getHost(),
    eventStoreDbPort: container.getMappedPort(TEST_POSTGRES_DB_PORT),
  });
  return async () => {
    await container.stop();
  };
}
