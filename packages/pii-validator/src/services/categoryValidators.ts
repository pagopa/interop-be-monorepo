import validator from "validator";

import { Candidate } from "./candidateExtractors.js";
import {
  italianDriverLicensePatterns,
  italianIbanPattern,
} from "./regexRules.js";

export function isCieCandidate(candidate: Candidate): boolean {
  return validator.isIdentityCard(candidate.text, "IT");
}

export function isItalianDriverLicenseCandidate(candidate: Candidate): boolean {
  return (
    candidate.text.length === 10 &&
    Object.values(italianDriverLicensePatterns).some((pattern) =>
      pattern.test(candidate.text)
    )
  );
}

export function isEmailCandidate(candidate: Candidate): boolean {
  return validator.isEmail(candidate.text);
}

export function isFiscalCodeCandidate(candidate: Candidate): boolean {
  return validator.isTaxID(candidate.text, "it-IT");
}

export function isVatCandidate(candidate: Candidate): boolean {
  return validator.isVAT(candidate.text.replaceAll(" ", ""), "IT");
}

export function isCardCandidate(candidate: Candidate): boolean {
  return validator.isCreditCard(candidate.text);
}

export function isIbanCandidate(candidate: Candidate): boolean {
  return (
    italianIbanPattern.test(candidate.text) &&
    validator.isIBAN(candidate.text, { whitelist: ["IT"] })
  );
}

export function isPhoneCandidate(candidate: Candidate): boolean {
  return validator.isMobilePhone(candidate.text.replaceAll(" ", ""), "it-IT");
}
