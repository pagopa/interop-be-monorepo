import type { InternalError } from "pagopa-interop-models";

import moo from "moo";
import { describe, expect, it, vi } from "vitest";

import {
  Candidate,
  extractEmailCandidates,
  extractAlphanumericCandidates,
  extractNumericCandidates,
} from "../../src/services/candidateExtractors.js";

const extractors = {
  email: extractEmailCandidates,
  numeric: extractNumericCandidates,
  alphanumeric: extractAlphanumericCandidates,
};

function slices(_text: string, spans: Iterable<Candidate>) {
  return Array.from(spans, ({ text: candidateText }) => candidateText);
}

// Moo does not export Lexer, so obtain its actual prototype with inert rules.
const lexerPrototype: moo.Lexer = Object.getPrototypeOf(
  moo.compile({ fallback: moo.fallback })
);

function captureTokens(extract: () => Iterable<Candidate>) {
  const clone = lexerPrototype.clone;
  const tokens: moo.Token[] = [];
  const nextSpies: Array<{ mockRestore(): void }> = [];
  const spy = vi.spyOn(lexerPrototype, "clone").mockImplementation(function (
    this: moo.Lexer
  ) {
    const lexer = clone.call(this);
    const next = lexer.next;
    nextSpies.push(
      vi.spyOn(lexer, "next").mockImplementation(function (this: moo.Lexer) {
        const token = next.call(this);
        if (token) tokens.push(token);
        return token;
      })
    );
    return lexer;
  });
  try {
    return { candidates: Array.from(extract()), tokens };
  } finally {
    nextSpies.forEach((next) => next.mockRestore());
    spy.mockRestore();
  }
}

function expectTokenizationFailure(
  run: () => unknown,
  ErrorType: typeof InternalError
) {
  const error = (() => {
    try {
      run();
    } catch (error) {
      return error;
    }
    throw new Error("Expected tokenization failure");
  })();
  expect(error).toBeInstanceOf(ErrorType);
  expect(error).toMatchObject({
    code: "piiTokenizationFailed",
    detail: "PII tokenization failed",
    message: "PII tokenization failed",
  });
  expect(error).not.toHaveProperty("cause");
  expect(JSON.stringify(error)).not.toContain("PRIVATE_LEXER_SENTINEL");
  expect((error as Error).stack).not.toContain("PRIVATE_LEXER_SENTINEL");
}

