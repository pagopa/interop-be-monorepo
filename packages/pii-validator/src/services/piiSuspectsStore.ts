import { randomUUID } from "node:crypto";
import { type FileManager, type Logger } from "pagopa-interop-commons";

import type { PiiSuspects } from "./piiSuspects.js";

export interface PiiSuspectsStore {
  save(piiSuspects: PiiSuspects): Promise<void>;
}

export function createPiiSuspectsStore(
  bucket: string,
  fileManager: FileManager,
  logger: Logger
): PiiSuspectsStore {
  return {
    async save(piiSuspects): Promise<void> {
      await fileManager.storeBytesByKey(
        bucket,
        `detection-samples/${randomUUID()}.json`,
        Buffer.from(JSON.stringify(piiSuspects)),
        logger
      );
    },
  };
}
