# PII validator

Deterministic PII recognition engine with an HTTP service scaffold. The engine is directly tested but is not yet connected to the production detection endpoint.

## Current behavior

- `GET /status` exposes the standard service health endpoint.
- Authenticated `POST /detect` accepts only `{ "fields": [{ "fieldId": "title", "text": "..." }] }`: 1–10 fields, unique nonempty caller-provided `fieldId`, and `text` may be empty. Duplicate IDs or the retired single-text request receive a redacted `400`.
- A future successful response has `{ "results": [{ "fieldId": "title", "detectedCategories": ["EMAIL_ADDRESS"] }] }`: exactly one ordered result per field, with only detected categories from the closed vocabulary; empty text or no findings yields `[]`. Technical failures return no partial results. Text and candidates are never returned.
- The production service remains a scaffold and returns a redacted `501 Not Implemented` for valid batches. Tests inject a fake `DetectionService` only to verify the future `200` response schema; the production service never fabricates detections.

The closed API vocabulary contains:

- `EMAIL_ADDRESS`
- `IT_FISCAL_CODE`
- `IT_VAT_CODE`
- `IT_IBAN_CODE`
- `CREDIT_CARD`
- `IT_PHONE_NUMBER`
- `IT_CIE`
- `IT_DRIVER_LICENSE`

The engine recognizes these categories using Moo candidate extraction, validator.js checks and category-specific adapters. `detectCategories(text)` returns unique categories in vocabulary order, never source text or candidates. Tokenization and recognition failures produce fixed, sanitized internal errors without raw causes. Direct unit tests cover candidate spans, boundaries, lazy lexer caching, interleaved scans, validators and recognizer behavior. These are deterministic format checks, not proof of document authenticity or measured accuracy. `PERSON` is deliberately excluded.

`IT_IBAN_CODE` supports compact Italian IBANs and the canonical grouped form `IT60 X054 2811 1010 0000 0123 456`, using single ASCII spaces between groups. The `IT` prefix is uppercase; BBAN letters may be lowercase. Other grouping, repeated spaces, tabs, line breaks, NBSP and hyphens within the candidate are outside this coverage. Grouped and compact IBANs share the alphanumeric scan with fiscal codes, CIE and driving licences, preserving original text and offsets. These checks validate format and checksum rather than account ownership.

## Deferred work

The HTTP service remains disconnected from the engine and still returns a redacted `501` for valid batches. HTTP activation, privacy integration, persistence, process integration and accuracy evaluation are deferred. No NLP model is included.

## Local development

From the repository root:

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
