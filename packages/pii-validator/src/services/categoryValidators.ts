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

function hasValidItalianVatChecksum(vatNumber: string): boolean {
  const sum = [...vatNumber.slice(0, 10)].reduce((total, digit, index) => {
    const weightedDigit = Number(digit) * (index % 2 === 0 ? 1 : 2);
    return total + (weightedDigit > 9 ? weightedDigit - 9 : weightedDigit);
  }, 0);

  return Number(vatNumber[10]) === (10 - (sum % 10)) % 10;
}

export function isVatCandidate(candidate: Candidate): boolean {
  const value = candidate.text.replaceAll(" ", "");
  return (
    validator.isVAT(value, "IT") &&
    hasValidItalianVatChecksum(value.startsWith("IT") ? value.slice(2) : value)
  );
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
