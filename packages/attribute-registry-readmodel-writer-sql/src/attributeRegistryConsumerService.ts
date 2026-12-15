import {
  AttributeEventEnvelope,
  fromAttributeV1,
  missingKafkaMessageDataError,
} from "pagopa-interop-models";
import { P, match } from "ts-pattern";

import { AttributeWriterService } from "./attributeWriterService.js";

export async function handleMessage(
  message: AttributeEventEnvelope,
  attributeWriterService: AttributeWriterService
): Promise<void> {
  await match(message)
    .with(
      { type: P.union("AttributeAdded", "AttributeSubunitPropagationUpdated") },
      async (msg) => {
        if (!msg.data.attribute) {
          throw missingKafkaMessageDataError("attribute", message.type);
        }

        await attributeWriterService.upsertAttribute(
          fromAttributeV1(msg.data.attribute),
          msg.version
        );
      }
    )
    .with({ type: "MaintenanceAttributeRemediated" }, async (msg) => {
      if (msg.data.deleted) {
        return;
      }
      if (!msg.data.attribute) {
        throw missingKafkaMessageDataError("attribute", message.type);
      }
      await attributeWriterService.upsertAttribute(
        fromAttributeV1(msg.data.attribute),
        msg.version
      );
    })
    .exhaustive();
}
