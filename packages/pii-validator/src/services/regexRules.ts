// Extraction rules
export const candidatePatterns = {
  // Characters an address can contain: Unicode letters, marks and numbers,
  // RFC 5322 atext symbols, quotes for quoted local parts, dots and the
  // at-sign. Whitespace, slashes, colons, commas, semicolons, brackets and
  // angle brackets stay outside, so labels, mailto: links, markup, lists and
  // JSON keys split into separate candidates.
  emailCandidate: /[\p{L}\p{M}\p{N}!#$%&'*+\-=?^_`{|}~.@"]+/u,
  // Match the grouped form first; consume other Unicode tokens whole.
  // Underscore keeps identifiers such as CA12345AA_foo in one candidate.
  alphanumericCandidate:
    /IT[0-9]{2}(?: [A-Za-z0-9]{4}){5} [A-Za-z0-9]{3}(?![\p{L}\p{M}\p{N}_])|[\p{L}\p{M}\p{N}_]+/u,
  numericCandidate: /(?:IT|\+)?[0-9]+(?: +[0-9]+)*/u,
};

// Leading characters that prose can attach to an address but that a local
// part may also contain; they are trimmed only while the candidate is invalid.
export const emailEdgePunctuation = /^[."'!?]$/u;
// A domain ends with a letter or number, so anything after that is trimmed.
export const emailDomainEnd = /^[\p{L}\p{M}\p{N}]$/u;
export const numericSeparators = /^[ \u00a0\-\t\n\r–/\\]$/u;

// Validation rules
export const italianIbanPattern =
  /^IT(?:[A-Za-z0-9]{25}|[0-9]{2}(?: [A-Za-z0-9]{4}){5} [A-Za-z0-9]{3})$/u;

// Aligned with Microsoft Presidio's IT_DRIVER_LICENSE recognizer.
// https://github.com/microsoft/presidio/blob/main/presidio-analyzer/presidio_analyzer/predefined_recognizers/country_specific/italy/it_driver_license_recognizer.py
export const italianDriverLicensePatterns = {
  // Two letters, seven digits and a final letter.
  letterPrefixedSerial: /^[A-Z]{2}[0-9]{7}[A-Z]$/u,
  // UCO duplicates: U1, seven digits or letters in any position and a final
  // letter. MIT circular 30039 (24 October 2011) excludes A, I, O and Q from
  // new serials, but every letter is accepted so that licences outside that
  // rule are not missed.
  // https://mit.gov.it/normativa/circolare-protocollo-30039-del-24102011
  duplicateSerial: /^U1[0-9A-Z]{7}[A-Z]$/u,
};
