import type { TestProject } from "vitest/node";

import { ReadModelSQLDbConfig } from "pagopa-interop-commons";
import {
  postgreSQLReadModelContainer,
  setupContactDataDB,
  TEST_POSTGRES_DB_PORT,
} from "pagopa-interop-commons-test";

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

  return async () => {
    await readModelContainer.stop();
    await teardownContactDataDB();
  };
}
