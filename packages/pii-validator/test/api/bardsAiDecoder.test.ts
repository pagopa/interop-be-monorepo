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
): (value?: string) => ReturnType<BardsAiDecoder["predict"]> {
  const ids = tokens.map((_, index) => index + 10);
  const vocab = new Map(tokens.map((token, index) => [token, ids[index]]));
  vocab.set("<bos>", 1);
  vocab.set("<eos>", 2);
  const model: DecoderOptions["model"] = async ({ input_ids }) => {
    const rows = input_ids.dims[1];
    calls.push(rows);
    const data = new Float32Array(rows * labels.length).fill(-20);
    for (let row = 1; row < rows - 1; row++)
      data[row * labels.length + labels.indexOf(winner)] = 20;
    return { logits: { data } };
  };
  const decoder = new BardsAiDecoder({ vocabulary: vocab, model, labels });
  return (value = text) => decoder.predict(value, ids);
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
    const predict = fixture("Ada", ["Ada"], labels, "B-PERSON_NAME");
    expect(await predict()).toEqual([
      { start: 0, end: 3, label: "PERSON_NAME" },
    ]);
  });
  it("keeps PoC 510-token windows and 128-token overlap", async () => {
    const calls: number[] = [];
    const predict = fixture(
      "a".repeat(900),
      Array.from({ length: 900 }, () => "a"),
      ["O", "B-PERSON_NAME", "I-PERSON_NAME"],
      "O",
      calls
    );
    expect(await predict()).toEqual([]);
    expect(calls).toEqual([512, 512, 138]);
  });
  it("suppresses a name overlapping an email without emitting the email", async () => {
    const calls: number[] = [];
    const text = "ada@example.com";
    const predict = fixture(
      text,
      [text],
      ["O", "B-PERSON_NAME", "I-PERSON_NAME"],
      "B-PERSON_NAME",
      calls
    );
    expect(await predict()).toEqual([]);
    expect(await predict("  \n")).toEqual([]);
    expect(calls).toHaveLength(1);
  });
  it("discards a winning non-person label rather than promoting PERSON_NAME", async () => {
    const predict = fixture(
      "123456",
      ["123456"],
      ["O", "B-PERSON_NAME", "B-PHONE_NUMBER"],
      "B-PHONE_NUMBER"
    );
    expect(await predict()).toEqual([]);
  });
  it.each([
    new Float32Array(),
    new Float32Array(9).fill(Number.NaN),
    new Float32Array(8),
  ])("rejects malformed or non-finite logits %#", async (data) => {
    const decoder = new BardsAiDecoder({
      vocabulary: { "<bos>": 1, "<eos>": 2, Ada: 10 },
      model: async () => ({ logits: { data } }),
      labels: ["O", "B-PERSON_NAME", "I-PERSON_NAME"],
    });
    await expect(decoder.predict("Ada", [10])).rejects.toThrow(
      "Invalid model logits"
    );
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
