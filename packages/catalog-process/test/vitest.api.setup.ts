import "./middlewareMocks.js";
import { createApp } from "../src/app.js";
import { CatalogService } from "../src/services/catalogService.js";

export const catalogService = {} as CatalogService;

export const api = await createApp(catalogService);