describe("lazy private lexer templates", () => {
  it("never places source text on compiled templates", async () => {
    vi.resetModules();
    const coldMoo = (await import("moo")).default;
    const compile = vi.spyOn(coldMoo, "compile");
    const prototype: moo.Lexer = Object.getPrototypeOf(
      coldMoo.compile({ fallback: coldMoo.fallback })
    );
    compile.mockClear();
    const reset = vi.spyOn(prototype, "reset");
    const next = vi.spyOn(prototype, "next");
    try {
      const cold = await import("../../src/services/candidateExtractors.js");
      for (const extract of [
        cold.extractEmailCandidates,
        cold.extractNumericCandidates,
        cold.extractAlphanumericCandidates,
      ]) {
        Array.from(
          extract("PRIVATE_LEXER_SENTINEL qa@example.com 3494096457 CA12345AA")
        );
        Array.from(extract("help@sample.it 12345678901 U1B123456C"));
      }
      expect(compile).toHaveBeenCalledTimes(3);
      const templates = compile.mock.results.map(
        ({ value }) => value as moo.Lexer
      );
      expect(
        reset.mock.calls.filter(([text]) => typeof text === "string")
      ).toHaveLength(6);
      reset.mock.calls.forEach(([text], index) => {
        if (typeof text === "string")
          expect(templates).not.toContain(reset.mock.contexts[index]);
      });
      next.mock.contexts.forEach((lexer) =>
        expect(templates).not.toContain(lexer)
      );
      templates.forEach((template) =>
        expect(template).toMatchObject({ buffer: "", index: 0 })
      );
    } finally {
      reset.mockRestore();
      next.mockRestore();
      compile.mockRestore();
      vi.resetModules();
    }
  });
  it("retries compilation after a sanitized failure without caching the failed template", async () => {
    vi.resetModules();
    const coldMoo = (await import("moo")).default;
    const compile = vi.spyOn(coldMoo, "compile").mockImplementationOnce(() => {
      throw new Error("PRIVATE_LEXER_SENTINEL", {
        cause: new Error("PRIVATE_LEXER_SENTINEL"),
      });
    });
    try {
      const cold = await import("../../src/services/candidateExtractors.js");
      expectTokenizationFailure(
        () =>
          Array.from(
            cold.extractEmailCandidates("PRIVATE_LEXER_SENTINEL qa@example.com")
          ),
        (await import("pagopa-interop-models")).InternalError
      );
      expect(compile).toHaveBeenCalledTimes(1);
      expect(Array.from(cold.extractEmailCandidates("qa@example.com"))).toEqual(
        [{ text: "qa@example.com", start: 0, end: 14 }]
      );
      expect(compile).toHaveBeenCalledTimes(2);
      expect(Array.from(cold.extractEmailCandidates("help@sample.it"))).toEqual(
        [{ text: "help@sample.it", start: 0, end: 14 }]
      );
      expect(compile).toHaveBeenCalledTimes(2);
    } finally {
      compile.mockRestore();
      vi.resetModules();
    }
  });

  it.each([
    ["clone", false],
    ["clone", true],
    ["reset", false],
    ["reset", true],
    ["next", false],
    ["next", true],
  ] as const)(
    "sanitizes actual lexer %s failures with warm=%s",
    async (stage, warm) => {
      vi.resetModules();
      const coldMoo = (await import("moo")).default;
      const prototype: moo.Lexer = Object.getPrototypeOf(
        coldMoo.compile({ fallback: coldMoo.fallback })
      );
      const cold = await import("../../src/services/candidateExtractors.js");
      if (warm)
        expect(
          Array.from(cold.extractEmailCandidates("qa@example.com"))
        ).toHaveLength(1);
      const original = prototype[stage];
      const faults = vi.fn(() => {
        throw new Error("PRIVATE_LEXER_SENTINEL", {
          cause: new Error("PRIVATE_LEXER_SENTINEL"),
        });
      });
      const spy = vi.spyOn(prototype, stage).mockImplementation(function (
        this: moo.Lexer,
        ...args: unknown[]
      ) {
        // compile/clone constructors also call reset() without request text.
        if (stage !== "reset" || typeof args[0] === "string") return faults();
        return Reflect.apply(original, this, args);
      });
      try {
        expectTokenizationFailure(
          () =>
            Array.from(
              cold.extractEmailCandidates(
                "PRIVATE_LEXER_SENTINEL qa@example.com"
              )
            ),
          (await import("pagopa-interop-models")).InternalError
        );
        expect(faults).toHaveBeenCalledTimes(1);
      } finally {
        spy.mockRestore();
        vi.resetModules();
      }
    }
  );
  it("compiles each lexical shape once on consumption, never on import or iterable creation", async () => {
    vi.resetModules();
    const coldMoo = (await import("moo")).default;
    const compile = vi.spyOn(coldMoo, "compile");
    try {
      const cold = await import("../../src/services/candidateExtractors.js");
      const email = cold.extractEmailCandidates("😀 qa@example.com");
      const numeric = cold.extractNumericCandidates("😀 3494096457");
      const alpha = cold.extractAlphanumericCandidates("😀 CA12345AA");
      expect(compile).not.toHaveBeenCalled();
      expect(Array.from(email)).toEqual([
        { text: "qa@example.com", start: 3, end: 17 },
      ]);
      expect(Array.from(numeric)).toEqual([
        { text: "3494096457", start: 3, end: 13 },
      ]);
      expect(Array.from(alpha)).toEqual([
        { text: "CA12345AA", start: 3, end: 12 },
      ]);
      expect(compile.mock.calls.map(([rules]) => Object.keys(rules))).toEqual([
        ["emailCandidate", "fallback"],
        ["numericCandidate", "fallback"],
        ["alphanumericCandidate", "fallback"],
      ]);
      expect(Array.from(cold.extractEmailCandidates("qa@example.com"))).toEqual(
        [{ text: "qa@example.com", start: 0, end: 14 }]
      );
      expect(Array.from(cold.extractNumericCandidates("3494096457"))).toEqual([
        { text: "3494096457", start: 0, end: 10 },
      ]);
      expect(
        Array.from(cold.extractAlphanumericCandidates("CA12345AA"))
      ).toEqual([{ text: "CA12345AA", start: 0, end: 9 }]);
      expect(compile).toHaveBeenCalledTimes(3);
    } finally {
      compile.mockRestore();
      vi.resetModules();
    }
  });
});

