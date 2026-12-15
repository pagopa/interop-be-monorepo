import { describe, expect, it } from "vitest";

import {
  BardsAiDecoder,
  tokenOffsets,
} from "../../src/services/bardsAi/decoder.js";

type DecoderOptions = ConstructorParameters<typeof BardsAiDecoder>[0];
function fixture(
  text: string,
  tokens: string[],
  labels: string[],
  winner: string,
  calls: number[] = []
): BardsAiDecoder {
  const ids = tokens.map((_, index) => index + 10);
  const vocab = new Map(tokens.map((token, index) => [token, ids[index]]));
  vocab.set("<bos>", 1);
  vocab.set("<eos>", 2);
  const tokenizer: DecoderOptions["tokenizer"] = {
    encode: (value, options) => {
      expect(value).toBe(text);
      expect(options).toEqual({ add_special_tokens: false });
      return ids;
    },
    get_vocab: () => vocab,
  };
  const model: DecoderOptions["model"] = Object.assign(
    async ({ input_ids }: Parameters<DecoderOptions["model"]>[0]) => {
      const rows = input_ids.dims[1];
      calls.push(rows);
      const data = new Float32Array(rows * labels.length).fill(-20);
      for (let row = 1; row < rows - 1; row++)
        data[row * labels.length + labels.indexOf(winner)] = 20;
      return { logits: { data } };
    },
    {
      config: {
        id2label: Object.fromEntries(
          labels.map((label, index) => [index, label])
        ),
      },
    }
  );
  return new BardsAiDecoder({ tokenizer, model });
}

describe("BardsAI decoder port", () => {
  it("decodes native PERSON_NAME from a dynamic 71-label catalog", async () => {
    const types = Array.from({ length: 35 }, (_, i) =>
      i === 0 ? "PERSON_NAME" : `TYPE_${i}`
    );
    const labels = [
      "O",
      ...types.flatMap((type) => [`B-${type}`, `I-${type}`]),
    ];
    const decoder = fixture("Ada", ["Ada"], labels, "B-PERSON_NAME");
    expect(await decoder.predict("Ada")).toEqual([
      { start: 0, end: 3, label: "PERSON_NAME", text: "Ada" },
    ]);
  });
  it("keeps PoC 510-token windows and 128-token overlap", async () => {
    const calls: number[] = [];
    const decoder = fixture(
      "a".repeat(900),
      Array.from({ length: 900 }, () => "a"),
      ["O", "B-PERSON_NAME", "I-PERSON_NAME"],
      "O",
      calls
    );
    expect(await decoder.predict("a".repeat(900))).toEqual([]);
    expect(calls).toEqual([512, 512, 138]);
  });
  it("preserves email overlap correction and avoids inference on whitespace", async () => {
    const calls: number[] = [];
    const text = "ada@example.com";
    const decoder = fixture(
      text,
      [text],
      ["O", "B-PERSON_NAME", "I-PERSON_NAME"],
      "B-PERSON_NAME",
      calls
    );
    expect(await decoder.predict(text)).toEqual([
      { start: 0, end: text.length, label: "EMAIL_ADDRESS", text },
    ]);
    expect(await decoder.predict("  \n")).toEqual([]);
    expect(calls).toHaveLength(1);
  });
  it.each(["PHONE_NUMBER", "PERSON_IDENTIFIER", "PAYMENT_CARD"])(
    "keeps native %s format filtering",
    async (label) => {
      const decoder = fixture(
        "abcdef",
        ["abcdef"],
        ["O", `B-${label}`, `I-${label}`],
        `B-${label}`
      );
      expect(await decoder.predict("abcdef")).toEqual([]);
    }
  );
  it.each([
    new Float32Array(),
    new Float32Array(9).fill(Number.NaN),
    new Float32Array(8),
  ])("rejects malformed or non-finite logits %#", async (data) => {
    const tokenizer: DecoderOptions["tokenizer"] = {
      encode: () => [10],
      get_vocab: () =>
        new Map([
          ["<bos>", 1],
          ["<eos>", 2],
          ["Ada", 10],
        ]),
    };
    const model = Object.assign(async () => ({ logits: { data } }), {
      config: { id2label: { 0: "O", 1: "B-PERSON_NAME", 2: "I-PERSON_NAME" } },
    });
    await expect(
      new BardsAiDecoder({ tokenizer, model }).predict("Ada")
    ).rejects.toThrow("Invalid model logits");
  });
  it("reconstructs Metaspace and emoji byte fallback offsets in UTF-16", () => {
    expect(
      tokenOffsets("Ciao 🙂 Ada", [
        "▁Ciao",
        "▁",
        "<0xF0>",
        "<0x9F>",
        "<0x99>",
        "<0x82>",
        "▁Ada",
      ])
    ).toEqual([
      [0, 4],
      [4, 5],
      [5, 7],
      [5, 7],
      [5, 7],
      [5, 7],
      [7, 11],
    ]);
  });
});
