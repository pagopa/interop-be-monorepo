import {
  ApplicationAuditProducerConfig,
  CommonHTTPServiceConfig,
  FileManagerConfig,
} from "pagopa-interop-commons";
import { z } from "zod";

export const PiiValidatorConfig = CommonHTTPServiceConfig.and(
  ApplicationAuditProducerConfig
)
  .and(FileManagerConfig)
  .and(
    z.object({
      PII_DETECTIONS_S3_BUCKET: z.string().trim().min(1),
      PII_DETECTIONS_S3_PATH: z
        .string()
        .trim()
        .min(1)
        .default("detection-samples"),
    })
  );

type PiiValidatorConfig = z.infer<typeof PiiValidatorConfig>;

export const config: PiiValidatorConfig = PiiValidatorConfig.parse(process.env);