describe("bounded candidate spans", () => {
  it.each([
    "\u00a0",
    "\u2028",
    "\u2029",
    "\u2003",
    "\u202f",
    "\ufeff",
    "\v",
    "\f",
  ])(
    "separates email blocks at whitespace %# with original UTF-16 offsets",
    (separator) => {
      const prefix = `😀Scrivi${separator}`;
      const address = "qa@example.com";
      const source = `${prefix}${address}${separator}grazie/help@sample.it\\fine`;
      expect(Array.from(extractEmailCandidates(source))).toEqual([
        {
          text: address,
          start: prefix.length,
          end: prefix.length + address.length,
        },
        {
          text: "help@sample.it",
          start: source.indexOf("help@sample.it"),
          end: source.indexOf("help@sample.it") + "help@sample.it".length,
        },
      ]);
    }
  );

  it.each([
    '"qa"@example.com',
    '"a@b"@example.com',
    "!@example.com",
    "?@example.com",
    "'@example.com",
    "!?qa@example.com",
  ])(
    "preserves email syntax and original spans through edge cleanup: %s",
    (address) => {
      for (const [left, right] of [
        ["", ""],
        ["(", "),"],
        ["<", ">."],
        ['"', '"'],
      ]) {
        const source = `😀 Scrivi ${left}${address}${right} grazie`;
        const start = source.indexOf(address);
        expect(Array.from(extractEmailCandidates(source))).toEqual([
          { text: address, start, end: start + address.length },
        ]);
        expect(source.slice(start, start + address.length)).toBe(address);
      }
    }
  );

  it("preserves email after a long run of surrounding punctuation", () => {
    const source = `${"(".repeat(20000)}!@example.com),`;
    expect(Array.from(extractEmailCandidates(source))).toEqual([
      {
        text: "!@example.com",
        start: 20000,
        end: 20000 + "!@example.com".length,
      },
    ]);
  });

  it("keeps repeated at-signs in one candidate without recovering a suffix", () => {
    const source = "qa@@example.com";
    expect(Array.from(extractEmailCandidates(source))).toEqual([
      { text: source, start: 0, end: source.length },
    ]);
  });

  it("bounds alphanumeric candidates at Moo token edges with UTF-16 offsets", () => {
    const separators = [
      "",
      " ",
      "😀",
      "'",
      "’",
      ".",
      ",",
      ":",
      ";",
      "!",
      "/",
      "\n",
      "\u200d",
      "\ud800",
    ];
    const joiners = ["_", "a", "漢", "𐐀", "é", "\u0301", "١"];
    for (const value of [
      "CA12345AA",
      "U1B123456C",
      "IT60X0542811101000000123456",
    ]) {
      for (const left of separators)
        for (const right of separators) {
          const source = left + value + right;
          expect(Array.from(extractAlphanumericCandidates(source, 9))).toEqual([
            {
              text: value,
              start: left.length,
              end: left.length + value.length,
            },
          ]);
        }
      for (const joiner of joiners)
        for (const source of [joiner + value, value + joiner]) {
          expect(
            slices(source, extractAlphanumericCandidates(source, 9))
          ).not.toContain(value);
        }
    }
  });

  it.each([
    ["C.F.RSSMRA80A01H501U", "RSSMRA80A01H501U"],
    ["RSSMRA80A01H501U.Grazie", "RSSMRA80A01H501U"],
    ["n.CA12345AA", "CA12345AA"],
    ["pat.U1B123456C", "U1B123456C"],
    ["dell'IT60X0542811101000000123456", "IT60X0542811101000000123456"],
    ["dell’IT60X0542811101000000123456", "IT60X0542811101000000123456"],
  ] as const)(
    "extracts a document after a dot or apostrophe: %s",
    (source, value) => {
      expect(
        slices(source, extractAlphanumericCandidates(source, 9))
      ).toContain(value);
    }
  );

  it("skips alphanumeric tokens shorter than the minimum length", () => {
    expect(
      Array.from(extractAlphanumericCandidates("a ".repeat(40000), 9))
    ).toEqual([]);
    const source = "a a CA12345AA CA12345AA_suffix U1B123456C";
    expect(slices(source, extractAlphanumericCandidates(source, 9))).toEqual([
      "CA12345AA",
      "CA12345AA_suffix",
      "U1B123456C",
    ]);
  });

  it.each([
    "3494096457",
    "12345678901",
    "4111111111111111",
    "+39 3494096457",
    "IT123 456 78901",
  ])(
    "extracts the whole numeric candidate next to letters and symbols: %s",
    (value) => {
      for (const adjacent of ["abc", "漢", "Ω", "𐐀", "_", "\u0301", "!"]) {
        for (const source of [
          adjacent + value,
          value + adjacent,
          adjacent + value + adjacent,
        ]) {
          const start = source.indexOf(value);
          expect(Array.from(extractNumericCandidates(source))).toEqual([
            { text: value, start, end: start + value.length },
          ]);
        }
      }
    }
  );

  it("keeps contiguous Unicode letters, marks and numbers in one candidate", () => {
    const source =
      "漢CA12345AA CA12345AA漢 𐐀U1B123456C a\u0301IT60X0542811101000000123456 ١٢abc";
    const values = Array.from(extractAlphanumericCandidates(source));
    expect(values.map(({ text }) => text)).toEqual(source.split(" "));
    for (const { text, start, end } of values)
      expect(source.slice(start, end)).toBe(text);
  });

  it("extracts a grouped Italian IBAN as one original candidate", () => {
    const source = "IT60 X054 2811 1010 0000 0123 456";
    const values = Array.from(extractAlphanumericCandidates(source));
    expect(values).toEqual([{ text: source, start: 0, end: 33 }]);
    for (const { text, start, end } of values)
      expect(source.slice(start, end)).toBe(text);
  });

  it.each([
    ["😀 IT60 X054 2811 1010 0000 0123 456", 3, 36],
    ["(IT60 X054 2811 1010 0000 0123 456),", 1, 34],
    ["'IT60 X054 2811 1010 0000 0123 456'", 1, 34],
    ["IT60 X054 2811 1010 0000 0123 456\n", 0, 33],
  ] as const)(
    "preserves a delimited grouped IBAN span: %j",
    (source, start, end) => {
      expect(Array.from(extractAlphanumericCandidates(source))).toEqual([
        { text: "IT60 X054 2811 1010 0000 0123 456", start, end },
      ]);
      expect(source.slice(start, end)).toBe(
        "IT60 X054 2811 1010 0000 0123 456"
      );
    }
  );

  it.each(["a", "漢", "𐐀", "١", "\u0301", "_"])(
    "preserves whole-token boundaries around a grouped IBAN: %j",
    (adjacent) => {
      const grouped = "IT60 X054 2811 1010 0000 0123 456";
      for (const source of [adjacent + grouped, grouped + adjacent]) {
        expect(
          Array.from(extractAlphanumericCandidates(source)).map(
            ({ text }) => text
          )
        ).not.toContain(grouped);
      }
    }
  );

  it.each(["dell'", "dell’", "n."])(
    "extracts a grouped IBAN after an apostrophe or dot like a compact one: %j",
    (prefix) => {
      const grouped = "IT60 X054 2811 1010 0000 0123 456";
      const source = prefix + grouped;
      expect(
        Array.from(extractAlphanumericCandidates(source)).filter(
          ({ text }) => text === grouped
        )
      ).toEqual([{ text: grouped, start: prefix.length, end: source.length }]);
    }
  );

  it.each([
    "IT60 X0542 2811 1010 0000 0123 456",
    "IT60 X054 2811 1010 0000 456",
    "IT60 X054 2811 1010 0000 0123 4567",
    "IT60  X054 2811 1010 0000 0123 456",
    "IT60\tX054 2811 1010 0000 0123 456",
    "IT60\nX054 2811 1010 0000 0123 456",
    "IT60\u00a0X054 2811 1010 0000 0123 456",
    "IT60-X054-2811-1010-0000-0123-456",
  ])("keeps unsupported IBAN groups separate: %j", (source) => {
    expect(
      Array.from(extractAlphanumericCandidates(source)).every(
        ({ text }) => !text.includes(" ")
      )
    ).toBe(true);
  });

  it("keeps the token after a complete grouped IBAN separate", () => {
    const source = "IT60 X054 2811 1010 0000 0123 456 7890";
    const values = Array.from(extractAlphanumericCandidates(source));
    expect(values.map(({ text }) => text)).toEqual([
      "IT60 X054 2811 1010 0000 0123 456",
      "7890",
    ]);
    for (const { text, start, end } of values)
      expect(source.slice(start, end)).toBe(text);
  });

  it("extracts whole alphanumeric tokens without document-specific restrictions", () => {
    const source =
      "😀 (CA12345AA), U1B123456C IT60X0542811101000000123456 generic42";
    const values = Array.from(extractAlphanumericCandidates(source));
    expect(values.map(({ text }) => text)).toEqual([
      "CA12345AA",
      "U1B123456C",
      "IT60X0542811101000000123456",
      "generic42",
    ]);
    for (const { text, start, end } of values) {
      expect(source.slice(start, end)).toBe(text);
      expect(start).toBe(source.indexOf(text));
    }
  });

  it.each(["éCA12345AA", "CA12345AAΩ", "CA12345AA_foo", "CA12345AA\u0301"])(
    "does not recover a document from a larger Unicode identifier: %s",
    (source) => {
      expect(
        Array.from(extractAlphanumericCandidates(source)).map(
          ({ text }) => text
        )
      ).not.toContain("CA12345AA");
    }
  );

  it("keeps generic alphanumeric runs whole and lexer iterations independent", () => {
    const source = "x".repeat(20000) + "CA12345AA";
    expect(Array.from(extractAlphanumericCandidates(source))).toEqual([
      { text: source, start: 0, end: source.length },
    ]);
    const first = extractAlphanumericCandidates("CA12345AA U1B123456C")[
      Symbol.iterator
    ]();
    const second = extractAlphanumericCandidates("other42")[Symbol.iterator]();
    expect(first.next().value?.text).toBe("CA12345AA");
    expect(second.next().value?.text).toBe("other42");
    expect(first.next().value?.text).toBe("U1B123456C");
    expect(second.next().done).toBe(true);
  });
  it("reconstructs the entire source from real Moo tokens with UTF-16 offsets", () => {
    const text = "😀 U1T86I309C\nqa@example.com / IT60X0542811101000000123456";
    const { tokens } = captureTokens(() => extractors.email(text));
    expect(tokens.length).toBeGreaterThan(0);
    expect(tokens.map((token) => token.text).join("")).toBe(text);
    for (const token of tokens) {
      expect(token.text).toBe(
        text.slice(token.offset, token.offset + token.text.length)
      );
    }
  });
  it("lets Moo end the email block at prose punctuation", () => {
    const text = "Scrivi a qa@example.com, grazie";
    const { candidates, tokens } = captureTokens(() => extractors.email(text));
    expect(candidates.map(({ text }) => text)).toContain("qa@example.com");
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "emailCandidate",
          text: "qa@example.com",
          offset: text.indexOf("qa@example.com"),
        }),
      ])
    );
  });

  it.each([
    ["Email:qa@example.com", ["qa@example.com"]],
    ["mailto:qa@example.com", ["qa@example.com"]],
    ["[scrivi](mailto:qa@example.com)", ["qa@example.com"]],
    ["qa@example.com;help@sample.it", ["qa@example.com", "help@sample.it"]],
    // An apostrophe is valid local-part syntax, so only the trailing one is cut.
    ["'qa@example.com'!", ["'qa@example.com"]],
    ['"qa@example.com"', ["qa@example.com"]],
    ['{"email":"qa@example.com"}', ["qa@example.com"]],
    ["...qa@example.com...", ["qa@example.com"]],
  ] as const)(
    "separates an address from labels, links, lists, quotes and JSON: %s",
    (text, expected) => {
      expect(slices(text, extractors.email(text))).toEqual(expected);
    }
  );

  it("preserves original offsets for compact card candidates", () => {
    const text = "carta (4111111111111111), grazie";
    expect(slices(text, extractors.numeric(text))).toContain(
      "4111111111111111"
    );
  });

  it.each([
    ["numeric", "numericCandidate", "12345678901"],
    ["alphanumeric", "alphanumericCandidate", "IT60X0542811101000000123456"],
    ["numeric", "numericCandidate", "4111111111111111"],
    ["numeric", "numericCandidate", "+39 3494096457"],
  ] as const)("lets Moo emit a whole %s candidate", (category, type, value) => {
    const text = `prova (${value}), fine`;
    const { candidates, tokens } = captureTokens(() =>
      extractors[category](text)
    );
    expect(candidates.map(({ text }) => text)).toContain(value);
    expect(tokens).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type,
          text: value,
          offset: text.indexOf(value),
        }),
      ])
    );
  });

  it.each([
    ["numeric", "IT123 456 78901"],
    ["numeric", "4111 1111 1111 1111"],
    ["numeric", "+39  349 409 6457"],
  ] as const)("preserves the whole spaced %s span", (category, value) => {
    const text = `😀 (${value}), fine`;
    const start = text.indexOf(value);
    expect(Array.from(extractors[category](text))).toEqual([
      { text: value, start, end: start + value.length },
    ]);
  });

  it.each([
    ["numeric", "4111111111111111"],
    ["numeric", "12345678901"],
    ["alphanumeric", "IT60X0542811101000000123456"],
  ] as const)(
    "keeps %s boundaries across ASCII and Unicode adjacency",
    (category, value) => {
      for (const adjacent of category === "numeric"
        ? ["0", "9"]
        : ["a", "Z", "0", "9", "é", "Ω"]) {
        expect(
          slices(
            `${adjacent}${value}`,
            extractors[category](`${adjacent}${value}`)
          )
        ).not.toContain(value);
        expect(
          slices(
            `${value}${adjacent}`,
            extractors[category](`${value}${adjacent}`)
          )
        ).not.toContain(value);
      }
    }
  );

  it("does not join groups across punctuation or a newline", () => {
    const text = "4111, 1111 1111\n1111";
    expect(slices(text, extractors.numeric(text))).not.toContain(
      "4111, 1111 1111\n1111"
    );
  });

  it("visits each email block once even if it contains many at-signs", () => {
    const text = "x@x@x@x qa@example.com";
    expect(slices(text, extractors.email(text))).toEqual([
      "x@x@x@x",
      "qa@example.com",
    ]);
  });

  it("keeps UTF-16 offsets and exact slices around supplementary characters", () => {
    const text = "😀 qa@example.com · U1T86I309C · 4111111111111111";
    for (const spans of [extractors.email(text), extractors.numeric(text)]) {
      for (const { start, end, text: candidateText } of spans) {
        expect(start).toBe(text.indexOf(text.slice(start, end)));
        expect(text.slice(start, end)).toBe(candidateText);
      }
    }
    expect(Array.from(extractors.email(text))).toContainEqual({
      text: "qa@example.com",
      start: 3,
      end: 17,
    });
  });

  it("does not repeatedly scan a large block of at-signs", () => {
    const text = `pre ${"@".repeat(20000)} post qa@example.com`;
    expect(slices(text, extractors.email(text))).toEqual(["qa@example.com"]);
  });

  it("extracts many numeric candidates without linguistic segmentation", () => {
    const text = "4111111111111111, ".repeat(4000);
    const segment = vi.spyOn(Intl.Segmenter.prototype, "segment");
    try {
      expect(Array.from(extractors.numeric(text))).toHaveLength(4000);
      expect(segment).not.toHaveBeenCalled();
    } finally {
      segment.mockRestore();
    }
  });

  it("does not emit a valid card prefix within a longer grouped run", () => {
    const text = "4111 1111 1111 1111 2222";
    expect(slices(text, extractors.numeric(text))).not.toContain(
      "4111 1111 1111 1111"
    );
  });

  it("does not accept a prefix of a longer grouped IBAN", () => {
    const text = "IT60 X054 2811 1010 0000 0123 4567";
    expect(slices(text, extractors.alphanumeric(text))).not.toContain(
      "IT60 X054 2811 1010 0000 0123 456"
    );
  });
  it.each([
    ["email", "qa@example.com", "help@sample.it", "other@example.org"],
    ["numeric", "4111111111111111", "3494096457", "IT12345678901"],
    ["alphanumeric", "CA12345AA", "U1B123456C", "other42"],
  ] as const)(
    "interleaves %s clones with fallback/queued tokens and original UTF-16 spans",
    (family, one, two, other) => {
      const source = `😀 (${one}), / ${two}`;
      const alternate = `😀 / (${other})`;
      const first = extractors[family](source)[Symbol.iterator]();
      const second = extractors[family](alternate)[Symbol.iterator]();
      const expected = (text: string, value: string) => ({
        text: value,
        start: text.indexOf(value),
        end: text.indexOf(value) + value.length,
      });
      expect(first.next()).toEqual({
        value: expected(source, one),
        done: false,
      });
      expect(second.next()).toEqual({
        value: expected(alternate, other),
        done: false,
      });
      // Another scan can run while both family iterators are paused.
      expect(Array.from(extractEmailCandidates("qa@example.com"))).toEqual([
        { text: "qa@example.com", start: 0, end: 14 },
      ]);
      expect(first.next()).toEqual({
        value: expected(source, two),
        done: false,
      });
      expect(second.next().done).toBe(true);
      expect(first.next().done).toBe(true);
    }
  );

  it("isolates interleaved lexer invocations and skips neutral fallback", () => {
    const first = extractNumericCandidates("4111111111111111, 3494096457")[
      Symbol.iterator
    ]();
    const second = extractNumericCandidates("IT12345678901")[Symbol.iterator]();
    expect(first.next().value?.text).toBe("4111111111111111");
    expect(second.next().value?.text).toBe("IT12345678901");
    expect(first.next().value?.text).toBe("3494096457");
    expect(second.next().done).toBe(true);
    expect(first.next().done).toBe(true);
    expect(Array.from(extractNumericCandidates("testo neutro"))).toEqual([]);
  });
});
