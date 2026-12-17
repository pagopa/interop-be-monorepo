import { ScalarType } from "@protobuf-ts/runtime";
import { describe, expect, it } from "vitest";

import { replaceableFields } from "../src/allowlist.js";
import { allDomains } from "../src/domains.js";
import { collectMessageTypes } from "../src/walker.js";

const reachableTypes = collectMessageTypes(
  allDomains.flatMap(({ codecs }) => [...codecs.values()])
);

const stringFieldsOf = (typeName: string): string[] =>
  (reachableTypes.get(typeName)?.fields ?? [])
    .filter(
      (field) =>
        (field.kind === "scalar" && field.T === ScalarType.STRING) ||
        (field.kind === "map" &&
          field.V.kind === "scalar" &&
          field.V.T === ScalarType.STRING)
    )
    .map(({ name }) => name);

describe("allowlist", () => {
  it.each([...replaceableFields])(
    "%s is a string field of an event payload",
    (path) => {
      const separator = path.lastIndexOf(".");
      const typeName = path.substring(0, separator);
      const field = path.substring(separator + 1);
      expect(stringFieldsOf(typeName)).toContain(field);
    }
  );

  it("never includes the keys of the risk analysis answers", () => {
    expect(
      [...replaceableFields].filter((path) => path.endsWith(".key"))
    ).toEqual([]);
  });

  it.each([
    "eservice.v2.EServiceDocumentV2.name",
    "eservice.v2.EServiceDocumentV2.path",
    "eservice.v2.EServiceDocumentV2.checksum",
    "eservice.v2.EServiceDocumentV2.contentType",
    "eservice.v2.EServiceDescriptorV2.audience",
    "eservice.v2.EServiceDescriptorV2.serverUrls",
    "eservice.v2.TemplateInstanceInterfaceMetadataV2.contactUrl",
    "eservice.v2.TemplateInstanceInterfaceMetadataV2.termsAndConditionsUrl",
    "authorization.v2.KeyV2.encodedPem",
    "authorization.v2.KeyV2.kid",
    "authorization.KeyV1.encodedPem",
    "attribute.AttributeV1.code",
    "attribute.AttributeV1.origin",
    "agreement.v2.AgreementDocumentV2.name",
  ])("excludes %s", (path) => {
    expect(replaceableFields.has(path)).toBe(false);
  });

  it("does not cover the out-of-scope domains", () => {
    expect(
      [...replaceableFields].filter(
        (path) => path.startsWith("tenant.") || path.startsWith("notification.")
      )
    ).toEqual([]);
  });
});
