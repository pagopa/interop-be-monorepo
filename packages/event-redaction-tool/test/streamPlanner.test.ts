import {
  getMockDescriptor,
  getMockDocument,
  getMockEService,
  toEServiceV1,
} from "pagopa-interop-commons-test";
import {
  EServiceAddedV1,
  EServiceDeletedV1,
  EServiceNameUpdatedV2,
  MaintenanceEServiceRemediatedV2,
  toEServiceV2,
} from "pagopa-interop-models";
import { describe, expect, it } from "vitest";

import {
  agreementDomain,
  allDomains,
  authorizationDomain,
  delegationDomain,
  eserviceDomain,
  eserviceTemplateDomain,
  purposeDomain,
  purposeTemplateDomain,
} from "../src/domains.js";
import {
  planStream,
  Remediation,
  StoredEvent,
  StreamPlan,
} from "../src/streamPlanner.js";

const PII = "Mario Rossi";
const rules = [{ searchText: PII, replacementText: "[REDACTED]" }];
const remediationId = "REM-1";

const stored = (
  streamId: string,
  version: number,
  type: string,
  eventVersion: number,
  data: Uint8Array
): StoredEvent => ({ streamId, version, type, eventVersion, data });

describe("domains", () => {
  it.each([
    [eserviceDomain, "eservice", "eservice.v2.EServiceV2"],
    [agreementDomain, "agreement", "agreement.v2.AgreementV2"],
    [purposeDomain, "purpose", "purpose.v2.PurposeV2"],
    [delegationDomain, "delegation", "delegation.v2.DelegationV2"],
    [
      eserviceTemplateDomain,
      "eserviceTemplate",
      "eservice.template.v2.EServiceTemplateV2",
    ],
    [
      purposeTemplateDomain,
      "purposeTemplate",
      "purpose.template.v2.PurposeTemplateV2",
    ],
  ])(
    "every V2 event of %s carries the complete entity",
    (domain, localName, typeName) => {
      for (const [key, messageType] of domain.codecs) {
        if (!key.startsWith("2:")) {
          continue;
        }
        const field = messageType.fields.find((f) => f.localName === localName);
        expect(
          field?.kind === "message" ? field.T().typeName : undefined,
          key
        ).toBe(typeName);
      }
    }
  );

  it("every V2 authorization event carries a client or a producer keychain", () => {
    for (const [key, messageType] of authorizationDomain.codecs) {
      if (key.startsWith("2:")) {
        const typeNames = messageType.fields.flatMap((f) =>
          f.kind === "message" ? [f.T().typeName] : []
        );
        expect(
          typeNames.some((t) =>
            [
              "authorization.v2.ClientV2",
              "authorization.v2.ProducerKeychainV2",
            ].includes(t)
          ),
          key
        ).toBe(true);
      }
    }
  });

  it("knows the maintenance event of every domain", () => {
    expect(
      allDomains.map(({ name, maintenanceEventTypes }) => [
        name,
        [...maintenanceEventTypes],
      ])
    ).toEqual([
      ["eservice", ["MaintenanceEServiceRemediated"]],
      ["agreement", ["MaintenanceAgreementRemediated"]],
      ["purpose", ["MaintenancePurposeRemediated"]],
      ["attribute", ["MaintenanceAttributeRemediated"]],
      [
        "authorization",
        [
          "MaintenanceClientRemediated",
          "MaintenanceProducerKeychainRemediated",
        ],
      ],
      ["delegation", ["MaintenanceDelegationRemediated"]],
      ["eserviceTemplate", ["MaintenanceEServiceTemplateRemediated"]],
      ["purposeTemplate", ["MaintenancePurposeTemplateRemediated"]],
    ]);
  });
});

const expectRemediation = (plan: StreamPlan): Remediation => {
  expect(plan.kind).toBe("remediate");
  return plan as Remediation;
};

