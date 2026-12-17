import { z } from "zod";

export const piiCategories = [
  "EMAIL_ADDRESS",
  "IT_FISCAL_CODE",
  "IT_VAT_CODE",
  "IT_IBAN_CODE",
  "CREDIT_CARD",
  "IT_PHONE_NUMBER",
  "IT_CIE",
  "IT_DRIVER_LICENSE",
  "PERSON_NAME",
] as const;

export const PiiCategory = z.enum(piiCategories);
export type PiiCategory = z.infer<typeof PiiCategory>;
