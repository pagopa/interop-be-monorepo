import validator from "validator";
import { describe, expect, it, vi } from "vitest";

import {
  isCardCandidate,
  isCieCandidate,
  isItalianDriverLicenseCandidate,
  isEmailCandidate,
  isFiscalCodeCandidate,
  isIbanCandidate,
  isPhoneCandidate,
  isVatCandidate,
} from "../../src/services/categoryValidators.js";

const candidate = (text: string) => ({ text, start: 0, end: text.length });

describe("category validators", () => {
  it.each([
    ["RSSMRA80A01H501U", true],
    ["rssmra80a01h501u", true],
    ["RSSMRA80A01H50MU", true],
    ["RSSMRA80A01H501Z", false],
    ["RSSMRA80 A01H501U", false],
    ["12345678901", false],
    ["xRSSMRA80A01H501U", false],
    ["RSSMRA80A01H501Ux", false],
  ] as const)("validates fiscal code %s: %s", (text, expected) => {
    const value = Object.freeze(candidate(text));
    expect(isFiscalCodeCandidate(value)).toBe(expected);
    expect(value.text).toBe(text);
  });

  it("delegates fiscal code policy to the public checker without normalization", () => {
    const check = vi.spyOn(validator, "isTaxID").mockReturnValue(true);
    try {
      expect(isFiscalCodeCandidate(candidate("untouched"))).toBe(true);
      expect(check).toHaveBeenCalledExactlyOnceWith("untouched", "it-IT");
    } finally {
      check.mockRestore();
    }
  });

  it.each([
    ["CA12345AA", true],
    ["ca12345aa", true],
    ["CA00000AA", false],
    // The library excludes only the exact uppercase placeholder.
    ["ca00000aa", true],
    ["AA12345AA", false],
    ["CA123456AA", false],
  ] as const)("validates CIE %s: %s", (text, expected) => {
    const value = Object.freeze(candidate(text));
    expect(isCieCandidate(value)).toBe(expected);
    expect(value.text).toBe(text);
  });

  it("calls the public CIE checker with the exact original candidate", () => {
    const check = vi.spyOn(validator, "isIdentityCard").mockReturnValue(true);
    try {
      expect(isCieCandidate(candidate("untouched"))).toBe(true);
      expect(check).toHaveBeenCalledExactlyOnceWith("untouched", "IT");
    } finally {
      check.mockRestore();
    }
  });

  it.each([
    "U11234567A",
    "U1B123456C",
    "U1Z000000I",
    "U1K711J11M",
    "U1H00B000C",
    "U1BC00001X",
    "U1V123456C",
    "MI1234567A",
    "AA0123456B",
    "U1A123456C",
    "U1I123456C",
    "U1O123456C",
    "U1Q123456C",
    "U1T86I309C",
    "U1QA00001X",
    "U1H00A000B",
  ])("recognizes a supported Italian licence format: %s", (text) => {
    expect(
      isItalianDriverLicenseCandidate(Object.freeze(candidate(text)))
    ).toBe(true);
  });

  it.each([
    "U1123456A",
    "U112345678A",
    "U112345671",
    "U2B123456C",
    "U1B12345O6C",
    "U1B1234567",
    "71C68F093D",
    "M11234567A",
    "MI123456A",
    "MI12345678",
    "MI123456AB",
    "mi1234567a",
    "u1b123456c",
    "U1 B123456 C",
    "U1B-123456C",
    "U1B123456C\n",
    "xU1B123456C",
    "U1B123456Cx",
    "U1B123456C\r\n",
    "U1B123456C😀",
  ])(
    "rejects a candidate outside the supported licence formats: %s",
    (text) => {
      expect(isItalianDriverLicenseCandidate(candidate(text))).toBe(false);
    }
  );

  it.each([
    ["IT60X0542811101000000123456", true],
    ["IT60x0542811101000000123456", true],
    ["IT60 X054 2811 1010 0000 0123 456", true],
    ["IT60 x054 2811 1010 0000 0123 456", true],
    ["IT60 X054 2811 1010 0000 0123 457", false],
    ["DE89370400440532013000", false],
    ["DE89 3704 0044 0532 0130 00", false],
    ["it60X0542811101000000123456", false],
    ["It60X0542811101000000123456", false],
    ["it60 X054 2811 1010 0000 0123 456", false],
    ["It60 X054 2811 1010 0000 0123 456", false],
    ["IT60X0542811101000000123456\n", false],
    ["IT60 X054 2811 1010 0000 0123 456\n", false],
    ["IT60 X054 2811 1010 0000 0123 456\r", false],
    ["IT60 X054 2811 1010 0000 0123 456\r\n", false],
    ["IT60 X054 2811 1010 0000 0123 456 ", false],
    [" IT60 X054 2811 1010 0000 0123 456", false],
    ["IT60  X054 2811 1010 0000 0123 456", false],
    ["IT60\tX054 2811 1010 0000 0123 456", false],
    ["IT60\nX054 2811 1010 0000 0123 456", false],
    ["IT60\u00a0X054 2811 1010 0000 0123 456", false],
    ["IT60-X054-2811-1010-0000-0123-456", false],
    ["IT60 X0542811 1010 0000 0123 456", false],
    ["IT60 X054 2811 1010 0000 0123 4567", false],
    ["IT60 X054 2811 1010 0000 0123 456x", false],
  ] as const)(
    "validates Italian IBAN representation %j: %s",
    (text, expected) => {
      const value = Object.freeze(candidate(text));
      expect(isIbanCandidate(value)).toBe(expected);
      expect(isIbanCandidate(value)).toBe(expected);
      expect(value).toEqual({ text, start: 0, end: text.length });
    }
  );

  it("delegates the original grouped IBAN and country policy to the library", () => {
    const value = Object.freeze(candidate("IT60 X054 2811 1010 0000 0123 456"));
    const check = vi.spyOn(validator, "isIBAN").mockReturnValue(true);
    try {
      expect(isIbanCandidate(value)).toBe(true);
      expect(check).toHaveBeenCalledExactlyOnceWith(value.text, {
        whitelist: ["IT"],
      });
    } finally {
      check.mockRestore();
    }
  });

  it("rejects unsupported IBAN representations before invoking the library", () => {
    const check = vi.spyOn(validator, "isIBAN").mockReturnValue(true);
    try {
      expect(
        isIbanCandidate(candidate("IT60\tX054 2811 1010 0000 0123 456"))
      ).toBe(false);
      expect(check).not.toHaveBeenCalled();
    } finally {
      check.mockRestore();
    }
  });
  it.each([
    [isEmailCandidate, "qa@example.com", "qa@"],
    [isVatCandidate, "IT123 456 78903", "IT123"],
    [isCardCandidate, "4111 1111 1111 1111", "4111 1111 1111 1112"],
    [
      isIbanCandidate,
      "IT60X0542811101000000123456",
      "IT60X0542811101000000123457",
    ],
  ])("checks a whole candidate with %s", (check, valid, invalid) => {
    expect(check(candidate(valid))).toBe(true);
    expect(check(candidate(invalid))).toBe(false);
  });

  it.each([
    isFiscalCodeCandidate,
    isCieCandidate,
    isItalianDriverLicenseCandidate,
  ])(
    "keeps the grouped IBAN outside the other document strategy: %s",
    (check) => {
      expect(
        check(Object.freeze(candidate("IT60 X054 2811 1010 0000 0123 456")))
      ).toBe(false);
    }
  );

  it("normalizes only ASCII spaces in Italian mobiles", () => {
    expect(isPhoneCandidate(candidate("+39  349 409 6457"))).toBe(true);
    expect(isPhoneCandidate(candidate("349\t4096457"))).toBe(false);
    expect(isPhoneCandidate(candidate("0612345678"))).toBe(false);
  });

  it.each([
    "12345678903",
    "00000000000",
    "00000000109",
    "00000001008",
    "00000005009",
    "00000009001",
    "23000410003",
    "00000000018",
  ])("accepts only the matching Italian VAT check digit for %s", (valid) => {
    for (const digit of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]) {
      const value = Object.freeze(candidate(`${valid.slice(0, 10)}${digit}`));
      expect(isVatCandidate(value)).toBe(digit === Number(valid[10]));
    }
  });

  it.each([
    ["IT12345678903", true],
    ["123 456 78903", true],
    ["IT123 456 78903", true],
    ["IT  123 456 78903", true],
    ["IT00000000000", true],
    ["23000410006", false],
    ["00000000019", false],
    ["12345678901", false],
    ["IT123 456 78901", false],
    ["IT123", false],
    ["123456789032", false],
    ["it12345678903", false],
    ["DE12345678903", false],
    ["123\t45678903", false],
    ["123-456-78903", false],
  ] as const)("validates Italian VAT candidate %j: %s", (text, expected) => {
    const value = Object.freeze(candidate(text));
    expect(isVatCandidate(value)).toBe(expected);
    expect(value).toEqual({ text, start: 0, end: text.length });
  });

  it("preserves a library rejection even when the VAT checksum matches", () => {
    const check = vi.spyOn(validator, "isVAT").mockReturnValue(false);
    try {
      expect(isVatCandidate(candidate("IT123 456 78903"))).toBe(false);
      expect(check).toHaveBeenCalledExactlyOnceWith("IT12345678903", "IT");
    } finally {
      check.mockRestore();
    }
  });

  it("calls the public checker lazily after import without mutating the candidate", () => {
    const value = Object.freeze(candidate("IT123 456 78903"));
    const check = vi.spyOn(validator, "isVAT").mockReturnValue(true);
    try {
      expect(isVatCandidate(value)).toBe(true);
      expect(check).toHaveBeenCalledWith("IT12345678903", "IT");
      expect(value.text).toBe("IT123 456 78903");
    } finally {
      check.mockRestore();
    }
  });
});
