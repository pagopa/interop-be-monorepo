import { EventStoreSchemasConfig } from "./config/config.js";
import { allDomains } from "./domains.js";
import { EventStore } from "./redactionJob.js";

/** The event stores in scope, with the schema configured for each domain. */
export const eventStoresInScope = (
  schemas: EventStoreSchemasConfig
): EventStore[] =>
  allDomains.map((domain) => ({ domain, schema: schemas[domain.name] }));
