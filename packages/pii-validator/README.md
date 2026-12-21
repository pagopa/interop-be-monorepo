# PII validator

Interop HTTP service for deterministic recognition of selected PII categories in text.

## Current behavior

- `GET /status` exposes the standard service health endpoint.
- Authenticated `POST /detect` accepts only `{ "fields": [{ "fieldId": "title", "text": "..." }] }`: 1–10 fields, unique nonempty caller-provided `fieldId`, and `text` may be empty. Duplicate IDs or the retired single-text request receive a redacted `400`.
- A successful response has `{ "results": [{ "fieldId": "title", "detectedCategories": ["EMAIL_ADDRESS"] }] }`: exactly one ordered result per field, with only detected categories from the closed vocabulary; empty text or no findings yields `[]`. Technical failures return no partial results. Text and candidates are never returned.
- Eight categories have active recognizers: `EMAIL_ADDRESS`, `IT_FISCAL_CODE`, `IT_VAT_CODE`, `IT_IBAN_CODE`, `CREDIT_CARD`, `IT_PHONE_NUMBER` (Italian mobile numbers only), `IT_CIE` and `IT_DRIVER_LICENSE`. Moo extracts original UTF-16 candidates by family in `candidateExtractors.ts`; named functions in `categoryValidators.ts` validate them with `validator.js` or dedicated licence format rules. The declarative family configuration and small orchestrator in `recognizers.ts` scan each family once per field and return unique categories in catalog order. Whole Unicode tokens delimit alphanumeric document candidates; numeric candidates can be extracted next to letters and symbols in any script. A matching form is a syntactic finding; existence, ownership and authenticity require separate verification.
- VAT, cards and mobile numbers share maximal numeric candidates: ASCII digits, optional `IT` or `+` prefix, and groups separated by one or more ASCII spaces. Each category validates the whole candidate independently. VAT and mobile checkers receive a copy with ASCII spaces removed; the card checker handles spaces itself. Original text and offsets are preserved. Adjacent numeric groups separated only by spaces form one candidate, so two separate identifiers in that form may remain undetected. Tabs, newlines, NBSP and hyphens stay outside the numeric token; a following digit group across a numeric separator invalidates the preceding candidate.
- CIE delegates directly to `validator.isIdentityCard(text, "IT")`. Licence validation is aligned with Microsoft Presidio's `IT_DRIVER_LICENSE` recognizer and checks two compact uppercase formats: two letters, seven digits and a letter (e.g. `MI1234567A`), and U1 duplicates with seven digits or letters in any position followed by a letter (e.g. `U1K711J11M`). Unlike Presidio, every letter is accepted after `U1`: MIT circular 30039/2011 excludes A, I, O and Q from new serials, but licences outside that rule must not be missed. The final letter is checked syntactically.
- `IT_FISCAL_CODE` delegates directly to `validator.isTaxID(text, "it-IT")` for individuals' 16-character fiscal codes, including lowercase and omocodia variants supported by the library and its check-character validation. Candidates retain their original form; internal separators are not normalized. Numeric 11-digit tax identifiers are outside this fiscal-code checker. Detection returns category names only; input text and candidates are excluded from service responses, application logs and application audit payloads. Proxy and APM sinks are outside the service tests.

The closed API vocabulary contains:

- `EMAIL_ADDRESS`
- `IT_FISCAL_CODE`
- `IT_VAT_CODE`
- `IT_IBAN_CODE`
- `CREDIT_CARD`
- `IT_PHONE_NUMBER`
- `IT_CIE`
- `IT_DRIVER_LICENSE`
- `PERSON_NAME` (optional injected model stage; default bootstrap does not emit it)

The engine recognizes the eight active categories listed above using Moo candidate extraction, validator.js checks and category-specific adapters. `PERSON_NAME` is emitted only when an adapter is explicitly injected into `detectionServiceBuilder(adapter)`; the unchanged production bootstrap constructs the deterministic-only service. `detectCategories(text)` returns unique categories in vocabulary order, never source text or candidates. Tokenization and recognition failures produce fixed, sanitized internal errors without raw causes. Direct unit tests cover candidate spans, boundaries, lazy lexer caching, interleaved scans, validators and recognizer behavior. These are deterministic format checks, not proof of document authenticity or measured accuracy. `PERSON` is deliberately excluded.

`IT_IBAN_CODE` supports compact Italian IBANs and the canonical grouped form `IT60 X054 2811 1010 0000 0123 456`, using single ASCII spaces between groups. The `IT` prefix is uppercase; BBAN letters may be lowercase. Other grouping, repeated spaces, tabs, line breaks, NBSP and hyphens within the candidate are outside this coverage. Grouped and compact IBANs share the alphanumeric scan with fiscal codes, CIE and driving licences, preserving original text and offsets. These checks validate format and checksum rather than account ownership.

Email candidates are blocks of the characters an address can contain: Unicode letters, marks and numbers, RFC 5322 atext symbols, double quotes for quoted local parts, dots and the at-sign. Whitespace, slashes, colons, commas, semicolons, brackets and angle brackets end a block, so labels such as `Email:`, `mailto:` links, markup, `;`-separated lists and JSON keys yield separate candidates. Characters after the last letter or number of the domain are removed; leading dots, quotes, `!`, `?` and apostrophes are removed only while the candidate is not a valid address, so quoted and punctuated local parts are preserved.

Alphanumeric candidates are whole Moo tokens of Unicode letters, marks, numbers and underscores, with at least nine UTF-16 code units and no linguistic segmentation. Dots and apostrophes end a token, so `C.F.RSSMRA80A01H501U`, `n.CA12345AA` and `dell'IT60 X054 2811 1010 0000 0123 456` yield the document. Mobile numbers are validated on the numeric candidate alone, so a number after a list marker, an address or a time (`1. 3494096457`, `Via Roma 10, 3494096457`) is recognized.

