/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { catalogApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import {
  getMockAuthData,
  getMockContext,
  getMockContextM2MAdmin,
  getMockDelegation,
  getMockDescriptor,
  getMockDocument,
  getMockEService,
  getMockEServiceTemplate,
  getMockEServiceTemplateVersion,
  getMockTenant,
  getMockValidRiskAnalysis,
} from "pagopa-interop-commons-test";
import {
  delegationKind,
  delegationState,
  Descriptor,
  descriptorState,
  EService,
  eserviceMode,
  EServiceTemplate,
  eserviceTemplateVersionState,
  RiskAnalysis,
  Tenant,
  TenantId,
  tenantKind,
} from "pagopa-interop-models";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config } from "../../src/config/config.js";
import {
  addOneDelegation,
  addOneEService,
  addOneEServiceTemplate,
  addOneTenant,
  catalogService,
  detectionTransport,
  fileManager,
  postgresDB,
  prevention,
} from "../integrationUtils.js";
import {
  buildCreateDescriptorSeed,
  buildDescriptorSeedForEserviceCreation,
  buildDocumentSeed,
  buildInterfaceSeed,
  buildRiskAnalysisSeed,
  buildUpdateDescriptorSeed,
} from "../mockUtils.js";

type Field = { fieldId: string; text: string };
type Case = {
  operation: string;
  // Stores the fixtures; returns the write and the fields it must check.
  prepare: () => Promise<{ invoke: () => Promise<unknown>; fields: Field[] }>;
};

const producer: Tenant = { ...getMockTenant(), kind: tenantKind.PA };
const delegate: Tenant = { ...getMockTenant(), kind: tenantKind.PA };

const contextOf = (tenantId: TenantId): ReturnType<typeof getMockContext> =>
  getMockContext({ authData: getMockAuthData(tenantId) });

const eserviceWith = (
  descriptor: Descriptor,
  overrides: Partial<EService> = {}
): EService => ({
  ...getMockEService(),
  producerId: producer.id,
  descriptors: [descriptor],
  ...overrides,
});

const addEServiceWithDelegation = async (eservice: EService): Promise<void> => {
  await addOneTenant(producer);
  await addOneTenant(delegate);
  await addOneEService(eservice);
  await addOneDelegation(
    getMockDelegation({
      kind: delegationKind.delegatedProducer,
      eserviceId: eservice.id,
      delegatorId: producer.id,
      delegateId: delegate.id,
      state: delegationState.active,
    })
  );
};

const publishedDescriptor = (): Descriptor => ({
  ...getMockDescriptor(descriptorState.published),
  interface: getMockDocument(),
});

// Free-text answers of the PA 3.2 form returned by getMockValidRiskAnalysis:
// answers to choice questions are not checked.
const riskAnalysisFreeTextFields: Field[] = [
  {
    fieldId: "riskAnalysisForm.answers.institutionalPurpose",
    text: "MyPurpose",
  },
  {
    fieldId: "riskAnalysisForm.answers.otherPersonalDataTypes",
    text: "MyDataTypes",
  },
  { fieldId: "riskAnalysisForm.answers.legalObligationReference", text: "YES" },
  { fieldId: "riskAnalysisForm.answers.ruleOfLawText", text: "TheLaw" },
  {
    fieldId: "riskAnalysisForm.answers.reasonPolicyNotProvided",
    text: "Because",
  },
  { fieldId: "riskAnalysisForm.answers.dataRetentionPeriod", text: "10" },
];

const receiveEService = (riskAnalysis: RiskAnalysis[] = []): EService =>
  eserviceWith(getMockDescriptor(descriptorState.draft), {
    mode: eserviceMode.receive,
    personalData: true,
    riskAnalysis,
  });

// Published template whose document is in the bucket, so that creating an
// instance copies it.
const addTemplateWithDocument = async (): Promise<EServiceTemplate> => {
  const document = getMockDocument();
  await fileManager.storeBytes(
    {
      bucket: config.s3Bucket,
      path: config.eserviceDocumentsPath,
      resourceId: document.id,
      name: document.name,
      content: Buffer.from("content"),
    },
    genericLogger
  );
  const template: EServiceTemplate = {
    ...getMockEServiceTemplate(),
    versions: [
      {
        ...getMockEServiceTemplateVersion(),
        state: eserviceTemplateVersionState.published,
        docs: [
          {
            ...document,
            path: `${config.eserviceDocumentsPath}/${document.id}/${document.name}`,
          },
        ],
      },
    ],
    personalData: false,
  };
  await addOneEServiceTemplate(template);
  return template;
};

