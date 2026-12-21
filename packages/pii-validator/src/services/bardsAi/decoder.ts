// SPDX-License-Identifier: Apache-2.0
// https://huggingface.co/spaces/bardsai/eu-pii-anonymization-demo/raw/main/pii.js
// Interop adaptations: typed inputs, externally supplied token IDs and label catalog,
// span-only output, and validation of logits before decoding. See ./LICENSE.
import { Tensor } from "@huggingface/transformers";

const WINDOW_BODY_SIZE = 510;
const WINDOW_OVERLAP = 128;
const WINDOW_STEP = WINDOW_BODY_SIZE - WINDOW_OVERLAP;

const WORD = /[^\s,;|"<>()[\]{}*^]+/gu;
const EMAIL =
  /(?<![\p{L}\p{N}_.+-])[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[A-Za-z]{2,}(?![\p{L}\p{N}_-])/gu;
const isSpace = (value: string): boolean => /\s/u.test(value);
const utf8Length = (point: number): number =>
  point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;

type Offset = [number, number];
// Native labels and UTF-16 offsets; the HTTP category vocabulary is separate.
export type NativeEntity = Readonly<{
  start: number;
  end: number;
  label: string;
}>;
type Vocabulary =
  | ReadonlyMap<string, number>
  | Readonly<Record<string, number>>;
type Model = (
  inputs: Readonly<Record<string, Tensor>>
) => Promise<{ logits: { data: ArrayLike<number> } }>;

export function tokenOffsets(
  text: string,
  tokens: readonly string[]
): Offset[] {
  const offsets: Offset[] = [];
  let position = 0;
  let bytesLeft = 0;
  let byteSpan: Offset = [0, 0];
  for (const token of tokens) {
    const byte = /^<0x([0-9A-Fa-f]{2})>$/.exec(token);
    if (byte) {
      if (bytesLeft === 0) {
        const point = text.codePointAt(position) ?? 0x20;
        const width = point > 0xffff ? 2 : 1;
        byteSpan = [position, position + width];
        bytesLeft = utf8Length(point);
      }
      offsets.push(byteSpan);
      bytesLeft--;
      if (bytesLeft === 0) position = byteSpan[1];
      continue;
    }
    const start = position;
    let index = 0;
    while (index < token.length && token[index] === "▁") {
      if (text[position] === " ") position++;
      index++;
    }
    const rest = token.slice(index).replaceAll("▁", " ");
    if (rest) {
      if (text.startsWith(rest, position)) position += rest.length;
      else {
        const found = text.indexOf(rest, position);
        if (found >= 0) position = found + rest.length;
      }
    }
    offsets.push(
      position > start
        ? [start, position]
        : [start, Math.min(start + 1, text.length)]
    );
  }
  return offsets;
}

function stripped(value: string, chars: string): string {
  let start = 0,
    end = value.length;
  while (start < end && chars.includes(value[start] ?? "")) start++;
  while (end > start && chars.includes(value[end - 1] ?? "")) end--;
  return value.slice(start, end);
}

function canMergeWithPrevious(
  previous: NativeEntity,
  label: string,
  gap: string,
  beginning: number
): boolean {
  return (
    previous.label === label &&
    stripped(gap, " ,-/.()") === "" &&
    !gap.includes("\n\n") &&
    beginning < 0.5
  );
}

export class BardsAiDecoder {
  readonly #model: Model;
  readonly #labels: readonly string[];
  readonly #types: readonly string[];
  readonly #columns: readonly number[];
  readonly #isBeginning: readonly boolean[];
  readonly #idToToken: readonly string[];
  readonly #bos: number;
  readonly #eos: number;

  constructor({
    vocabulary,
    model,
    labels,
  }: Readonly<{
    vocabulary: Vocabulary;
    model: Model;
    labels: readonly string[];
  }>) {
    this.#model = model;
    this.#labels = labels;
    this.#types = [
      ...new Set(
        this.#labels
          .filter((label) => label !== "O")
          .map((label) => label.split("-").slice(1).join("-"))
      ),
    ].sort();
    const typeIndex = Object.fromEntries(
      this.#types.map((type, index) => [type, index])
    );
    this.#columns = this.#labels.map((label) =>
      label === "O"
        ? this.#types.length
        : typeIndex[label.split("-").slice(1).join("-")]
    );
    this.#isBeginning = this.#labels.map(
      (label) => label.startsWith("B-") || label.startsWith("S-")
    );
    const entries =
      vocabulary instanceof Map ? [...vocabulary] : Object.entries(vocabulary);
    const idToToken: string[] = [];
    for (const [token, id] of entries) idToToken[id] = token;
    this.#idToToken = idToToken;
    const tokenToId = new Map(entries);
    const bos = tokenToId.get("<bos>"),
      eos = tokenToId.get("<eos>");
    if (bos === undefined || eos === undefined)
      throw new Error("Invalid tokenizer special tokens");
    this.#bos = bos;
    this.#eos = eos;
  }

  async #inferWindow(
    bodyIds: readonly number[],
    labelCount: number
  ): Promise<{ logits: ArrayLike<number> }> {
    const input = [this.#bos, ...bodyIds, this.#eos].map(BigInt);
    const shape = [1, input.length];
    const output = await this.#model({
      input_ids: new Tensor("int64", BigInt64Array.from(input), shape),
      attention_mask: new Tensor(
        "int64",
        new BigInt64Array(input.length).fill(1n),
        shape
      ),
    });
    const logits = output.logits.data;
    if (logits.length !== input.length * labelCount)
      throw new Error("Invalid model logits");
    // Preserve the port's ArrayLike boundary without copying the logits buffer.
    // eslint-disable-next-line @typescript-eslint/prefer-for-of
    for (let index = 0; index < logits.length; index++)
      if (!Number.isFinite(logits[index]))
        throw new Error("Invalid model logits");
    // Keep Promise resolution from treating the logits buffer as a thenable.
    return { logits };
  }

  async #charProbabilities(
    text: string,
    ids: readonly number[]
  ): Promise<{
    accumulated: Float64Array;
    count: Float64Array;
    beginningMass: Float64Array;
    width: number;
  }> {
    const offsets = tokenOffsets(
      text,
      ids.map((id) => this.#idToToken[id] ?? "")
    );
    const width = this.#types.length + 1,
      labelCount = this.#labels.length;
    const accumulated = new Float64Array(text.length * width),
      count = new Float64Array(text.length),
      beginningMass = new Float64Array(text.length);
    for (let start = 0; ; start += WINDOW_STEP) {
      const chunk = ids.slice(start, start + WINDOW_BODY_SIZE);
      const { logits } = await this.#inferWindow(chunk, labelCount);
      for (let index = 0; index < chunk.length; index++) {
        const offset = offsets[start + index];
        let spanStart = offset[0];
        const spanEnd = offset[1];
        if (spanEnd <= spanStart) continue;
        while (spanStart < spanEnd - 1 && isSpace(text[spanStart] ?? ""))
          spanStart++;
        const row = (index + 1) * labelCount;
        let maximum = -Infinity;
        for (let column = 0; column < labelCount; column++)
          maximum = Math.max(maximum, logits[row + column]);
        const probabilities = new Float64Array(labelCount);
        let denominator = 0;
        for (let column = 0; column < labelCount; column++) {
          probabilities[column] = Math.exp(logits[row + column] - maximum);
          denominator += probabilities[column];
        }
        let beginning = 0;
        for (let column = 0; column < labelCount; column++) {
          const probability = probabilities[column] / denominator;
          accumulated[spanStart * width + this.#columns[column]] += probability;
          if (this.#isBeginning[column]) beginning += probability;
        }
        count[spanStart] += 1;
        beginningMass[spanStart] += beginning;
      }
      if (start + WINDOW_BODY_SIZE >= ids.length) break;
    }
    return { accumulated, count, beginningMass, width };
  }

  async #wordSpans(
    text: string,
    ids: readonly number[]
  ): Promise<NativeEntity[]> {
    const { accumulated, count, beginningMass, width } =
      await this.#charProbabilities(text, ids);
    const spans: NativeEntity[] = [];
    for (const match of text.matchAll(WORD)) {
      let start = match.index,
        end = match.index + match[0].length;
      while (start < end && "([{<\"'«„".includes(text[start] ?? "")) start++;
      while (end > start && ")]}>\"'».,;:!?".includes(text[end - 1] ?? ""))
        end--;
      if (end <= start) continue;
      const totals = new Float64Array(width);
      let observations = 0,
        first = -1;
      for (let index = start; index < end; index++) {
        if ((count[index] ?? 0) <= 0) continue;
        if (first < 0) first = index;
        for (let column = 0; column < width; column++)
          totals[column] += accumulated[index * width + column];
        observations += count[index];
      }
      if (first < 0) continue;
      let winner = 0;
      for (let column = 1; column < width; column++)
        if (totals[column] / observations > totals[winner] / observations)
          winner = column;
      if (winner === this.#types.length) continue;
      const beginning = beginningMass[first] / Math.max(count[first], 1);
      const label = this.#types[winner];
      const previous = spans.at(-1);
      const gap = previous ? text.slice(previous.end, start) : "";
      if (previous && canMergeWithPrevious(previous, label, gap, beginning))
        spans[spans.length - 1] = { start: previous.start, end, label };
      else spans.push({ start, end, label });
    }
    return spans;
  }

  async predict(
    text: string,
    ids: readonly number[]
  ): Promise<readonly NativeEntity[]> {
    if (!text.trim()) return [];
    // Keep all labels in the scoring; this iteration emits only PERSON_NAME.
    // Future iterations can add categories and their own validation rules to
    // complement the deterministic checks.
    const spans = await this.#wordSpans(text, ids);
    // Email matches only suppress overlapping names.
    const emails = [...text.matchAll(EMAIL)].map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
    }));
    return spans.filter(
      (span) =>
        span.label === "PERSON_NAME" &&
        !emails.some(({ start, end }) => span.start < end && start < span.end)
    );
  }
}
