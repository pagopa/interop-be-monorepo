# event-redaction-tool

One-shot Kubernetes Job that removes personal data from historical event payloads, as specified by ANALISI-006 (Confluence "Remediation eccezionale degli event store").

## What it does

1. Reads `{ remediationId, rules: [{ searchText, replacementText }] }` from the file at `REMEDIATION_INPUT_PATH`, mounted from a Kubernetes Secret.
2. Scans the event stores in scope: catalog, agreement, purpose, attribute, authorization, delegation, eservice template, purpose template. Tenant and notification-config are out of scope ("Fuori perimetro").
3. Replaces the searched texts only in the free-text fields listed in `src/allowlist.ts`, keyed by qualified protobuf field. Occurrences in other fields (identifiers, document file names, URLs, keys, audience) are reported and left unchanged; the reasons are in `test/allowlist.test.ts`.
4. Per stream, in one transaction: rewrites the historical payloads, checks them, and appends a `Maintenance*Remediated` event at the next version with the rebuilt state. A version conflict re-plans the stream.

`REMEDIATION_MODE` defaults to `dry-run`: only `apply` writes. A rerun with the same input is a no-op.

Logs, errors and metrics carry identifiers, field paths and counters only, never payload values or rules.

## Verifying the state adapters

`pnpm start:verify-readmodel` rebuilds every stream without rules and compares the state with the read models. It is a one-off check, not part of the job: run it against an environment with V1 history before the first real remediation.