describe("planStream", () => {
  const eservice = getMockEService();
  const nameUpdated = (
    name: string,
    oldName: string,
    version: number
  ): StoredEvent =>
    stored(
      eservice.id,
      version,
      "EServiceNameUpdated",
      2,
      EServiceNameUpdatedV2.toBinary({
        eservice: toEServiceV2({ ...eservice, name }),
        oldName,
      })
    );

  it("plans nothing for a stream without occurrences", () => {
    const plan = planStream({
      domain: eserviceDomain,
      streamId: eservice.id,
      events: [nameUpdated("clean", "older", 0)],
      rules,
      remediationId,
    });
    expect(plan).toEqual({
      kind: "nothingToRemediate",
      streamId: eservice.id,
      outOfAllowlist: [],
      alreadyRemediated: false,
    });
  });

  it("rewrites the history and builds the maintenance from the redacted state", () => {
    const plan = expectRemediation(
      planStream({
        domain: eserviceDomain,
        streamId: eservice.id,
        events: [
          nameUpdated(`by ${PII}`, "older", 0),
          nameUpdated("clean", `by ${PII}`, 1),
        ],
        rules,
        remediationId,
      })
    );

    expect(plan.rewrittenPayloads.map(({ version }) => version)).toEqual([
      0, 1,
    ]);
    expect(plan.headPayloadRewritten).toBe(true);
    const first = EServiceNameUpdatedV2.fromBinary(
      plan.rewrittenPayloads[0].data
    );
    expect(first.eservice?.name).toBe("by [REDACTED]");
    const second = EServiceNameUpdatedV2.fromBinary(
      plan.rewrittenPayloads[1].data
    );
    expect(second.oldName).toBe("by [REDACTED]");

    expect(plan.maintenance.type).toBe("MaintenanceEServiceRemediated");
    const maintenance = MaintenanceEServiceRemediatedV2.fromBinary(
      plan.maintenance.messageType.toBinary(plan.maintenance.data)
    );
    expect(maintenance).toMatchObject({
      remediationId,
      deleted: false,
      eservice: { id: eservice.id, name: "clean" },
    });
  });

  it("does not flag the head when only the history changes", () => {
    const plan = expectRemediation(
      planStream({
        domain: eserviceDomain,
        streamId: eservice.id,
        events: [
          nameUpdated(`by ${PII}`, "older", 0),
          nameUpdated("clean", "older", 1),
        ],
        rules,
        remediationId,
      })
    );
    expect(plan.rewrittenPayloads.map(({ version }) => version)).toEqual([0]);
    expect(plan.headPayloadRewritten).toBe(false);
  });

  it("reports occurrences outside the allowlist without rewriting them", () => {
    const descriptor = {
      ...getMockDescriptor(),
      docs: [{ ...getMockDocument(), name: `${PII}.pdf` }],
    };
    const plan = planStream({
      domain: eserviceDomain,
      streamId: eservice.id,
      events: [
        stored(
          eservice.id,
          0,
          "EServiceNameUpdated",
          2,
          EServiceNameUpdatedV2.toBinary({
            eservice: toEServiceV2({ ...eservice, descriptors: [descriptor] }),
          })
        ),
      ],
      rules,
      remediationId,
    });
    expect(plan.kind).toBe("nothingToRemediate");
    expect(plan.outOfAllowlist).toEqual([
      {
        version: 0,
        qualifiedField: "eservice.v2.EServiceDocumentV2.name",
        path: "EServiceNameUpdatedV2.eservice.descriptors[0].docs[0].name",
      },
    ]);
  });

  it("rebuilds a V1 deleted e-service from its last complete state", () => {
    const v1 = toEServiceV1({ ...eservice, description: `for ${PII}` });
    const plan = expectRemediation(
      planStream({
        domain: eserviceDomain,
        streamId: eservice.id,
        events: [
          stored(
            eservice.id,
            0,
            "EServiceAdded",
            1,
            EServiceAddedV1.toBinary({ eservice: v1 })
          ),
          stored(
            eservice.id,
            1,
            "EServiceDeleted",
            1,
            EServiceDeletedV1.toBinary({ eserviceId: eservice.id })
          ),
        ],
        rules,
        remediationId,
      })
    );
    expect(plan.rewrittenPayloads.map(({ version }) => version)).toEqual([0]);
    expect(plan.maintenance.data).toMatchObject({
      deleted: true,
      eservice: { id: eservice.id, description: "for [REDACTED]" },
    });
  });

  it("recognizes a maintenance of the same remediation", () => {
    const maintenance = stored(
      eservice.id,
      1,
      "MaintenanceEServiceRemediated",
      2,
      MaintenanceEServiceRemediatedV2.toBinary({
        remediationId,
        eservice: toEServiceV2(eservice),
        deleted: false,
      })
    );
    const plan = planStream({
      domain: eserviceDomain,
      streamId: eservice.id,
      events: [nameUpdated("clean", "older", 0), maintenance],
      rules,
      remediationId,
    });
    expect(plan).toMatchObject({
      kind: "nothingToRemediate",
      alreadyRemediated: true,
    });
    expect(
      planStream({
        domain: eserviceDomain,
        streamId: eservice.id,
        events: [nameUpdated("clean", "older", 0), maintenance],
        rules,
        remediationId: "REM-2",
      })
    ).toMatchObject({ kind: "nothingToRemediate", alreadyRemediated: false });
  });

  it("fails on an event type without codec", () => {
    expect(() =>
      planStream({
        domain: eserviceDomain,
        streamId: eservice.id,
        events: [stored(eservice.id, 0, "Unknown", 2, new Uint8Array())],
        rules,
        remediationId,
      })
    ).toThrowError(/No codec for event Unknown v2/);
  });
});