## Optional BardsAI service composition (not activated in production)

`src/services/bardsAi/model.ts` exposes an explicit async `bardsAiAdapterBuilder({ modelRoot })`.
Build once and reuse its `analyzeText(text)` method. It returns only native
`PERSON_NAME` spans with UTF-16 `[start, end)` offsets, without copying candidate
text. All native labels compete during scoring. Email matches only suppress
overlapping name spans. Future iterations can add categories and their own
validation rules to complement the deterministic checks.
The service builder accepts the initialized adapter as an optional dependency. It first
completes deterministic recognition on **every** field. If **any** field is positive,
it returns the full ordered deterministic result and performs zero NLP calls or
model tokenization, including for a long field preceding the positive. Only an
all-negative batch reaches NLP, once per nonempty field. Native `PERSON_NAME` spans
map to one deduplicated `PERSON_NAME` category per field; other labels are ignored.
No offsets, spans or source text are included in the response.

The existing 512-token guard runs before decoder inference; overflowing an eligible
field or any other NLP failure rejects the entire batch with the existing sanitized
technical HTTP failure, never partial results. The calling process retains its
approved fail-open policy. Initialization and inference errors have no raw causes.
The default bootstrap remains deterministic-only: model provisioning/readiness and
the decision whether NLP-only positives may enter the existing suspect archive
remain prerequisites for production activation. No bootstrap, persistence or
consumer behavior is changed by this composition; there is no accuracy claim.

Provide a local root containing `bardsai/eu-pii-anonimization-multilang-v2/` with
`config.json`, `tokenizer_config.json`, `tokenizer.json` and `onnx/model_quantized.onnx`.
Prepare the assets from the revision pinned in `src/config/bardsAi-model-manifest.json`.
Transformers.js loads the supplied local files as-is, on CPU with q8 weights.
The adapter applies the process-wide Transformers.js runtime policy before loading:
remote loading and browser, filesystem, and custom caches are disabled. Each
loader also requires local files. The opt-in smoke validates the manifest's
four file sizes and two SHA-256 digests before loading; the other two files have no
manifest digest, so this is not complete cryptographic asset verification.

The isolated adapter reads these optional environment variables when its configuration
module is loaded:

| Variable | Default | Accepted values |
| --- | --- | --- |
| `BARDSAI_INTRA_OP_NUM_THREADS` | `1` | Positive integer; threads within an ONNX operation |
| `BARDSAI_INTER_OP_NUM_THREADS` | `1` | Positive integer; threads between ONNX operations in parallel execution mode |

Invalid values fail configuration validation. The adapter uses ONNX Runtime's
default sequential execution mode, so only the intra-op setting affects inference
today. The inter-op setting takes effect only in parallel execution mode.
Transformers.js diagnostics are disabled (`LogLevel.NONE`), including inference
failure diagnostics. Native ONNX Runtime exposes no `off` level in its Node API;
the session stays at its quietest level, `4` (fatal only). HTTP request concurrency
is managed separately.

From this package directory (missing assets fail, never silently skip):

```sh
BARDSAI_MODEL_ROOT=/absolute/path/to/models pnpm test:smoke
```

This runs real inference on a synthetic person name and neutral text through one
adapter, also exercises the actual service builder with that adapter, verifies
batch-wide deterministic skipping, and checks one initialization and sanitized
failures, including a session-run
failure with no JavaScript diagnostics, and blocks JS fetch/socket
network attempts. It is not an OS-level network sandbox. The ordinary API/auth test
runners exclude this asset-dependent smoke. Test typechecking includes it via `check`.
The decoder is the PoC's Apache-2.0 TypeScript port of BardsAI's official `word_re`
decoder, with span post-processing scoped to person names.
Attribution is retained in `decoder.ts`; the license is in `src/services/bardsAi/LICENSE`.

## S3 storage configuration

Detected fields are stored best-effort after the HTTP response finishes, using
opaque UUID object names. Configure `PII_DETECTIONS_S3_BUCKET` for the bucket and
`PII_DETECTIONS_S3_PATH` for the key prefix (without a trailing slash). The path
is optional and defaults to `detection-samples`, preserving existing object keys:
`<prefix>/<UUID>.json`. Bucket and path values are used as configured, without
trimming or non-empty validation. The default applies only when the path variable
is absent; an explicit empty path produces `/UUID.json`.
For example, `PII_DETECTIONS_S3_PATH=pii/suspects` stores objects under
`pii/suspects/<UUID>.json`. Bucket access, encryption and lifecycle policies remain
environment-specific activation prerequisites.

## Local development

From the repository root, with pnpm `10.29.3` (root engines require Node `>=24 <25`; the service Dockerfile still pins `20.19.4`):

```sh
pnpm --filter pagopa-interop-pii-validator build
pnpm --filter pagopa-interop-pii-validator check
pnpm --filter pagopa-interop-pii-validator lint
pnpm --filter pagopa-interop-pii-validator exec vitest run --config vitest.api.config.ts
pnpm --filter pagopa-interop-pii-validator exec vitest run --config vitest.auth.config.ts
```

The service uses the standard Interop HTTP, authentication and application-audit configuration. The dedicated authentication suite starts a controlled local JWKS server and does not require shared development infrastructure.

## Container

Build from the repository root:

```sh
docker build \
  -f packages/pii-validator/Dockerfile \
  -t interop/pii-validator:local \
  .
```

The runtime image uses the standard non-root user and exposes port `3000`. A full local startup smoke requires synthetic application-audit, Kafka and JWT/JWKS infrastructure; no deployment wiring is included in this slice.
