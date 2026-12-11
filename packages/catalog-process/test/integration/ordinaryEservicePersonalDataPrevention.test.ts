import { catalogApi } from "pagopa-interop-api-clients";
import {
  getMockAuthData,
  getMockContext,
  getMockDescriptor,
  getMockDocument,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  DescriptorId,
  descriptorState,
  EService,
  EServiceTemplateId,
  generateId,
  operationForbidden,
} from "pagopa-interop-models";
import { match } from "ts-pattern";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { config } from "../../src/config/config.js";
import {
  eServiceUpdateSameNameConflict,
  inconsistentDailyCalls,
  invalidDelegationFlags,
} from "../../src/model/domain/errors.js";
import {
  addOneEService,
  catalogService,
  countEserviceEvents,
  detectionTransport,
  fileManager,
  postgresDB,
  prevention,
  readLastEserviceEvent,
  tokenGet,
} from "../integrationUtils.js";
import { buildDescriptorSeedForEserviceCreation } from "../mockUtils.js";

describe.each(["create", "put", "name"] as const)(
  "ordinary %s personal data prevention",
  (operation) => {
    const originalFlag = config.featureFlagPersonalDataPrevention;
    beforeEach(() => {
      config.featureFlagPersonalDataPrevention = true;
    });
    afterEach(() => {
      config.featureFlagPersonalDataPrevention = originalFlag;
    });

    async function prepare(): Promise<{
      eservice: EService;
      ctx: ReturnType<typeof getMockContext>;
      seed: catalogApi.EServiceSeed;
      fields: Array<{ fieldId: string; text: string }>;
      invoke: () => ReturnType<typeof catalogService.createEService>;
      eventCount: () => Promise<number>;
    }> {
      const eservice: EService = {
        ...getMockEService(),
        technology: "Rest",
        descriptors: [
          {
            ...getMockDescriptor(
              operation === "name"
                ? descriptorState.published
                : descriptorState.draft
            ),
            interface: getMockDocument(),
          },
        ],
      };
      if (operation !== "create") {
        await addOneEService(eservice);
      }
      const ctx = getMockContext({
        authData: getMockAuthData(eservice.producerId),
      });
      const seed: catalogApi.EServiceSeed = {
        name: "  Updated ordinary name  ",
        description: "  Updated ordinary description  ",
        technology: "REST",
        mode: "DELIVER",
        descriptor: buildDescriptorSeedForEserviceCreation(getMockDescriptor()),
      };
      const fields = [
        { fieldId: "name", text: seed.name },
        ...(operation !== "name"
          ? [{ fieldId: "description", text: seed.description }]
          : []),
      ];
      const invoke = (): ReturnType<typeof catalogService.createEService> =>
        match(operation)
          .with("create", () => catalogService.createEService(seed, ctx))
          .with("put", () =>
            catalogService.updateEService(eservice.id, seed, ctx)
          )
          .with("name", () =>
            catalogService.updateEServiceName(eservice.id, seed.name, ctx)
          )
          .exhaustive();
      const eventCount = async (): Promise<number> => {
        const { count } = await postgresDB.one<{ count: string }>(
          "SELECT COUNT(*) AS count FROM catalog.events"
        );
        return Number(count);
      };
      return { eservice, ctx, seed, fields, invoke, eventCount };
    }

    it("checks exact submitted values in one batch before persisting", async () => {
      const { fields, ctx, invoke } = await prepare();
      const result = await invoke();
      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        { fields },
        { correlationId: ctx.correlationId, logger: ctx.logger }
      );
      expect(tokenGet).toHaveBeenCalledTimes(1);
      expect(detectionTransport).toHaveBeenCalledTimes(1);
      expect(result.data).toMatchObject(
        Object.fromEntries(fields.map(({ fieldId, text }) => [fieldId, text]))
      );
      expect(await countEserviceEvents(result.data.id)).toBe(2);
      expect(await readLastEserviceEvent(result.data.id)).toMatchObject({
        version: "1",
        type: match(operation)
          .with("create", () => "EServiceDescriptorAdded")
          .with("put", () => "DraftEServiceUpdated")
          .with("name", () => "EServiceNameUpdated")
          .exhaustive(),
      });
    });

    it.each(
      operation === "name" ? ["name"] : ["name", "description", "combined"]
    )(
      "blocks detected %s without events or interface deletion",
      async (detected) => {
        const { fields, seed, invoke, eventCount } = await prepare();
        seed.technology = "SOAP";
        detectionTransport.mockResolvedValueOnce({
          results: fields.map(({ fieldId }) => ({
            fieldId,
            detectedCategories:
              detected === "combined" || fieldId === detected
                ? ["EMAIL_ADDRESS"]
                : [],
          })),
        });
        const before = await eventCount();
        const deletion = vi.spyOn(fileManager, "delete");
        try {
          await expect(invoke()).rejects.toMatchObject({
            code: "personalDataRejected",
          });
          expect(await eventCount()).toBe(before);
          expect(deletion).not.toHaveBeenCalled();
        } finally {
          deletion.mockRestore();
        }
      }
    );

    it("bypasses detection when the flag is off", async () => {
      config.featureFlagPersonalDataPrevention = false;
      const { invoke } = await prepare();
      tokenGet.mockRejectedValueOnce(new Error("synthetic token failure"));
      const result = await invoke();
      expect(await countEserviceEvents(result.data.id)).toBe(2);
      expect(prevention.assertAllowed).not.toHaveBeenCalled();
      expect(tokenGet).not.toHaveBeenCalled();
      expect(detectionTransport).not.toHaveBeenCalled();
    });

    it.each(["token", "detector"])(
      "fails open on %s unavailability",
      async (failure) => {
        const { invoke } = await prepare();
        if (failure === "token") {
          tokenGet.mockRejectedValueOnce(new Error("synthetic token failure"));
        } else {
          detectionTransport.mockRejectedValueOnce(
            new Error("synthetic detector failure")
          );
        }
        const result = await invoke();
        expect(await countEserviceEvents(result.data.id)).toBe(2);
      }
    );

    it("awaits the verdict before appending or deleting interfaces", async () => {
      const { seed, invoke, eventCount } = await prepare();
      seed.technology = "SOAP";
      let entered!: () => void;
      let release!: () => void;
      const started = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const verdict = new Promise<void>((resolve) => {
        release = resolve;
      });
      prevention.assertAllowed.mockImplementationOnce(() => {
        entered();
        return verdict;
      });
      const before = await eventCount();
      const deletion = vi
        .spyOn(fileManager, "delete")
        .mockResolvedValue(undefined);
      const pending = invoke();
      try {
        await started;
        expect(await eventCount()).toBe(before);
        expect(deletion).not.toHaveBeenCalled();
      } finally {
        release();
        try {
          await pending;
        } finally {
          deletion.mockRestore();
        }
      }
      expect(await eventCount()).toBe(
        before + (operation === "create" ? 2 : 1)
      );
    });

    it("preserves domain errors before invoking prevention", async () => {
      const { eservice, ctx, seed, invoke, eventCount } = await prepare();
      const before = await eventCount();
      if (operation === "create") {
        seed.isConsumerDelegable = false;
        seed.isClientAccessDelegable = true;
        await expect(invoke()).rejects.toEqual(
          invalidDelegationFlags(false, true)
        );
      } else {
        ctx.authData.organizationId = generateId();
        await expect(invoke()).rejects.toEqual(operationForbidden);
        expect(await countEserviceEvents(eservice.id)).toBe(1);
      }
      expect(await eventCount()).toBe(before);
      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });

    it("keeps final operation validation ahead of prevention", async () => {
      const { eservice, seed, invoke, eventCount } = await prepare();
      const before = await eventCount();
      const expected = match(operation)
        .with("create", () => {
          seed.descriptor.dailyCallsPerConsumer = 2;
          seed.descriptor.dailyCallsTotal = 1;
          return inconsistentDailyCalls();
        })
        .with("put", () => {
          seed.isConsumerDelegable = false;
          seed.isClientAccessDelegable = true;
          return invalidDelegationFlags(false, true);
        })
        .with("name", () => {
          seed.name = eservice.name;
          return eServiceUpdateSameNameConflict(eservice.id);
        })
        .exhaustive();
      await expect(invoke()).rejects.toEqual(expected);
      expect(await eventCount()).toBe(before);
      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    });

    if (operation !== "create") {
      it("rejects template instances without invoking prevention", async () => {
        const { eservice, seed, ctx } = await prepare();
        const templateInstance: EService = {
          ...eservice,
          id: generateId(),
          descriptors: eservice.descriptors.map((descriptor) => ({
            ...descriptor,
            id: generateId<DescriptorId>(),
            interface: descriptor.interface
              ? { ...descriptor.interface, id: generateId() }
              : undefined,
          })),
          templateId: generateId<EServiceTemplateId>(),
        };
        await addOneEService(templateInstance);
        const pending =
          operation === "put"
            ? catalogService.updateEService(templateInstance.id, seed, ctx)
            : catalogService.updateEServiceName(
                templateInstance.id,
                seed.name,
                ctx
              );
        await expect(pending).rejects.toMatchObject({
          code: "templateInstanceNotAllowed",
        });
        expect(await countEserviceEvents(templateInstance.id)).toBe(1);
        expect(prevention.assertAllowed).not.toHaveBeenCalled();
      });
    }
  }
);
