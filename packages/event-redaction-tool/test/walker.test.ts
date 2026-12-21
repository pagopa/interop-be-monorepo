import {
  BinaryWriter,
  MessageType,
  ScalarType,
  UnknownFieldHandler,
  WireType,
} from "@protobuf-ts/runtime";
import {
  getMockDescriptor,
  getMockDocument,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  EServiceV2,
  MaintenanceEServicePersonalDataFlagResetV2,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import { redactMessageInPlace } from "../src/walker.js";

const PII = "Mario Rossi";
const rules = [{ searchText: PII, replacementText: "[REDACTED]" }];

const eserviceWithPII = (): EServiceV2 =>
  toEServiceV2({
    ...getMockEService(),
    name: `Service of ${PII}`,
    descriptors: [
      {
        ...getMockDescriptor(),
        description: `Contact ${PII}`,
        serverUrls: [`https://example.com/${PII}`],
        serverUrlsDescriptions: ["first", `managed by ${PII}`],
        docs: [
          { ...getMockDocument(), name: `${PII}.pdf`, prettyName: `CV ${PII}` },
        ],
      },
    ],
    riskAnalysis: [
      {
        id: "11111111-1111-1111-1111-111111111111" as never,
        name: `RA ${PII}`,
        createdAt: new Date(),
        riskAnalysisForm: {
          id: "22222222-2222-2222-2222-222222222222" as never,
          version: "3.0",
          singleAnswers: [
            {
              id: "33333333-3333-3333-3333-333333333333" as never,
              key: PII,
              value: `answer ${PII}`,
            },
          ],
          multiAnswers: [
            {
              id: "44444444-4444-4444-4444-444444444444" as never,
              key: "purpose",
              values: ["other", `for ${PII}`],
            },
          ],
        },
      },
    ],
  });

describe("redactMessageInPlace", () => {
  it("replaces only in the allowlisted fields and reports the others", () => {
    const eservice = eserviceWithPII();
    const { anyValueReplaced, occurrences } = redactMessageInPlace(
      EServiceV2,
      eservice,
      rules
    );

    expect(anyValueReplaced).toBe(true);
    expect(eservice.name).toBe("Service of [REDACTED]");
    const [descriptor] = eservice.descriptors;
    expect(descriptor.description).toBe("Contact [REDACTED]");
    expect(descriptor.serverUrlsDescriptions).toEqual([
      "first",
      "managed by [REDACTED]",
    ]);
    expect(descriptor.docs[0].prettyName).toBe("CV [REDACTED]");
    expect(eservice.riskAnalysis[0].name).toBe("RA [REDACTED]");
    expect(
      eservice.riskAnalysis[0].riskAnalysisForm?.singleAnswers[0].value
    ).toBe("answer [REDACTED]");
    expect(
      eservice.riskAnalysis[0].riskAnalysisForm?.multiAnswers[0].values
    ).toEqual(["other", "for [REDACTED]"]);

    expect(descriptor.docs[0].name).toBe(`${PII}.pdf`);
    expect(descriptor.serverUrls).toEqual([`https://example.com/${PII}`]);
    expect(
      eservice.riskAnalysis[0].riskAnalysisForm?.singleAnswers[0].key
    ).toBe(PII);

    expect(occurrences.filter(({ replaced }) => !replaced)).toEqual([
      {
        qualifiedField: "eservice.v2.EServiceDocumentV2.name",
        path: "EServiceV2.descriptors[0].docs[0].name",
        replaced: false,
      },
      {
        qualifiedField: "eservice.v2.EServiceDescriptorV2.serverUrls",
        path: "EServiceV2.descriptors[0].serverUrls[0]",
        replaced: false,
      },
      {
        qualifiedField: "eservice.v2.EServiceRiskAnalysisSingleAnswerV2.key",
        path: "EServiceV2.riskAnalysis[0].riskAnalysisForm.singleAnswers[0].key",
        replaced: false,
      },
    ]);
  });

  it("never puts values in the occurrences", () => {
    const { occurrences } = redactMessageInPlace(
      EServiceV2,
      eserviceWithPII(),
      rules
    );
    expect(JSON.stringify(occurrences)).not.toContain(PII);
  });

  it("reports no change without occurrences", () => {
    const eservice = toEServiceV2(getMockEService());
    const before = EServiceV2.toBinary(eservice);
    expect(redactMessageInPlace(EServiceV2, eservice, rules)).toEqual({
      anyValueReplaced: false,
      occurrences: [],
    });
    expect(EServiceV2.toBinary(eservice)).toEqual(before);
  });

  it("is idempotent", () => {
    const eservice = eserviceWithPII();
    redactMessageInPlace(EServiceV2, eservice, rules);
    const second = redactMessageInPlace(EServiceV2, eservice, rules);
    expect(second.anyValueReplaced).toBe(false);
  });

  it("qualifies the fields by message: the same name is not always replaced", () => {
    const event = MaintenanceEServicePersonalDataFlagResetV2.create({
      reason: `asked by ${PII}`,
      eservice: toEServiceV2({ ...getMockEService(), description: PII }),
    });
    const { occurrences } = redactMessageInPlace(
      MaintenanceEServicePersonalDataFlagResetV2,
      event,
      rules
    );
    expect(event.reason).toBe("asked by [REDACTED]");
    expect(event.eservice?.description).toBe("[REDACTED]");
    expect(occurrences.every(({ replaced }) => replaced)).toBe(true);
  });

  it("keeps the unknown fields when re-serializing", () => {
    const unknownField = new BinaryWriter()
      .tag(999, WireType.LengthDelimited)
      .string("from a newer schema")
      .finish();
    const binary = new Uint8Array([
      ...EServiceV2.toBinary(eserviceWithPII()),
      ...unknownField,
    ]);

    const decoded = EServiceV2.fromBinary(binary);
    redactMessageInPlace(EServiceV2, decoded, rules);
    const reencoded = EServiceV2.fromBinary(EServiceV2.toBinary(decoded));

    expect(reencoded.name).toBe("Service of [REDACTED]");
    expect(UnknownFieldHandler.list(reencoded).map(({ no }) => no)).toEqual([
      999,
    ]);
  });

  it("walks oneof members and maps, never replacing map keys", () => {
    type Inner = { label: string };
    const inner = new MessageType<Inner>("test.Inner", [
      { no: 1, name: "label", kind: "scalar", T: ScalarType.STRING },
    ]);
    type Outer = {
      choice:
        | { oneofKind: "text"; text: string }
        | { oneofKind: "inner"; inner: Inner }
        | { oneofKind: undefined };
      labels: Record<string, string>;
      inners: Record<string, Inner>;
    };
    const outer = new MessageType<Outer>("test.Outer", [
      {
        no: 1,
        name: "text",
        kind: "scalar",
        T: ScalarType.STRING,
        oneof: "choice",
      },
      {
        no: 2,
        name: "inner",
        kind: "message",
        T: () => inner,
        oneof: "choice",
      },
      {
        no: 3,
        name: "labels",
        kind: "map",
        K: ScalarType.STRING,
        V: { kind: "scalar", T: ScalarType.STRING },
      },
      {
        no: 4,
        name: "inners",
        kind: "map",
        K: ScalarType.STRING,
        V: { kind: "message", T: () => inner },
      },
    ]);
    const allowlist = new Set([
      "test.Outer.text",
      "test.Outer.labels",
      "test.Inner.label",
    ]);
    const isReplaceable = (typeName: string, field: string): boolean =>
      allowlist.has(`${typeName}.${field}`);

    const message: Outer = {
      choice: { oneofKind: "text", text: PII },
      labels: { [PII]: PII },
      inners: { k: { label: PII } },
    };
    const { occurrences } = redactMessageInPlace(
      outer,
      message,
      rules,
      isReplaceable
    );

    expect(message.choice).toEqual({ oneofKind: "text", text: "[REDACTED]" });
    expect(message.labels).toEqual({ [PII]: "[REDACTED]" });
    expect(message.inners).toEqual({ k: { label: "[REDACTED]" } });
    expect(occurrences).toContainEqual({
      qualifiedField: "test.Outer.labels<key>",
      path: "Outer.labels<key>",
      replaced: false,
    });

    const withInner: Outer = {
      choice: { oneofKind: "inner", inner: { label: PII } },
      labels: {},
      inners: {},
    };
    redactMessageInPlace(outer, withInner, rules, isReplaceable);
    expect(withInner.choice).toEqual({
      oneofKind: "inner",
      inner: { label: "[REDACTED]" },
    });
  });
});
