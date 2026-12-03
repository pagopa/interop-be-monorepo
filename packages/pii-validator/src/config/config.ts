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
    z
      .object({
        PII_DETECTIONS_S3_BUCKET: z.string(),
        PII_DETECTIONS_S3_PATH: z.string().default("detection-samples"),
      })
      .transform((c) => ({
        piiDetectionsS3Bucket: c.PII_DETECTIONS_S3_BUCKET,
        piiDetectionsS3Path: c.PII_DETECTIONS_S3_PATH,
      }))
  );

type PiiValidatorConfig = z.infer<typeof PiiValidatorConfig>;

export const config: PiiValidatorConfig = PiiValidatorConfig.parse(process.env);
