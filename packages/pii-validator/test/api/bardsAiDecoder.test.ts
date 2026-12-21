import { describe, expect, it, vi } from "vitest";

import {
  BardsAiDecoder,
  tokenOffsets,
} from "../../src/services/bardsAi/decoder.js";

type DecoderOptions = ConstructorParameters<typeof BardsAiDecoder>[0];
function fixture(
  text: string,
  tokens: string[],
  labels: string[],
  scores: string | readonly (string | readonly number[])[],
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
    for (let row = 1; row < rows - 1; row++) {
      const score = typeof scores === "string" ? scores : scores[row - 1];
      const offset = row * labels.length;
      if (typeof score === "string") data[offset + labels.indexOf(score)] = 20;
      else data.set(score, offset);
    }
    return { logits: { data } };
  };
  const decoder = new BardsAiDecoder({ vocabulary: vocab, model, labels });
  return (value = text) => decoder.predict(value, ids);
}

function windowFixture(secondWindowLogits = new Float32Array(132)): {
  ids: number[];
  model: ReturnType<typeof vi.fn<DecoderOptions["model"]>>;
  predict: () => ReturnType<BardsAiDecoder["predict"]>;
} {
  const ids = Array.from({ length: 512 }, (_, index) => index + 10);
  const tokens = ids.map((id) => `T${id}`);
  const vocabulary = new Map([
    ["<bos>", 1],
    ["<eos>", 2],
    ...tokens.map((token, index) => [token, ids[index]] as const),
  ]);
  const model = vi
    .fn<DecoderOptions["model"]>()
    .mockResolvedValueOnce({ logits: { data: new Float32Array(512) } })
    .mockResolvedValueOnce({ logits: { data: secondWindowLogits } });
  const decoder = new BardsAiDecoder({ vocabulary, model, labels: ["O"] });
  return { ids, model, predict: () => decoder.predict(tokens.join(""), ids) };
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
  it("decodes array-like logits without invoking their then method", async () => {
    const values = new Float32Array([20, -20, -20, 20, 20, -20]);
    const then = vi.fn((resolve: (logits: ArrayLike<number>) => void) =>
      resolve(values)
    );
    const data = Object.assign(values.slice(), { then });
    const decoder = new BardsAiDecoder({
      vocabulary: { "<bos>": 1, "<eos>": 2, Ada: 10 },
      model: async () => ({ logits: { data } }),
      labels: ["O", "B-PERSON_NAME"],
    });

    expect(await decoder.predict("Ada", [10])).toEqual([
      { start: 0, end: 3, label: "PERSON_NAME" },
    ]);
    expect(then).not.toHaveBeenCalled();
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
  it("sends ordered overlapping windows with int64 special tokens and masks", async () => {
    const { ids, model, predict } = windowFixture();
    expect(await predict()).toEqual([]);
    expect(model).toHaveBeenCalledTimes(2);
    const bodies = [ids.slice(0, 510), ids.slice(382, 512)];
    for (const [
      index,
      [{ input_ids, attention_mask }],
    ] of model.mock.calls.entries()) {
      const expectedIds = [1n, ...bodies[index].map(BigInt), 2n];
      expect(input_ids.type).toBe("int64");
      expect(input_ids.dims).toEqual([1, expectedIds.length]);
      expect(input_ids.data).toEqual(BigInt64Array.from(expectedIds));
      expect(attention_mask.type).toBe("int64");
      expect(attention_mask.dims).toEqual([1, expectedIds.length]);
      expect(attention_mask.data).toEqual(
        new BigInt64Array(expectedIds.length).fill(1n)
      );
    }
  });
  it("rejects a NaN on the second window's BOS row", async () => {
    const data = new Float32Array(132);
    data[0] = Number.NaN;
    const { model, predict } = windowFixture(data);
    await expect(predict()).rejects.toThrow("Invalid model logits");
    expect(model).toHaveBeenCalledTimes(2);
  });
  const nameLabels = ["O", "B-PERSON_NAME", "I-PERSON_NAME"];
  const beginning = "B-PERSON_NAME";
  const continuation = "I-PERSON_NAME";
  const nameSpan = (
    start: number,
    end: number
  ): { start: number; end: number; label: string } => ({
    start,
    end,
    label: "PERSON_NAME",
  });

  it("combines overlap scores and maps the second-window tail to the original text", async () => {
    const words = Array.from(
      { length: 512 },
      (_, index) => `w${String(index).padStart(3, "0")}`
    );
    const text = words.join(" ");
    const ids = words.map((_, index) => index + 10);
    const vocabulary = new Map([
      ["<bos>", 1],
      ["<eos>", 2],
      ...words.map((word, index) => [word, ids[index]] as const),
    ]);
    const labels = ["O", beginning];
    // Both windows disagree on two overlap tokens; each wins once.
    const scoresFor = (first: number, length: number): Float32Array =>
      Float32Array.from(
        Array.from({ length: length + 2 }, (_, row) => {
          const index = first + row - 1;
          if (row > 0 && row <= length) {
            if (index === 382) return first === 0 ? [1, 0] : [0, 4];
            if (index === 384) return first === 0 ? [4, 0] : [0, 1];
            if (index === 511) return [0, 4];
          }
          return [4, 0];
        }).flat()
      );
    const model = vi
      .fn<DecoderOptions["model"]>()
      .mockResolvedValueOnce({ logits: { data: scoresFor(0, 510) } })
      .mockResolvedValueOnce({ logits: { data: scoresFor(382, 130) } });
    const decoder = new BardsAiDecoder({ vocabulary, model, labels });

    expect(await decoder.predict(text, ids)).toEqual([
      nameSpan(text.indexOf("w382"), text.indexOf("w382") + "w382".length),
      nameSpan(text.indexOf("w511"), text.length),
    ]);
  });

  it.each([
    { second: continuation, expected: [nameSpan(0, 9)] },
    { second: beginning, expected: [nameSpan(0, 3), nameSpan(4, 9)] },
  ])("decodes $second after B-PERSON_NAME", async ({ second, expected }) => {
    const predict = fixture("Ada Verdi", ["Ada", "▁Verdi"], nameLabels, [
      beginning,
      second,
    ]);
    expect(await predict()).toEqual(expected);
  });

  it.each([
    {
      title: "merges across a gap containing only allowed separators",
      gap: " ,-/.() ",
      second: continuation,
      expected: [nameSpan(0, 16)],
    },
    {
      title: "does not merge across a forbidden separator",
      gap: " ; ",
      second: continuation,
      expected: [nameSpan(0, 3), nameSpan(6, 11)],
    },
    {
      title: "starts a new span when the beginning mass is exactly 0.5",
      gap: " ,-/.() ",
      second: [-1000, 0, 0],
      expected: [nameSpan(0, 3), nameSpan(11, 16)],
    },
  ])("$title", async ({ gap, second, expected }) => {
    const predict = fixture(
      `Ada${gap}Verdi`,
      ["Ada", gap, "Verdi"],
      nameLabels,
      [beginning, "O", second]
    );
    expect(await predict()).toEqual(expected);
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
