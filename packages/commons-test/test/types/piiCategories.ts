// Compiler regression fixture, included by tsconfig.check.json.
import {
  DetectionResponse,
  PersonalDataRejection,
  PiiCategory,
  piiCategories,
} from "pagopa-interop-commons";
import { expectTypeOf } from "vitest";

expectTypeOf<
  DetectionResponse["results"][number]["detectedCategories"]
>().toEqualTypeOf<PiiCategory[]>();
expectTypeOf<
  PersonalDataRejection["violations"][number]["detectedCategories"]
>().toEqualTypeOf<PiiCategory[]>();
expectTypeOf<(typeof piiCategories)[number]>().toEqualTypeOf<PiiCategory>();
const invalid: DetectionResponse = {
  // @ts-expect-error arbitrary categories cannot cross the trusted transport boundary
  results: [{ fieldId: "title", detectedCategories: ["FUTURE_CATEGORY"] }],
};
void invalid;
