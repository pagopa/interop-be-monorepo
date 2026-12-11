import { pgSchema } from "drizzle-orm/pg-core";
import { ContactDataDBConfig } from "pagopa-interop-commons";

const config = ContactDataDBConfig.parse(process.env);

export const contactDataSchema = pgSchema(config.contactDataDBSchema);
