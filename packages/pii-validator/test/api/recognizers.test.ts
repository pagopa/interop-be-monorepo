import moo from "moo";
import validator from "validator";
import { describe, expect, it, vi } from "vitest";

import { detectCategories } from "../../src/services/recognizers.js";

const lexerPrototype: moo.Lexer = Object.getPrototypeOf(
  moo.compile({ fallback: moo.fallback })
);

function captureScans(run: () => void): moo.Token[][] {
  const scans: moo.Token[][] = [];
  const clone = lexerPrototype.clone;
  const nextSpies: Array<{ mockRestore(): void }> = [];
  const spy = vi.spyOn(lexerPrototype, "clone").mockImplementation(function (
    this: moo.Lexer
  ) {
    const lexer = clone.call(this);
    const tokens: moo.Token[] = [];
    scans.push(tokens);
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
    run();
    return scans;
  } finally {
    nextSpies.forEach((next) => next.mockRestore());
    spy.mockRestore();
  }
}

describe("recognition families", () => {
  it("sanitizes failures from pointwise linguistic boundary checks", () => {
    const original = Intl.Segmenter.prototype.segment;
    const segment = vi
      .spyOn(Intl.Segmenter.prototype, "segment")
      .mockImplementation(function (this: Intl.Segmenter, text) {
        const segments = original.call(this, text);
        vi.spyOn(segments, "containing").mockImplementation(() => {
          throw new Error("PRIVATE_BOUNDARY_SENTINEL", {
            cause: new Error("PRIVATE_BOUNDARY_SENTINEL"),
          });
        });
        return segments;
      });
    try {
      try {
        detectCategories("CA12345AA");
        expect.fail("Expected sanitized failure");
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error)) throw error;
        expect(error.message).toBe("PII recognition failed");
        expect(error.cause).toBeUndefined();
        expect(error.stack).not.toContain("PRIVATE_BOUNDARY_SENTINEL");
      }
    } finally {
      segment.mockRestore();
    }
  });

  it("skips linguistic work for tokens shorter than the smallest alphanumeric category", () => {
    const segment = vi.spyOn(Intl.Segmenter.prototype, "segment");
    try {
      expect(detectCategories("a ".repeat(40000))).toEqual([]);
      expect(segment.mock.calls.length).toBe(0);
      expect(detectCategories("CA12345AA")).toEqual(["IT_CIE"]);
      expect(segment).toHaveBeenCalledTimes(1);
    } finally {
      segment.mockRestore();
    }
  });

  it("scans the alphanumeric family once for fiscal code, IBAN, CIE and licence", () => {
    const source =
      "RSSMRA80A01H501U CA12345AA U1B123456C IT60X0542811101000000123456 IT60 X054 2811 1010 0000 0123 456 CA12345AA RSSMRA80A01H501U";
    const scans = captureScans(() => {
      expect(detectCategories(source)).toEqual([
        "IT_FISCAL_CODE",
        "IT_IBAN_CODE",
        "IT_CIE",
        "IT_DRIVER_LICENSE",
      ]);
    });
    const alphanumeric = scans.filter((tokens) =>
      tokens.some(({ type }) => type === "alphanumericCandidate")
    );
    expect(alphanumeric).toHaveLength(1);
    expect(alphanumeric[0].map(({ text }) => text).join("")).toBe(source);
  });

  it("recognizes a grouped Italian IBAN through the shared family", () => {
    expect(
      detectCategories("Coordinate: IT60 X054 2811 1010 0000 0123 456.")
    ).toEqual(["IT_IBAN_CODE"]);
  });

  it.each([
    "IT60 X054 2811 1010 0000 0123 456 RSSMRA80A01H501U CA12345AA U1B123456C",
    "RSSMRA80A01H501U CA12345AA U1B123456C IT60 X054 2811 1010 0000 0123 456",
  ])(
    "recognizes grouped IBAN and adjacent document strategies: %s",
    (source) => {
      expect(detectCategories(source)).toEqual([
        "IT_FISCAL_CODE",
        "IT_IBAN_CODE",
        "IT_CIE",
        "IT_DRIVER_LICENSE",
      ]);
    }
  );

  it.each([
    "IT60 x054 2811 1010 0000 0123 456",
    "😀 IT60 X054 2811 1010 0000 0123 456\n",
    "IT60 X054 2811 1010 0000 0123 456 7890",
  ])("recognizes a supported grouped IBAN in free text: %j", (source) => {
    expect(detectCategories(source)).toContain("IT_IBAN_CODE");
  });

  it.each([
    "IT60 X054 2811 1010 0000 0123 457",
    "it60 X054 2811 1010 0000 0123 456",
    "It60 X054 2811 1010 0000 0123 456",
    "IT60 X0542 2811 1010 0000 0123 456",
    "IT60 X054 2811 1010 0000 456",
    "IT60 X054 2811 1010 0000 0123 4567",
    "IT60  X054 2811 1010 0000 0123 456",
    "IT60\tX054 2811 1010 0000 0123 456",
    "IT60\nX054 2811 1010 0000 0123 456",
    "IT60\u00a0X054 2811 1010 0000 0123 456",
    "IT60-X054-2811-1010-0000-0123-456",
  ])("rejects an unsupported grouped IBAN in free text: %j", (source) => {
    expect(detectCategories(source)).not.toContain("IT_IBAN_CODE");
  });

  it.each(["a", "漢", "𐐀", "١", "\u0301", "_", "prefix'"])(
    "rejects grouped IBAN recovery across a word boundary: %j",
    (adjacent) => {
      const grouped = "IT60 X054 2811 1010 0000 0123 456";
      expect(detectCategories(adjacent + grouped)).not.toContain(
        "IT_IBAN_CODE"
      );
      expect(detectCategories(grouped + adjacent)).not.toContain(
        "IT_IBAN_CODE"
      );
    }
  );

  it.each(['"qa"@example.com', "!@example.com"])(
    "preserves valid email local-part punctuation: %s",
    (text) => {
      expect(detectCategories(text)).toEqual(["EMAIL_ADDRESS"]);
    }
  );

  it.each([
    'Scrivi a ("qa"@example.com), grazie',
    "Scrivi a <!@example.com>.",
    'Scrivi a "!@example.com".',
  ])("recognizes email punctuation in prose: %s", (source) => {
    expect(detectCategories(source)).toEqual(["EMAIL_ADDRESS"]);
  });

  it.each(["qa@@example.com", "!@example..com", '"qa"@ example.com'])(
    "rejects malformed or split email addresses: %s",
    (source) => {
      expect(detectCategories(source)).not.toContain("EMAIL_ADDRESS");
    }
  );

  it("sanitizes library failures during email edge cleanup", () => {
    const sentinel = "PRIVATE_EMAIL_SENTINEL";
    const check = vi.spyOn(validator, "isEmail").mockImplementation(() => {
      throw new Error(sentinel, { cause: new Error(sentinel) });
    });
    let caught: unknown;
    try {
      detectCategories('"qa"@example.com');
    } catch (error) {
      caught = error;
      expect(check).toHaveBeenCalled();
    } finally {
      check.mockRestore();
    }
    expect(caught).toMatchObject({
      code: "piiRecognitionFailed",
      message: "PII recognition failed",
    });
    expect(caught).not.toHaveProperty("cause");
    expect(JSON.stringify(caught)).not.toContain(sentinel);
    expect(caught).toBeInstanceOf(Error);
    if (!(caught instanceof Error)) throw caught;
    expect(caught.stack).not.toContain(sentinel);
  });

  it("recognizes fiscal code", () => {
    expect(detectCategories("RSSMRA80A01H501U")).toEqual(["IT_FISCAL_CODE"]);
  });

  it("scans the numeric family once for all three categories", () => {
    const source = "12345678901, 4111111111111111, 3494096457";
    const scans = captureScans(() => {
      expect(detectCategories(source)).toEqual([
        "IT_VAT_CODE",
        "CREDIT_CARD",
        "IT_PHONE_NUMBER",
      ]);
    });
    const numeric = scans.filter((tokens) =>
      tokens.some(({ type }) => type === "numericCandidate")
    );
    expect(numeric).toHaveLength(1);
    expect(numeric[0].map(({ text }) => text).join("")).toBe(source);
  });
  it("shares each candidate, checks categories independently and orders unique results", () => {
    const candidate = { text: "synthetic", start: 0, end: 9 };
    const extract = vi.fn(() => [candidate, candidate]);
    const card = vi.fn(() => true);
    const vat = vi.fn(() => true);
    const phone = vi.fn(() => false);
    expect(
      detectCategories("synthetic", [
        {
          extract,
          validators: [
            { category: "IT_PHONE_NUMBER", check: phone },
            { category: "CREDIT_CARD", check: card },
            { category: "IT_VAT_CODE", check: vat },
          ],
        },
      ])
    ).toEqual(["IT_VAT_CODE", "CREDIT_CARD"]);
    expect(extract).toHaveBeenCalledExactlyOnceWith("synthetic");
    expect(card).toHaveBeenCalledExactlyOnceWith(candidate, "synthetic");
    expect(vat).toHaveBeenCalledExactlyOnceWith(candidate, "synthetic");
    expect(phone).toHaveBeenCalledTimes(2);
  });

  it.each(["creation", "iteration", "checker"])(
    "sanitizes %s failures including stack and cause",
    (stage) => {
      const sentinel = "PRIVATE_CORE_SENTINEL";
      const fail = () => {
        throw new Error(sentinel, { cause: new Error(sentinel) });
      };
      const candidate = { text: sentinel, start: 0, end: sentinel.length };
      const extract =
        stage === "creation"
          ? fail
          : function* () {
              yield candidate;
              if (stage === "iteration") fail();
            };
      try {
        detectCategories(sentinel, [
          {
            extract,
            validators: [
              {
                category: "EMAIL_ADDRESS",
                check: stage === "checker" ? fail : () => false,
              },
            ],
          },
        ]);
        expect.fail("Expected recognition failure");
      } catch (error) {
        expect(error).toBeInstanceOf(Error);
        if (!(error instanceof Error)) throw error;
        expect(error.message).toBe("PII recognition failed");
        expect(error.cause).toBeUndefined();
        expect(error.stack).not.toContain(sentinel);
      }
    }
  );
});
