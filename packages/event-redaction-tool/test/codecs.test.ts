import {
  AgreementEventV1,
  AgreementEventV2,
  AttributeEvent,
  AuthorizationEventV1,
  AuthorizationEventV2,
  DelegationEventV2,
  EServiceEventV1,
  EServiceEventV2,
  EServiceTemplateEventV2,
  PurposeEventV1,
  PurposeEventV2,
  PurposeTemplateEventV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import {
  agreementDomain,
  attributeDomain,
  authorizationDomain,
  codecKey,
  delegationDomain,
  Domain,
  eserviceDomain,
  eserviceTemplateDomain,
  purposeDomain,
  purposeTemplateDomain,
} from "../src/domains.js";

type Union = {
  options: Array<{ shape: { type: { value: string } } }>;
  parse: (value: unknown) => { data: object };
};

const unions: Array<[Domain, number, Union]> = [
  [eserviceDomain, 1, EServiceEventV1 as unknown as Union],
  [eserviceDomain, 2, EServiceEventV2 as unknown as Union],
  [agreementDomain, 1, AgreementEventV1 as unknown as Union],
  [agreementDomain, 2, AgreementEventV2 as unknown as Union],
  [purposeDomain, 1, PurposeEventV1 as unknown as Union],
  [purposeDomain, 2, PurposeEventV2 as unknown as Union],
  [attributeDomain, 1, AttributeEvent as unknown as Union],
  [authorizationDomain, 1, AuthorizationEventV1 as unknown as Union],
  [authorizationDomain, 2, AuthorizationEventV2 as unknown as Union],
  [delegationDomain, 2, DelegationEventV2 as unknown as Union],
  [eserviceTemplateDomain, 2, EServiceTemplateEventV2 as unknown as Union],
  [purposeTemplateDomain, 2, PurposeTemplateEventV2 as unknown as Union],
];

const cases = unions.flatMap(([domain, eventVersion, union]) =>
  union.options.map(
    (option) =>
      [
        domain.name,
        eventVersion,
        option.shape.type.value,
        domain,
        union,
      ] as const
  )
);

describe("codecs", () => {
  it.each(cases)(
    "%s %s %s: the codec matches the decoder of the domain union",
    (_, eventVersion, type, domain, union) => {
      const codec = domain.codecs.get(codecKey(eventVersion, type));
      expect(codec).toBeDefined();
      // The union decodes with its own codec: same fields, same message.
      const decoded = union.parse({
        type,
        event_version: eventVersion,
        data: "",
      }).data;
      expect(Object.keys(decoded).sort()).toEqual(
        Object.keys(codec!.create()).sort()
      );
    }
  );

  it("covers every event type of the domain unions", () => {
    const total = unions.reduce(
      (n, [, , union]) => n + union.options.length,
      0
    );
    const codecs = new Set(
      [
        eserviceDomain,
        agreementDomain,
        purposeDomain,
        attributeDomain,
        authorizationDomain,
        delegationDomain,
        eserviceTemplateDomain,
        purposeTemplateDomain,
      ].flatMap((d) => [...d.codecs.keys()].map((key) => `${d.name}:${key}`))
    );
    expect(codecs.size).toBe(total);
  });
});