const cases: Case[] = [
  {
    operation: "createEService",
    prepare: async () => {
      const seed: catalogApi.EServiceSeed = {
        name: "New e-service",
        description: "New e-service description",
        technology: "REST",
        mode: "DELIVER",
        descriptor: {
          ...buildDescriptorSeedForEserviceCreation(getMockDescriptor()),
          description: "New version description",
        },
      };
      return {
        invoke: () =>
          catalogService.createEService(seed, contextOf(producer.id)),
        fields: [
          { fieldId: "name", text: seed.name },
          { fieldId: "description", text: seed.description },
          {
            fieldId: "descriptor.description",
            text: "New version description",
          },
        ],
      };
    },
  },
  {
    operation: "createDescriptor",
    prepare: async () => {
      const eservice = eserviceWith({
        ...publishedDescriptor(),
        description: "Existing version description",
      });
      await addOneEService(eservice);
      const seed: catalogApi.EServiceDescriptorSeed = {
        ...buildCreateDescriptorSeed(getMockDescriptor()),
        description: "New version description",
      };
      return {
        invoke: () =>
          catalogService.createDescriptor(
            eservice.id,
            seed,
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "description", text: "New version description" }],
      };
    },
  },
  {
    operation: "updateDraftDescriptor",
    prepare: async () => {
      const descriptor = getMockDescriptor(descriptorState.draft);
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      const seed: catalogApi.UpdateEServiceDescriptorSeed = {
        ...buildUpdateDescriptorSeed(descriptor),
        description: "Updated version description",
      };
      return {
        invoke: () =>
          catalogService.updateDraftDescriptor(
            eservice.id,
            descriptor.id,
            seed,
            contextOf(producer.id)
          ),
        fields: [
          { fieldId: "description", text: "Updated version description" },
        ],
      };
    },
  },
  {
    operation: "patchUpdateDraftDescriptor",
    prepare: async () => {
      const descriptor = getMockDescriptor(descriptorState.draft);
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.patchUpdateDraftDescriptor(
            eservice.id,
            descriptor.id,
            { description: "Patched version description" },
            getMockContextM2MAdmin({ organizationId: producer.id })
          ),
        fields: [
          { fieldId: "description", text: "Patched version description" },
        ],
      };
    },
  },
  {
    operation: "createRiskAnalysis",
    prepare: async () => {
      const eservice = receiveEService();
      await addOneTenant(producer);
      await addOneEService(eservice);
      const seed: catalogApi.EServiceRiskAnalysisSeed = {
        ...buildRiskAnalysisSeed(getMockValidRiskAnalysis(tenantKind.PA)),
        name: "New risk analysis",
      };
      return {
        invoke: () =>
          catalogService.createRiskAnalysis(
            eservice.id,
            seed,
            contextOf(producer.id)
          ),
        fields: [
          { fieldId: "name", text: "New risk analysis" },
          ...riskAnalysisFreeTextFields,
        ],
      };
    },
  },
  {
    operation: "updateRiskAnalysis",
    prepare: async () => {
      const riskAnalysis = getMockValidRiskAnalysis(tenantKind.PA);
      const eservice = receiveEService([riskAnalysis]);
      await addOneTenant(producer);
      await addOneEService(eservice);
      const { riskAnalysisForm } = buildRiskAnalysisSeed(riskAnalysis);
      // Only the name and the changed answer are checked.
      const seed: catalogApi.EServiceRiskAnalysisSeed = {
        name: "Updated risk analysis",
        riskAnalysisForm: {
          ...riskAnalysisForm,
          answers: {
            ...riskAnalysisForm.answers,
            institutionalPurpose: ["UpdatedPurpose"],
          },
        },
      };
      return {
        invoke: () =>
          catalogService.updateRiskAnalysis(
            eservice.id,
            riskAnalysis.id,
            seed,
            contextOf(producer.id)
          ),
        fields: [
          { fieldId: "name", text: "Updated risk analysis" },
          {
            fieldId: "riskAnalysisForm.answers.institutionalPurpose",
            text: "UpdatedPurpose",
          },
        ],
      };
    },
  },
  {
    operation: "scheduleEServiceArchiving",
    prepare: async () => {
      const eservice = eserviceWith(publishedDescriptor());
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.scheduleEServiceArchiving(
            eservice.id,
            { archivingReason: "Archiving reason", gracePeriodDays: 30 },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "archivingReason", text: "Archiving reason" }],
      };
    },
  },
  {
    operation: "submitDelegatedEServiceArchiving",
    prepare: async () => {
      const eservice = eserviceWith(publishedDescriptor());
      await addEServiceWithDelegation(eservice);
      return {
        invoke: () =>
          catalogService.submitDelegatedEServiceArchiving(
            eservice.id,
            { archivingReason: "Archiving reason", gracePeriodDays: 30 },
            contextOf(delegate.id)
          ),
        fields: [{ fieldId: "archivingReason", text: "Archiving reason" }],
      };
    },
  },
  {
    operation: "rejectDelegatedEServiceArchiving",
    prepare: async () => {
      const eservice = eserviceWith(publishedDescriptor(), {
        delegatedArchivingRequest: [
          {
            gracePeriodDays: 60,
            requestedAt: new Date(),
            requesterId: delegate.id,
            archivingReason: "Archiving reason",
          },
        ],
      });
      await addEServiceWithDelegation(eservice);
      return {
        invoke: () =>
          catalogService.rejectDelegatedEServiceArchiving(
            eservice.id,
            { rejectionReason: "Rejection reason" },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "rejectionReason", text: "Rejection reason" }],
      };
    },
  },
  {
    operation: "rejectDelegatedDescriptorArchiving",
    prepare: async () => {
      const descriptor: Descriptor = {
        ...getMockDescriptor(descriptorState.deprecated),
        interface: getMockDocument(),
        delegatedArchivingRequest: [
          {
            gracePeriodDays: 60,
            requestedAt: new Date(),
            requesterId: delegate.id,
          },
        ],
      };
      const eservice = eserviceWith(descriptor);
      await addEServiceWithDelegation(eservice);
      return {
        invoke: () =>
          catalogService.rejectDelegatedDescriptorArchiving(
            eservice.id,
            descriptor.id,
            { rejectionReason: "Rejection reason" },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "rejectionReason", text: "Rejection reason" }],
      };
    },
  },
  {
    operation: "rejectDelegatedEServiceDescriptor",
    prepare: async () => {
      const descriptor: Descriptor = {
        ...getMockDescriptor(descriptorState.waitingForApproval),
        interface: getMockDocument(),
      };
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.rejectDelegatedEServiceDescriptor(
            eservice.id,
            descriptor.id,
            { rejectionReason: "Rejection reason" },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "rejectionReason", text: "Rejection reason" }],
      };
    },
  },
  {
    operation: "updateEServiceTemplateInstance",
    prepare: async () => {
      const template = getMockEServiceTemplate();
      const eservice = eserviceWith(
        {
          ...getMockDescriptor(descriptorState.draft),
          interface: getMockDocument(),
        },
        { name: template.name, templateId: template.id }
      );
      await addOneEServiceTemplate(template);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.updateEServiceTemplateInstance(
            eservice.id,
            { instanceLabel: "  New label  " },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "instanceLabel", text: "New label" }],
      };
    },
  },
  {
    operation: "createEServiceInstanceFromTemplate",
    prepare: async () => {
      await addOneTenant(producer);
      const template = await addTemplateWithDocument();
      return {
        invoke: () =>
          catalogService.createEServiceInstanceFromTemplate(
            template.id,
            { instanceLabel: "New label" },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "instanceLabel", text: "New label" }],
      };
    },
  },
  {
    operation: "updateEServiceInstanceLabelAfterPublication",
    prepare: async () => {
      const template = getMockEServiceTemplate();
      const eservice = eserviceWith(publishedDescriptor(), {
        name: template.name,
        templateId: template.id,
      });
      await addOneEServiceTemplate(template);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.updateEServiceInstanceLabelAfterPublication(
            eservice.id,
            "New label",
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "instanceLabel", text: "New label" }],
      };
    },
  },
  {
    operation: "uploadDocument",
    prepare: async () => {
      const descriptor = getMockDescriptor(descriptorState.draft);
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.uploadDocument(
            eservice.id,
            descriptor.id,
            {
              ...buildDocumentSeed(),
              prettyName: "Service manual",
              fileName: "service-manual.pdf",
            },
            contextOf(producer.id)
          ),
        fields: [
          { fieldId: "prettyName", text: "Service manual" },
          { fieldId: "fileName", text: "service-manual.pdf" },
        ],
      };
    },
  },
  {
    operation: "uploadDocument (interface)",
    prepare: async () => {
      const descriptor = getMockDescriptor(descriptorState.draft);
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.uploadDocument(
            eservice.id,
            descriptor.id,
            { ...buildInterfaceSeed(), fileName: "service-api.yaml" },
            contextOf(producer.id)
          ),
        fields: [
          { fieldId: "prettyName", text: "prettyName" },
          { fieldId: "fileName", text: "service-api.yaml" },
        ],
      };
    },
  },
  {
    operation: "updateDocument",
    prepare: async () => {
      const document = getMockDocument();
      const descriptor: Descriptor = {
        ...getMockDescriptor(descriptorState.draft),
        docs: [document],
      };
      const eservice = eserviceWith(descriptor);
      await addOneEService(eservice);
      return {
        invoke: () =>
          catalogService.updateDocument(
            eservice.id,
            descriptor.id,
            document.id,
            { prettyName: "Service manual" },
            contextOf(producer.id)
          ),
        fields: [{ fieldId: "prettyName", text: "Service manual" }],
      };
    },
  },
];

