import { describe, expect, it, vi } from "vitest";

import { detectionServiceBuilder } from "../../src/services/detectionService.js";

const detectionService = detectionServiceBuilder();

it("maps injected PERSON_NAME entities to one private category", async () => {
  const analyzeText = vi.fn().mockResolvedValue([
    { label: "PERSON_NAME", start: 0, end: 5 },
    { label: "PERSON_NAME", start: 6, end: 11 },
  ]);
  const service = detectionServiceBuilder({ analyzeText });
  await expect(
    service.detect({ fields: [{ fieldId: "name", text: "Mario Rossi" }] })
  ).resolves.toEqual({
    results: [{ fieldId: "name", detectedCategories: ["PERSON_NAME"] }],
  });
  expect(analyzeText).toHaveBeenCalledExactlyOnceWith("Mario Rossi");
});

describe("batch-wide deterministic funnel", () => {
  it("discards an expired batch and does not start its remaining fields", async () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const analyzeText = vi.fn(async () => {
      now += 2_500;
      return [{ label: "PERSON_NAME" as const, start: 0, end: 3 }];
    });
    const service = detectionServiceBuilder({ analyzeText });
    try {
      await expect(
        service.detect({
          fields: [
            { fieldId: "first", text: "Ada" },
            { fieldId: "later", text: "Testo neutro" },
          ],
        })
      ).rejects.toMatchObject({ code: "bardsAiUnavailable" });
      expect(analyzeText.mock.calls).toEqual([["Ada"]]);
    } finally {
      clock.mockRestore();
    }
  });

  it("keeps the only slot occupied after cancellation until the active field settles", async () => {
    let release!: (value: []) => void;
    const pending = new Promise<[]>((resolve) => {
      release = resolve;
    });
    const analyzeText = vi
      .fn()
      .mockReturnValueOnce(pending)
      .mockResolvedValue([]);
    const service = detectionServiceBuilder({ analyzeText });
    const controller = new AbortController();
    const first = service.detect(
      {
        fields: [
          { fieldId: "first", text: "Ada" },
          { fieldId: "later", text: "Testo neutro" },
        ],
      },
      controller.signal
    );
    const cancelled = first.catch((error: unknown) => error);
    const next = { fields: [{ fieldId: "next", text: "Testo neutro" }] };
    controller.abort();
    try {
      await expect(service.detect(next)).rejects.toMatchObject({
        code: "bardsAiUnavailable",
      });
      await expect(
        service.detect({
          fields: [{ fieldId: "email", text: "qa@example.com" }],
        })
      ).resolves.toEqual({
        results: [{ fieldId: "email", detectedCategories: ["EMAIL_ADDRESS"] }],
      });
      expect(analyzeText.mock.calls).toEqual([["Ada"]]);
    } finally {
      release([]);
      await cancelled;
    }
    await expect(cancelled).resolves.toMatchObject({
      code: "bardsAiUnavailable",
    });
    await expect(service.detect(next)).resolves.toEqual({
      results: [{ fieldId: "next", detectedCategories: [] }],
    });
  });

  it("does not start later fields after an NLP failure and admits the next batch", async () => {
    const analyzeText = vi
      .fn()
      .mockResolvedValue([])
      .mockRejectedValueOnce(new Error("synthetic failure"));
    const service = detectionServiceBuilder({ analyzeText });
    await expect(
      service.detect({
        fields: [
          { fieldId: "first", text: "Ada" },
          { fieldId: "second", text: "Testo neutro" },
        ],
      })
    ).rejects.toMatchObject({ code: "bardsAiInferenceFailed" });
    expect(analyzeText.mock.calls).toEqual([["Ada"]]);
    await expect(
      service.detect({ fields: [{ fieldId: "next", text: "Testo neutro" }] })
    ).resolves.toEqual({
      results: [{ fieldId: "next", detectedCategories: [] }],
    });
  });

  it.each([false, true])(
    "skips all NLP for a deterministic positive anywhere (positive first: %s)",
    async (positiveFirst) => {
      const analyzeText = vi.fn().mockRejectedValue(new Error("must not run"));
      const long = { fieldId: "long", text: "neutro ".repeat(600) };
      const positive = { fieldId: "contact", text: "qa@example.com" };
      const fields = positiveFirst ? [positive, long] : [long, positive];
      const input = {
        fields: [...fields, { fieldId: "card", text: "4111111111111111" }],
      };
      await expect(
        detectionServiceBuilder({ analyzeText }).detect(input)
      ).resolves.toEqual(await detectionServiceBuilder().detect(input));
      expect(analyzeText).not.toHaveBeenCalled();
    }
  );

  it("never invokes NLP for an entirely empty batch", async () => {
    const analyzeText = vi.fn().mockRejectedValue(new Error("must not run"));
    await expect(
      detectionServiceBuilder({ analyzeText }).detect({
        fields: [{ fieldId: "empty", text: "" }],
      })
    ).resolves.toEqual({
      results: [{ fieldId: "empty", detectedCategories: [] }],
    });
    expect(analyzeText).not.toHaveBeenCalled();
  });

  it("sanitizes an injected NLP failure after a prior field succeeded", async () => {
    const sentinel = "PRIVATE_NLP_SENTINEL";
    const analyzeText = vi
      .fn()
      .mockResolvedValueOnce([{ label: "PERSON_NAME", start: 0, end: 3 }])
      .mockRejectedValueOnce(
        new Error(sentinel, { cause: new Error(sentinel) })
      );
    const failure: unknown = await detectionServiceBuilder({ analyzeText })
      .detect({
        fields: [
          { fieldId: "first", text: "Ada" },
          { fieldId: "second", text: sentinel },
        ],
      })
      .catch((error: unknown) => error);
    expect(analyzeText.mock.calls).toEqual([["Ada"], [sentinel]]);
    expect(failure).toMatchObject({
      code: "bardsAiInferenceFailed",
      detail: "BardsAI inference failed",
    });
    expect(failure).not.toHaveProperty("cause");
    expect(failure).not.toHaveProperty("results");
    expect(failure).toBeInstanceOf(Error);
    if (!(failure instanceof Error))
      throw new Error("Expected sanitized error");
    expect(failure.message).toBe("BardsAI inference failed");
    expect(failure.stack).not.toContain(sentinel);
  });

  it("analyzes only nonempty fields of an all-negative batch in order", async () => {
    const analyzeText = vi
      .fn()
      .mockResolvedValue([])
      .mockResolvedValueOnce([{ label: "LOCATION", start: 0, end: 4 }])
      .mockResolvedValueOnce([{ label: "PERSON_NAME", start: 0, end: 3 }]);
    const service = detectionServiceBuilder({ analyzeText });
    await expect(
      service.detect({
        fields: [
          { fieldId: "neutral", text: "Testo neutro" },
          { fieldId: "empty", text: "" },
          { fieldId: "name", text: "Ada" },
        ],
      })
    ).resolves.toEqual({
      results: [
        { fieldId: "neutral", detectedCategories: [] },
        { fieldId: "empty", detectedCategories: [] },
        { fieldId: "name", detectedCategories: ["PERSON_NAME"] },
      ],
    });
    expect(analyzeText.mock.calls).toEqual([["Testo neutro"], ["Ada"]]);
  });
});

