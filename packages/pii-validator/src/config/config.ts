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
  .and(z.object({ PII_DETECTIONS_S3_BUCKET: z.string().trim().min(1) }));

type PiiValidatorConfig = z.infer<typeof PiiValidatorConfig>;

export const config: PiiValidatorConfig = PiiValidatorConfig.parse(process.env);
