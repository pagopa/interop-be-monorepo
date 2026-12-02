import moo from "moo";
import validator from "validator";

import { piiTokenizationFailed } from "../model/errors.js";
import {
  candidatePatterns,
  emailDomainEnd,
  emailEdgePunctuation,
  numericSeparators,
} from "./regexRules.js";

// Moo 0.5.3 exposes clone at runtime, but @types/moo omits it.
declare module "moo" {
  interface Lexer {
    clone(): Lexer;
  }
}

// All offsets refer to the original UTF-16 input.
type CandidateSpan = readonly [start: number, end: number];

type CandidateType = keyof typeof candidatePatterns;

const lexerTemplates = new Map<CandidateType, moo.Lexer>();

function* tokens(text: string, type: CandidateType): Generator<CandidateSpan> {
  try {
    // Cache only static rules; request text belongs exclusively to a fresh clone.
    let template = lexerTemplates.get(type);
    if (!template) {
      template = moo.compile({
        [type]: candidatePatterns[type],
        fallback: moo.fallback,
      });
      lexerTemplates.set(type, template);
    }
    const lexer = template.clone();
    lexer.reset(text);
    for (const token of lexer) {
      if (token.type === type)
        yield [token.offset, token.offset + token.text.length];
    }
  } catch {
    // Moo errors can embed source text; do not expose the error or its cause.
    throw piiTokenizationFailed();
  }
}

function* email(text: string): Generator<CandidateSpan> {
  // Moo stops the block at characters an address cannot contain.
  for (const [blockStart, blockEnd] of tokens(text, "emailCandidate")) {
    const relativeAt = text.slice(blockStart, blockEnd).indexOf("@");
    if (relativeAt < 0) continue;
    const at = blockStart + relativeAt;
    let start = blockStart;
    let end = blockEnd;
    while (end > at + 1 && !emailDomainEnd.test(text[end - 1])) end--;
    // Leading punctuation can be valid local-part syntax, including quotes.
    while (
      start < at &&
      emailEdgePunctuation.test(text[start]) &&
      !validator.isEmail(text.slice(start, end))
    )
      start++;
    if (start < at && end > at + 1) yield [start, end];
  }
}

function separatedDigitAfter(text: string, end: number): boolean {
  let next = end;
  while (next < text.length && numericSeparators.test(text[next])) next++;
  return (
    next > end &&
    next < text.length &&
    validator.isNumeric(text[next], { no_symbols: true })
  );
}

// All numeric checkers receive the whole numeric run, never a valid sub-window.
function* numeric(text: string): Generator<CandidateSpan> {
  for (const [start, end] of tokens(text, "numericCandidate")) {
    if (!separatedDigitAfter(text, end)) yield [start, end];
  }
}

function* alphanumeric(
  text: string,
  minimumLength: number
): Generator<CandidateSpan> {
  for (const [start, end] of tokens(text, "alphanumericCandidate")) {
    if (end - start >= minimumLength) yield [start, end];
  }
}

export type Candidate = Readonly<{ text: string; start: number; end: number }>;
export type CandidateExtractor = (
  text: string,
  minimumLength?: number
) => Iterable<Candidate>;

function* candidates(
  source: string,
  spans: Iterable<CandidateSpan>
): Generator<Candidate> {
  for (const [start, end] of spans) {
    yield { text: source.slice(start, end), start, end };
  }
}

export function extractEmailCandidates(text: string): Iterable<Candidate> {
  return candidates(text, email(text));
}

export function extractNumericCandidates(text: string): Iterable<Candidate> {
  return candidates(text, numeric(text));
}

export function extractAlphanumericCandidates(
  text: string,
  minimumLength = 0
): Iterable<Candidate> {
  return candidates(text, alphanumeric(text, minimumLength));
}