it("builds distinct services with equivalent independent batch results", async () => {
  const first = detectionServiceBuilder();
  const second = detectionServiceBuilder();
  expect(first).not.toBe(second);
  const request = {
    fields: [
      { fieldId: "email", text: "qa@example.com" },
      { fieldId: "empty", text: "" },
      { fieldId: "card", text: "4111111111111111" },
    ],
  };
  const expected = {
    results: [
      { fieldId: "email", detectedCategories: ["EMAIL_ADDRESS"] },
      { fieldId: "empty", detectedCategories: [] },
      { fieldId: "card", detectedCategories: ["CREDIT_CARD"] },
    ],
  };
  expect(await first.detect(request)).toEqual(expected);
  expect(await second.detect(request)).toEqual(expected);
});

async function categories(text: string) {
  const response = await detectionService.detect({
    fields: [{ fieldId: "example", text }],
  });
  return response.results[0].detectedCategories;
}

describe("service lexer lifecycle", () => {
  it("keeps service import/build cold and shares exactly three shapes across nonempty batches and builders", async () => {
    vi.resetModules();
    const coldMoo = (await import("moo")).default;
    const compile = vi.spyOn(coldMoo, "compile");
    try {
      const { detectionServiceBuilder } =
        await import("../../src/services/detectionService.js");
      const first = detectionServiceBuilder();
      const second = detectionServiceBuilder();
      expect(compile).not.toHaveBeenCalled();
      const request = {
        fields: [
          { fieldId: "contact", text: "qa@example.com" },
          { fieldId: "phone", text: "3494096457" },
          { fieldId: "document", text: "CA12345AA" },
        ],
      };
      const expected = {
        results: [
          { fieldId: "contact", detectedCategories: ["EMAIL_ADDRESS"] },
          { fieldId: "phone", detectedCategories: ["IT_PHONE_NUMBER"] },
          { fieldId: "document", detectedCategories: ["IT_CIE"] },
        ],
      };
      await expect(first.detect(request)).resolves.toEqual(expected);
      expect(compile.mock.calls.map(([rules]) => Object.keys(rules))).toEqual([
        ["emailCandidate", "fallback"],
        ["numericCandidate", "fallback"],
        ["alphanumericCandidate", "fallback"],
      ]);
      await expect(first.detect(request)).resolves.toEqual(expected);
      await expect(second.detect(request)).resolves.toEqual(expected);
      await expect(detectionServiceBuilder().detect(request)).resolves.toEqual(
        expected
      );
      expect(compile).toHaveBeenCalledTimes(3);
    } finally {
      compile.mockRestore();
      vi.resetModules();
    }
  });

  it("never compiles for a cold service batch containing only empty text", async () => {
    vi.resetModules();
    const coldMoo = (await import("moo")).default;
    const compile = vi.spyOn(coldMoo, "compile");
    try {
      const { detectionServiceBuilder } =
        await import("../../src/services/detectionService.js");
      await expect(
        detectionServiceBuilder().detect({
          fields: [{ fieldId: "empty", text: "" }],
        })
      ).resolves.toEqual({
        results: [{ fieldId: "empty", detectedCategories: [] }],
      });
      expect(compile).not.toHaveBeenCalled();
    } finally {
      compile.mockRestore();
      vi.resetModules();
    }
  });
});

