/* eslint-disable @typescript-eslint/explicit-function-return-type */
/* eslint-disable functional/immutable-data */
import { AttributeSchema } from "pagopa-interop-kpi-models";
import {
  AttributeEventEnvelope,
  fromAttributeV1,
  genericInternalError,
} from "pagopa-interop-models";
import { splitAttributeIntoObjectsSQL } from "pagopa-interop-readmodel";
import { P, match } from "ts-pattern";
import { z } from "zod";

import { DBContext } from "../../db/db.js";
import { attributeServiceBuilder } from "../../service/attributeService.js";
import { markRowAsDeleted } from "../../utils/remediationHelper.js";

export async function handleAttributeMessageV1(
  messages: AttributeEventEnvelope[],
  dbContext: DBContext
): Promise<void> {
  const attributeService = attributeServiceBuilder(dbContext);

  const upsertBatch: AttributeSchema[] = [];

  for (const message of messages) {
    match(message)
      .with(
        {
          type: P.union(
            "AttributeAdded",
            "AttributeSubunitPropagationUpdated",
            "MaintenanceAttributeRemediated"
          ),
        },
        (msg) => {
          if (!msg.data.attribute) {
            throw genericInternalError(
              `Attribute can't be missing in the event message`
            );
          }
          const attribute = splitAttributeIntoObjectsSQL(
            fromAttributeV1(msg.data.attribute),
            msg.version
          );
          upsertBatch.push(
            markRowAsDeleted(
              AttributeSchema.parse(
                attribute satisfies z.input<typeof AttributeSchema>
              ),
              msg.type === "MaintenanceAttributeRemediated" && msg.data.deleted
            )
          );
        }
      )
      .exhaustive();
  }

  if (upsertBatch.length > 0) {
    await attributeService.upsertBatchAttribute(dbContext, upsertBatch);
  }
}