const eventCount = async (): Promise<number> => {
  const { count } = await postgresDB.one<{ count: string }>(
    "SELECT COUNT(*) AS count FROM catalog.events"
  );
  return Number(count);
};

describe("catalog fields personal data prevention", () => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
    vi.spyOn(fileManager, "copy");
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
    vi.mocked(fileManager.copy).mockRestore();
  });

  it.each(cases)(
    "$operation checks the submitted text before persisting",
    async ({ prepare }) => {
      const { invoke, fields } = await prepare();
      const before = await eventCount();
      await invoke();
      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        { fields },
        expect.anything()
      );
      expect(await eventCount()).toBeGreaterThan(before);
    }
  );

  it.each(cases)(
    "$operation writes no events when personal data is detected",
    async ({ prepare }) => {
      const { invoke, fields } = await prepare();
      detectionTransport.mockResolvedValueOnce({
        results: fields.map(({ fieldId }, index) => ({
          fieldId,
          detectedCategories:
            index === fields.length - 1 ? ["EMAIL_ADDRESS"] : [],
        })),
      });
      const before = await eventCount();
      await expect(invoke()).rejects.toMatchObject({
        code: "personalDataRejected",
      });
      expect(await eventCount()).toBe(before);
      expect(fileManager.copy).not.toHaveBeenCalled();
    }
  );

  it("createDescriptor does not check the description the BFF copies from the latest version", async () => {
    const eservice = eserviceWith({
      ...publishedDescriptor(),
      description: "Latest version description",
    });
    await addOneEService(eservice);
    await catalogService.createDescriptor(
      eservice.id,
      {
        ...buildCreateDescriptorSeed(getMockDescriptor()),
        description: "Latest version description",
      },
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("createDescriptor checks an M2M description equal to the latest version", async () => {
    const eservice = eserviceWith({
      ...publishedDescriptor(),
      description: "Latest version description",
    });
    await addOneEService(eservice);
    await catalogService.createDescriptor(
      eservice.id,
      {
        ...buildCreateDescriptorSeed(getMockDescriptor()),
        description: "Latest version description",
      },
      getMockContextM2MAdmin({ organizationId: producer.id })
    );
    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      {
        fields: [
          { fieldId: "description", text: "Latest version description" },
        ],
      },
      expect.anything()
    );
  });

  it("createDescriptor checks a description equal to an older version", async () => {
    const olderDescriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.deprecated),
      interface: getMockDocument(),
      version: "1",
      description: "Older version description",
    };
    const latestDescriptor: Descriptor = {
      ...publishedDescriptor(),
      version: "2",
      description: "Latest version description",
    };
    const eservice: EService = {
      ...eserviceWith(latestDescriptor),
      descriptors: [olderDescriptor, latestDescriptor],
    };
    await addOneEService(eservice);
    await catalogService.createDescriptor(
      eservice.id,
      {
        ...buildCreateDescriptorSeed(getMockDescriptor()),
        description: "Older version description",
      },
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      {
        fields: [{ fieldId: "description", text: "Older version description" }],
      },
      expect.anything()
    );
  });

  it("patchUpdateDraftDescriptor does not check an omitted description", async () => {
    const descriptor = getMockDescriptor(descriptorState.draft);
    const eservice = eserviceWith(descriptor);
    await addOneEService(eservice);
    await catalogService.patchUpdateDraftDescriptor(
      eservice.id,
      descriptor.id,
      { voucherLifespan: 120 },
      getMockContextM2MAdmin({ organizationId: producer.id })
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  // The e-service import sets the async exchange properties of the new draft
  // with a full update that sends its description again.
  const asyncDraftSeed = (
    descriptor: Descriptor,
    description: string
  ): catalogApi.UpdateEServiceDescriptorSeed => ({
    ...buildUpdateDescriptorSeed(descriptor),
    description,
    asyncExchangeProperties: {
      responseTime: 60,
      resourceAvailableTime: 120,
      confirmation: true,
      bulk: false,
      maxResultSet: 100,
    },
  });

  it("updateDraftDescriptor does not check an unchanged description on an async draft", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.draft),
      description: "Draft version description",
    };
    const eservice: EService = {
      ...eserviceWith(descriptor),
      asyncExchange: true,
    };
    await addOneEService(eservice);
    const before = await eventCount();
    await catalogService.updateDraftDescriptor(
      eservice.id,
      descriptor.id,
      asyncDraftSeed(descriptor, "Draft version description"),
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(await eventCount()).toBeGreaterThan(before);
  });

  it("updateDraftDescriptor checks a changed description on an async draft", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.draft),
      description: "Draft version description",
    };
    const eservice: EService = {
      ...eserviceWith(descriptor),
      asyncExchange: true,
    };
    await addOneEService(eservice);
    detectionTransport.mockResolvedValueOnce({
      results: [
        { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
      ],
    });
    const before = await eventCount();
    await expect(
      catalogService.updateDraftDescriptor(
        eservice.id,
        descriptor.id,
        asyncDraftSeed(descriptor, "Updated version description"),
        contextOf(producer.id)
      )
    ).rejects.toMatchObject({ code: "personalDataRejected" });
    expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
      {
        fields: [
          { fieldId: "description", text: "Updated version description" },
        ],
      },
      expect.anything()
    );
    expect(await eventCount()).toBe(before);
  });

  it("updateDraftDescriptor still rejects an unchanged description with a hyperlink", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.draft),
      description: "Read https://example.com",
    };
    const eservice = eserviceWith(descriptor);
    await addOneEService(eservice);
    await expect(
      catalogService.updateDraftDescriptor(
        eservice.id,
        descriptor.id,
        buildUpdateDescriptorSeed(descriptor),
        contextOf(producer.id)
      )
    ).rejects.toMatchObject({ code: "hyperlinkDetectionError" });
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("updateEServiceTemplateInstance does not check an unchanged label when it changes the settings", async () => {
    const template = getMockEServiceTemplate();
    const eservice = eserviceWith(
      {
        ...getMockDescriptor(descriptorState.draft),
        interface: getMockDocument(),
      },
      {
        name: template.name,
        templateId: template.id,
        instanceLabel: "Same label",
        isSignalHubEnabled: false,
      }
    );
    await addOneEServiceTemplate(template);
    await addOneEService(eservice);
    const before = await eventCount();
    const updatedEService = await catalogService.updateEServiceTemplateInstance(
      eservice.id,
      { instanceLabel: "  Same label  ", isSignalHubEnabled: true },
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(updatedEService.isSignalHubEnabled).toBe(true);
    expect(await eventCount()).toBeGreaterThan(before);
  });

  it("updateEServiceInstanceLabelAfterPublication does not check an unchanged label", async () => {
    const template = getMockEServiceTemplate();
    const eservice = eserviceWith(publishedDescriptor(), {
      name: template.name,
      templateId: template.id,
      instanceLabel: "Same label",
    });
    await addOneEServiceTemplate(template);
    await addOneEService(eservice);
    await catalogService.updateEServiceInstanceLabelAfterPublication(
      eservice.id,
      "Same label",
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("updateRiskAnalysis does not check an unchanged name and unchanged answers", async () => {
    const riskAnalysis = getMockValidRiskAnalysis(tenantKind.PA);
    const eservice = receiveEService([riskAnalysis]);
    await addOneTenant(producer);
    await addOneEService(eservice);
    const before = await eventCount();
    await catalogService.updateRiskAnalysis(
      eservice.id,
      riskAnalysis.id,
      buildRiskAnalysisSeed(riskAnalysis),
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(await eventCount()).toBeGreaterThan(before);
  });

  it("uploadDocument does not check the names of a document with a duplicated name", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.draft),
      docs: [{ ...getMockDocument(), prettyName: "Service manual" }],
    };
    const eservice = eserviceWith(descriptor);
    await addOneEService(eservice);
    await expect(
      catalogService.uploadDocument(
        eservice.id,
        descriptor.id,
        { ...buildDocumentSeed(), prettyName: "service manual" },
        contextOf(producer.id)
      )
    ).rejects.toMatchObject({ code: "documentPrettyNameDuplicate" });
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("updateDocument does not check an unchanged name", async () => {
    const document = { ...getMockDocument(), prettyName: "Service manual" };
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.draft),
      docs: [document],
    };
    const eservice = eserviceWith(descriptor);
    await addOneEService(eservice);
    const before = await eventCount();
    await catalogService.updateDocument(
      eservice.id,
      descriptor.id,
      document.id,
      { prettyName: "Service manual" },
      contextOf(producer.id)
    );
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(await eventCount()).toBeGreaterThan(before);
  });
});
