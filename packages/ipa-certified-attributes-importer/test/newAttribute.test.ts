import { randomUUID } from "crypto";
import { logger } from "pagopa-interop-commons";
import { getMockAttribute } from "pagopa-interop-commons-test";
import {
  Attribute,
  attributeKind,
  CorrelationId,
  generateId,
  ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
  PUBLIC_ADMINISTRATIONS_IDENTIFIER,
  PUBLIC_ADMINISTRATIONS_TYPOLOGY,
  tenantUnitType,
  unsafeBrandId,
} from "pagopa-interop-models";
import { expect, describe, it, beforeEach, vi } from "vitest";

import type {
  Classification,
  Institution,
  SubUnit,
} from "../src/services/openDataExtractor.js";

import { config } from "../src/config/config.js";
import {
  TenantSeed,
  getNewAttributes,
} from "../src/services/ipaCertifiedAttributesImporterService.js";
import { agency, aoo, attributes, uo } from "./expectation.js";

describe("NewAttributes", async () => {
  const loggerInstance = logger({
    serviceName: "ipa-certified-attributes-importer-test",
    correlationId: generateId<CorrelationId>(),
  });
  const error = vi.spyOn(loggerInstance, "error");
  const getMockInstitution = ({
    originId,
    classification,
    subUnit,
    category,
  }: {
    originId: string;
    classification: Classification;
    subUnit: SubUnit;
    category: string;
  }): Institution => ({
    id: `tax-${originId}`,
    originId,
    category,
    description: subUnit.name,
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    kind: PUBLIC_ADMINISTRATIONS_TYPOLOGY,
    classification,
    subUnit,
  });

  const aooUoInstitutions = [
    getMockInstitution({
      originId: "A001",
      classification: tenantUnitType.AOO,
      subUnit: {
        name: "SCPGI",
        entityName: "Scuola Primaria Giovanni Pascoli",
        entityIpaCode: "SCPGP001",
      },
      category: "SA",
    }),
    getMockInstitution({
      originId: "U001",
      classification: "UO",
      subUnit: {
        name: "Ufficio per la transizione al Digitale",
        entityName: "Scuola Primaria Giovanni Pascoli",
        entityIpaCode: "SCPGP001",
        aooCode: "A001",
      },
      category: "SA",
    }),
    getMockInstitution({
      originId: "U002",
      classification: "UO",
      subUnit: {
        name: "Ufficio per la transizione al Digitale",
        entityName: "LICEO SCIENTIFICO STATALE GALILEO GALILEI",
        entityIpaCode: "LSSGG001",
      },
      category: "L33",
    }),
    getMockInstitution({
      originId: "U003",
      classification: "UO",
      subUnit: {
        name: "Ufficio per la transizione al Digitale",
        entityName: "LICEO SCIENTIFICO STATALE GALILEO GALILEI",
        entityIpaCode: "LSSGG001",
      },
      category: "L33",
    }),
    getMockInstitution({
      originId: "U004",
      classification: "UO",
      subUnit: {
        name: "Ufficio Tecnico",
        entityName: "Fondazione di partecipazione Casa dell'Ospitalità",
        entityIpaCode: "FPCO001",
      },
      category: ECONOMIC_ACCOUNT_COMPANIES_PUBLIC_SERVICE_IDENTIFIER,
    }),
  ];
  const aooUoSeeds: TenantSeed[] = aooUoInstitutions.map((i) => ({
    origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
    originId: i.originId,
    description: i.description,
    attributes: [],
  }));
  const aooUoRegistryData = { institutions: aooUoInstitutions, attributes: [] };

  beforeEach(() => {
    config.featureFlagAooUoAttributes = false;
    error.mockClear();
  });

  it("create only attribute that are not present and that will be assigned to a tenant", async () => {
    const registryData = {
      institutions: [...agency, ...aoo, ...uo],
      attributes,
    };

    const assignedAttributes = attributes.slice(0, 2);

    const tenantSeed: TenantSeed[] = [
      {
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        originId: "1",
        description: "tenant1",
        attributes: [
          {
            origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
            code: assignedAttributes[0].code,
          },
          {
            origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
            code: assignedAttributes[1].code,
          },
        ],
      },
    ];

    const platformAttributes: Attribute[] = [];

    const newAttributes = getNewAttributes(
      registryData,
      tenantSeed,
      platformAttributes,
      loggerInstance
    );

    expect(newAttributes).toEqual(assignedAttributes);
  });

  it("doesn't create any attribute if already present in the platform", async () => {
    const registryData = {
      institutions: [...agency, ...aoo, ...uo],
      attributes,
    };

    const assignedAttributes = attributes.slice(0, 2);

    const tenantSeed: TenantSeed[] = [
      {
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        originId: "1",
        description: "tenant1",
        attributes: [
          {
            origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
            code: assignedAttributes[0].code,
          },
          {
            origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
            code: assignedAttributes[1].code,
          },
        ],
      },
    ];

    const platformAttributes: Attribute[] = assignedAttributes.map((a) => ({
      ...a,
      creationTime: new Date(),
      kind: attributeKind.certified,
      id: unsafeBrandId(randomUUID()),
    }));

    const newAttributes = getNewAttributes(
      registryData,
      tenantSeed,
      platformAttributes,
      loggerInstance
    );

    expect(newAttributes).toEqual([]);
  });

  it("doesn't create any attribute if are not to assign to any tenant", async () => {
    const registryData = {
      institutions: [...agency, ...aoo, ...uo],
      attributes,
    };

    const tenantSeed: TenantSeed[] = [
      {
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        originId: "1",
        description: "tenant1",
        attributes: [],
      },
    ];

    const platformAttributes: Attribute[] = [];

    const newAttributes = getNewAttributes(
      registryData,
      tenantSeed,
      platformAttributes,
      loggerInstance
    );

    expect(newAttributes).toEqual([]);
  });

  it("should not return AOO/UO attributes when the feature flag is disabled", () => {
    expect(
      getNewAttributes(aooUoRegistryData, aooUoSeeds, [], loggerInstance)
    ).toEqual([]);
  });

  it("should return AOO/UO attributes with composed names, handling collisions and excluding SCEC", () => {
    const aooAttributeName = "SCPGI di Scuola Primaria Giovanni Pascoli";
    const uoWithAooAttributeName =
      "Ufficio per la transizione al Digitale di SCPGI di Scuola Primaria Giovanni Pascoli";
    const uoWithoutAooAttributeName =
      "Ufficio per la transizione al Digitale di LICEO SCIENTIFICO STATALE GALILEO GALILEI";

    config.featureFlagAooUoAttributes = true;
    const result = getNewAttributes(
      aooUoRegistryData,
      aooUoSeeds,
      [],
      loggerInstance
    );
    expect(result.map((a) => [a.code, a.name])).toEqual([
      ["A001", aooAttributeName],
      ["U001", uoWithAooAttributeName],
      ["U002", `${uoWithoutAooAttributeName} (U002)`],
      ["U003", `${uoWithoutAooAttributeName} (U003)`],
    ]);
  });

  it("should return AOO/UO attributes idempotently and suffix names already in the platform", () => {
    const uoWithAooAttributeName =
      "Ufficio per la transizione al Digitale di SCPGI di Scuola Primaria Giovanni Pascoli";
    const platformAttributes: Attribute[] = [
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "A001",
        name: "x",
      },
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "Z",
        name: uoWithAooAttributeName,
      },
    ];
    config.featureFlagAooUoAttributes = true;
    const result = getNewAttributes(
      aooUoRegistryData,
      aooUoSeeds,
      platformAttributes,
      loggerInstance
    );
    expect(result.map((a) => a.code)).toEqual(["U001", "U002", "U003"]);
    expect(result[0].name).toBe(`${uoWithAooAttributeName} (U001)`);
  });

  it("should return AOO/UO attributes case-insensitively and omit suffixed name collisions", () => {
    const aooAttributeName = "SCPGI di Scuola Primaria Giovanni Pascoli";
    const uoWithAooAttributeName =
      "Ufficio per la transizione al Digitale di SCPGI di Scuola Primaria Giovanni Pascoli";
    const uoWithoutAooAttributeName =
      "Ufficio per la transizione al Digitale di LICEO SCIENTIFICO STATALE GALILEO GALILEI";
    const uoWithoutAooAttributeNameWithCode = `${uoWithoutAooAttributeName} (U002)`;
    const lowercaseUoWithAooAttributeName =
      "ufficio per la transizione al digitale di scpgi di scuola primaria giovanni pascoli";

    const platformAttributes: Attribute[] = [
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "Z",
        name: lowercaseUoWithAooAttributeName,
      },
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "Y",
        name: uoWithoutAooAttributeNameWithCode,
      },
    ];
    config.featureFlagAooUoAttributes = true;
    const result = getNewAttributes(
      { institutions: aooUoInstitutions, attributes: [] },
      aooUoSeeds,
      platformAttributes,
      loggerInstance
    );
    expect(result.map((a) => [a.code, a.name])).toEqual([
      ["A001", aooAttributeName],
      ["U001", `${uoWithAooAttributeName} (U001)`],
      ["U003", `${uoWithoutAooAttributeName} (U003)`],
    ]);
    expect(error).toHaveBeenCalledWith(
      `Skipping creation of certified attribute identifying an AOO/UO IPA/U002 with name "${uoWithoutAooAttributeNameWithCode}": generated attribute name is already in use`
    );
  });

  it("should omit a suffix colliding with an earlier new attribute name", () => {
    config.featureFlagAooUoAttributes = true;
    const institutions = ["A000", "A001", "A002"].map((originId) =>
      getMockInstitution({
        originId,
        classification: tenantUnitType.AOO,
        subUnit: {
          name: "Unit",
          entityName: originId === "A000" ? "Entity (A001)" : "Entity",
          entityIpaCode: "ROOT",
        },
        category: "SA",
      })
    );
    const seeds = institutions.map((i) => ({
      origin: i.origin,
      originId: i.originId,
      description: i.description,
      attributes: [],
    }));

    const result = getNewAttributes(
      { institutions, attributes: [] },
      seeds,
      [],
      loggerInstance
    );

    expect(result.map((a) => a.code)).toEqual(["A000", "A002"]);
    expect(result[1].name).toBe("Unit di Entity (A002)");
    expect(error).toHaveBeenCalledWith(
      'Skipping creation of certified attribute identifying an AOO/UO IPA/A001 with name "Unit di Entity (A001)": generated attribute name is already in use'
    );
  });

  it("should omit a suffix colliding with the generated name of an existing certified attribute identifying an AOO/UO", () => {
    config.featureFlagAooUoAttributes = true;
    const institutions = ["A001", "A002", "A003"].map((originId) =>
      getMockInstitution({
        originId,
        classification: tenantUnitType.AOO,
        subUnit: {
          name: "Unit",
          entityName: originId === "A001" ? "Entity (A002)" : "Entity",
          entityIpaCode: "ROOT",
        },
        category: "SA",
      })
    );
    const seeds = institutions.map((institution) => ({
      origin: institution.origin,
      originId: institution.originId,
      description: institution.description,
      attributes: [],
    }));
    const platformAttributes: Attribute[] = [
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "A001",
        name: "Existing name",
      },
    ];

    const result = getNewAttributes(
      { institutions, attributes: [] },
      seeds,
      platformAttributes,
      loggerInstance
    );

    expect(result.map((attribute) => attribute.code)).toEqual(["A003"]);
  });

  it("should omit a certified attribute identifying an AOO/UO already in the platform", () => {
    config.featureFlagAooUoAttributes = true;
    const institutions = [
      getMockInstitution({
        originId: "A001",
        classification: tenantUnitType.AOO,
        subUnit: {
          name: "Unit",
          entityName: "Entity (A002)",
          entityIpaCode: "ROOT",
        },
        category: "SA",
      }),
      ...["A002", "A003"].map((originId) =>
        getMockInstitution({
          originId,
          classification: "AOO",
          subUnit: {
            name: "Unit",
            entityName: "Entity",
            entityIpaCode: "ROOT",
          },
          category: "SA",
        })
      ),
    ];
    const seeds = institutions.map((institution) => ({
      origin: institution.origin,
      originId: institution.originId,
      description: institution.description,
      attributes: [],
    }));
    const platformAttributes: Attribute[] = [
      {
        ...getMockAttribute(),
        origin: PUBLIC_ADMINISTRATIONS_IDENTIFIER,
        code: "A002",
      },
    ];

    const result = getNewAttributes(
      { institutions, attributes: [] },
      seeds,
      platformAttributes,
      loggerInstance
    );

    expect(result.map((attribute) => attribute.code)).toEqual(["A001", "A003"]);
    expect(error).not.toHaveBeenCalled();
  });
});