describe("deterministic detection", () => {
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
    "recognizes emails surrounded by whitespace %# without joining split addresses",
    async (separator) => {
      expect(
        await categories(`Scrivi a${separator}qa@example.com${separator}grazie`)
      ).toEqual(["EMAIL_ADDRESS"]);
      expect(await categories(`qa@${separator}example.com`)).toEqual([]);
    }
  );

  it("detects an email in prose and returns only detected categories", async () => {
    expect(await categories("Scrivi a qa@example.com, per favore.")).toEqual([
      "EMAIL_ADDRESS",
    ]);
  });

  it("returns no categories for neutral or empty prose", async () => {
    expect(await categories("Testo sintetico neutro.")).toEqual([]);
    expect(await categories("")).toEqual([]);
  });

  it.each([
    ["IT_PHONE_NUMBER", "3494096457"],
    ["IT_VAT_CODE", "12345678901"],
    ["CREDIT_CARD", "4111111111111111"],
  ] as const)(
    "recognizes %s next to non-numeric characters",
    async (category, value) => {
      for (const adjacent of ["abc", "漢", "Ω", "𐐀", "_", "\u0301", "!"]) {
        for (const source of [
          adjacent + value,
          value + adjacent,
          adjacent + value + adjacent,
        ]) {
          expect(await categories(source)).toContain(category);
        }
      }
    }
  );

  it.each([
    ["IT_PHONE_NUMBER", "é123456 3494096457"],
    ["CREDIT_CARD", "Ω123456 4111111111111111"],
  ] as const)(
    "keeps the complete grouped numeric run for %s",
    async (category, text) => {
      expect(await categories(text)).not.toContain(category);
    }
  );

  it("does not recover a phone substring from a longer contiguous run", async () => {
    expect(await categories("abc99349409645788xyz")).not.toContain(
      "IT_PHONE_NUMBER"
    );
  });

  it.each([
    "CA12345AA",
    "U1B123456C",
    "IT60X0542811101000000123456",
    "RSSMRA80A01H501U",
  ])(
    "keeps Unicode-attached identifiers whole before category validation: %s",
    async (identifier) => {
      for (const adjacent of ["漢", "𐐀", "\u0301", "١"]) {
        for (const source of [adjacent + identifier, identifier + adjacent]) {
          const result = await categories(source);
          expect(result).not.toContain("IT_CIE");
          expect(result).not.toContain("IT_DRIVER_LICENSE");
          expect(result).not.toContain("IT_IBAN_CODE");
          expect(result).not.toContain("IT_FISCAL_CODE");
        }
      }
    }
  );

  it.each([
    ["IT_FISCAL_CODE", "RSSMRA80A01H501U", true],
    ["IT_FISCAL_CODE", "rssmra80a01h501u", true],
    ["IT_FISCAL_CODE", "RSSMRA80A01H50MU", true],
    ["IT_FISCAL_CODE", "CF: (RSSMRA80A01H501U).", true],
    ["IT_FISCAL_CODE", "RSSMRA80A01H501Z", false],
    ["IT_FISCAL_CODE", "RSSMRA80 A01H501U", false],
    ["IT_FISCAL_CODE", "xRSSMRA80A01H501U", false],
    ["IT_FISCAL_CODE", "RSSMRA80A01H501Ux", false],
    ["IT_FISCAL_CODE", "RSSMRA80A01H501U_suffix", false],
    ["IT_CIE", "CA12345AA", true],
    ["IT_CIE", "ca12345aa", true],
    ["IT_CIE", "CA00000AA", false],
    ["IT_CIE", "CA123456AA", false],
    ["IT_CIE", "xCA12345AA", false],
    ["IT_CIE", "éCA12345AA", false],
    ["IT_CIE", "CA12345AA_foo", false],
    ["IT_CIE", "CA12345AA\u0301", false],
    ["IT_DRIVER_LICENSE", "U11234567A", true],
    ["IT_DRIVER_LICENSE", "U1B123456C", true],
    ["IT_DRIVER_LICENSE", "U1 B123456 C", false],
    ["IT_DRIVER_LICENSE", "éU1B123456C", false],
    ["IT_DRIVER_LICENSE", "U1B123456C_suffix", false],
    ["IT_DRIVER_LICENSE", "U1I123456C", true],
    ["IT_DRIVER_LICENSE", "Patente di prova: U1K711J11M", true],
    ["IT_DRIVER_LICENSE", "Patente: MI1234567A.", true],
    ["IT_DRIVER_LICENSE", "Patente di prova: U1QA00001X", true],
    ["IT_DRIVER_LICENSE", "u1b123456c", false],
    ["IT_IBAN_CODE", "DE89370400440532013000", false],
    ["IT_IBAN_CODE", "it60X0542811101000000123456", false],
    ["EMAIL_ADDRESS", "contatto: qa@example.com/alt", true],
    ["EMAIL_ADDRESS", "contatto: qa@example.com/", true],
    ["EMAIL_ADDRESS", "qa@example.com/alt help@sample.it", true],
    ["EMAIL_ADDRESS", "qa@ example.com", false],
    ["IT_IBAN_CODE", "IT60-X054-2811-1010-0000-0123-456", false],
    ["IT_IBAN_CODE", "IT60 X054 2811 1010 0000 0123 4567", false],
    ["IT_VAT_CODE", "IT 1234567890A", false],
    ["CREDIT_CARD", "4111 1111 1111 1112", false],
    ["IT_PHONE_NUMBER", "telefono fisso 0612345678", false],
    ["IT_PHONE_NUMBER", "333 1234567 999", false],
    ["EMAIL_ADDRESS", "foo!bar@example.com", true],
    ["EMAIL_ADDRESS", "a#b@example.com", true],
    ["EMAIL_ADDRESS", "é@example.com", true],
    ["IT_IBAN_CODE", "IT60X0542811101000000123456", true],
    ["IT_IBAN_CODE", "IT60X0542811101000000123456A", false],
    ["IT_IBAN_CODE", "IT60 X054 2811 1010 0000 0123 456", true],
    ["CREDIT_CARD", "4111111111111111", true],
    ["CREDIT_CARD", "41111111111111112", false],
    ["CREDIT_CARD", "4111 1111 1111 1111", true],
    ["IT_PHONE_NUMBER", "349 409 6457", true],
    ["IT_PHONE_NUMBER", "+39  349 409 6457", true],
    ["IT_PHONE_NUMBER", "3494096457", true],
    ["IT_PHONE_NUMBER", "+39 3494096457", true],
    ["IT_PHONE_NUMBER", "349-4096457", false],
    ["IT_PHONE_NUMBER", "34940964571", false],
    ["IT_VAT_CODE", "IT12345678901", true],
    ["IT_VAT_CODE", "12345678901", true],
    ["IT_VAT_CODE", "a12345678901b", true],
    ["IT_VAT_CODE", "123 456 78901", true],
    ["IT_VAT_CODE", "IT123 456 78901", true],
    ["IT_VAT_CODE", "é12345678901", true],
    ["IT_VAT_CODE", "12345678901é", true],
    ["IT_VAT_CODE", "IT12345678901A", true],
    ["IT_VAT_CODE", "12345678901 2", false],
    ["IT_VAT_CODE", "12345678901-2", false],
    ["IT_VAT_CODE", "12345678901/2", false],
    ["IT_VAT_CODE", "+12345678901", false],
    ["IT_VAT_CODE", "123456789012", false],
  ] as const)("recognizes %s in %s: %s", async (category, text, expected) => {
    expect((await categories(text)).includes(category)).toBe(expected);
  });

  it.each([
    "4111111111111111 2222",
    "4111111111111111-2222",
    "4111111111111111/2222",
    "4111111111111111\u00a02222",
  ])(
    "rejects a compact card prefix followed by a numeric group: %s",
    async (text) => {
      expect(await categories(text)).not.toContain("CREDIT_CARD");
    }
  );

  it.each([["IT_PHONE_NUMBER", "1: +39 3494096457"]] as const)(
    "preserves %s after unrelated context: %s",
    async (category, text) => {
      expect(await categories(text)).toContain(category);
    }
  );

  it("classifies overlapping categories independently", async () => {
    const result = await categories(
      "qa@example.com; 4111111111111111; IT60X0542811101000000123456; 3494096457; U1T86I309C"
    );
    expect(result).toEqual([
      "EMAIL_ADDRESS",
      "IT_IBAN_CODE",
      "CREDIT_CARD",
      "IT_PHONE_NUMBER",
      "IT_DRIVER_LICENSE",
    ]);
  });

  it.each([
    "+39\t3494096457",
    "+39-3494096457",
    "+39\n3494096457",
    "+39–3494096457",
    "+39/3494096457",
    "+39:3494096457",
    "+39)3494096457",
    "+39\u00a03494096457",
  ])(
    "recognizes a separate bare mobile after a nonnumeric separator: %s",
    async (text) => {
      expect(await categories(text)).toContain("IT_PHONE_NUMBER");
    }
  );

  it.each(["+39 3494096457 9", "+39 3494096457\u00a09"])(
    "rejects a mobile candidate followed by an extra numeric group: %s",
    async (text) => {
      expect(await categories(text)).not.toContain("IT_PHONE_NUMBER");
    }
  );

  it("preserves batch order, identity and independent verdicts", async () => {
    expect(
      await detectionService.detect({
        fields: [
          { fieldId: "email", text: "qa@example.com" },
          { fieldId: "empty", text: "" },
          { fieldId: "card", text: "4111111111111111" },
        ],
      })
    ).toEqual({
      results: [
        { fieldId: "email", detectedCategories: ["EMAIL_ADDRESS"] },
        { fieldId: "empty", detectedCategories: [] },
        { fieldId: "card", detectedCategories: ["CREDIT_CARD"] },
      ],
    });
  });
});
