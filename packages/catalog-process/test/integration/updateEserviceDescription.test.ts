import { createServer } from "http";
import { AddressInfo } from "net";
import { piiValidatorApi } from "pagopa-interop-api-clients";
import {
  createPersonalDataPrevention,
  RefreshableInteropToken,
  DetectionResponse,
  personalDataPreventionUnavailable,
} from "pagopa-interop-commons";
import {
  decodeProtobufPayload,
  getMockContext,
  getMockDelegation,
  getMockAuthData,
  getMockDocument,
  getMockDescriptor,
  getMockEService,
} from "pagopa-interop-commons-test";
import {
  Descriptor,
  descriptorState,
  EService,
  toEServiceV2,
  operationForbidden,
  EServiceDescriptionUpdatedV2,
  delegationState,
  generateId,
  delegationKind,
  EServiceTemplateId,
  unsafeBrandId,
} from "pagopa-interop-models";
import { expect, describe, it, vi, afterEach, beforeEach } from "vitest";

import { config } from "../../src/config/config.js";
import {
  eserviceWithoutValidDescriptors,
  eServiceNotFound,
  templateInstanceNotAllowed,
  eServiceUpdateSameDescriptionConflict,
} from "../../src/model/domain/errors.js";
import {
  addOneEService,
  catalogService,
  readLastEserviceEvent,
  countEserviceEvents,
  addOneDelegation,
  prevention,
  tokenGet,
  detectionTransport,
} from "../integrationUtils.js";

describe("update eService description", () => {
  const originalFlag = config.featureFlagPersonalDataPrevention;
  beforeEach(() => {
    config.featureFlagPersonalDataPrevention = true;
  });
  afterEach(() => {
    config.featureFlagPersonalDataPrevention = originalFlag;
  });

  it.each(["detected", "token-failure"])(
    "bypasses prevention when OFF despite %s and persists one update",
    async (outcome) => {
      config.featureFlagPersonalDataPrevention = false;
      const eservice = {
        ...getMockEService(),
        descriptors: [getMockDescriptor(descriptorState.published)],
      };
      await addOneEService(eservice);
      detectionTransport.mockResolvedValueOnce({
        results: [
          { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
        ],
      });
      if (outcome === "token-failure") {
        tokenGet.mockRejectedValueOnce(new Error("synthetic token failure"));
      }
      const ctx = getMockContext({
        authData: getMockAuthData(eservice.producerId),
      });
      const warning = vi.spyOn(ctx.logger, "warn");
      try {
        await expect(
          catalogService.updateEServiceDescription(
            eservice.id,
            "OFF description",
            ctx
          )
        ).resolves.toMatchObject({
          data: { description: "OFF description" },
          metadata: { version: 1 },
        });
        expect(await countEserviceEvents(eservice.id)).toBe(2);
        const event = await readLastEserviceEvent(eservice.id);
        expect(event).toMatchObject({
          version: "1",
          type: "EServiceDescriptionUpdated",
        });
        expect(
          decodeProtobufPayload({
            messageType: EServiceDescriptionUpdatedV2,
            payload: event.data,
          })
        ).toMatchObject({ eservice: { description: "OFF description" } });
        expect(prevention.assertAllowed).not.toHaveBeenCalled();
        expect(tokenGet).not.toHaveBeenCalled();
        expect(detectionTransport).not.toHaveBeenCalled();
        expect(warning).not.toHaveBeenCalled();
      } finally {
        warning.mockRestore();
      }
    }
  );

  it("preserves producer authorization when OFF without appending or prevention", async () => {
    config.featureFlagPersonalDataPrevention = false;
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "OFF description",
        getMockContext({ authData: getMockAuthData() })
      )
    ).rejects.toThrowError(operationForbidden);
    expect(await countEserviceEvents(eservice.id)).toBe(1);
    expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
      version: "0",
      type: "EServiceAdded",
    });
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
    expect(tokenGet).not.toHaveBeenCalled();
    expect(detectionTransport).not.toHaveBeenCalled();
  });

  it("propagates an error outside the capability rejection contract without appending", async () => {
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    const error = new Error("ordinary service failure");
    prevention.assertAllowed.mockRejectedValueOnce(error);
    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "New description",
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      )
    ).rejects.toBe(error);
    expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
      version: "0",
    });
  });
  it.each([
    "clean",
    "detected",
    "http-503",
    "connection-reset",
    "malformed-response",
  ])(
    "preserves persistence policy after real detector transport %s",
    async (outcome) => {
      const server = createServer((req, res) => {
        req.resume();
        if (outcome === "connection-reset") {
          req.socket.destroy();
          return;
        }
        res.statusCode = outcome === "http-503" ? 503 : 200;
        res.setHeader("Content-Type", "application/json");
        res.end(
          outcome === "http-503"
            ? JSON.stringify({ detail: "transport-private-sentinel" })
            : outcome === "malformed-response"
              ? JSON.stringify({ results: "transport-private-sentinel" })
              : JSON.stringify({
                  results: [
                    {
                      fieldId: "description",
                      detectedCategories:
                        outcome === "detected" ? ["EMAIL_ADDRESS"] : [],
                    },
                  ],
                })
        );
      });
      await new Promise<void>((resolve) =>
        server.listen(0, "127.0.0.1", resolve)
      );
      try {
        const realPrevention = createPersonalDataPrevention({
          interopToken: { get: tokenGet } as unknown as RefreshableInteropToken,
          transport: piiValidatorApi.createPiiValidatorTransport({
            baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
          }),
        });
        vi.mocked(prevention.assertAllowed).mockImplementationOnce(
          realPrevention.assertAllowed
        );
        const eservice = {
          ...getMockEService(),
          descriptors: [getMockDescriptor(descriptorState.published)],
        };
        await addOneEService(eservice);
        const ctx = getMockContext({
          authData: getMockAuthData(eservice.producerId),
        });
        const warning = vi.spyOn(ctx.logger, "warn");
        try {
          const update = catalogService.updateEServiceDescription(
            eservice.id,
            "transport test description",
            ctx
          );
          if (outcome === "detected") {
            await expect(update).rejects.toMatchObject({
              code: "personalDataRejected",
            });
            expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
              version: "0",
              type: "EServiceAdded",
            });
            expect(await countEserviceEvents(eservice.id)).toBe(1);
          } else {
            await expect(update).resolves.toMatchObject({
              metadata: { version: 1 },
              data: { description: "transport test description" },
            });
            expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
              version: "1",
              type: "EServiceDescriptionUpdated",
            });
            expect(await countEserviceEvents(eservice.id)).toBe(2);
          }
          if (outcome === "clean" || outcome === "detected") {
            expect(warning).not.toHaveBeenCalled();
          } else {
            expect(warning).toHaveBeenCalledExactlyOnceWith(
              "Personal data prevention unavailable; proceeding with the operation"
            );
          }
        } finally {
          warning.mockRestore();
        }
      } finally {
        server.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve()))
        );
      }
    }
  );
  it("does not append while the verdict is pending", async () => {
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    let release!: () => void;
    const verdict = new Promise<DetectionResponse>((resolve) => {
      release = () =>
        resolve({
          results: [{ fieldId: "description", detectedCategories: [] }],
        });
    });
    let entered!: () => void;
    const started = new Promise<void>((resolve) => {
      entered = resolve;
    });
    detectionTransport.mockImplementationOnce(() => {
      entered();
      return verdict;
    });
    const ctx = getMockContext({
      authData: getMockAuthData(eservice.producerId),
    });
    const result = catalogService.updateEServiceDescription(
      eservice.id,
      "  Original Description  ",
      ctx
    );
    try {
      await started;
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(await countEserviceEvents(eservice.id)).toBe(1);
      expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
        version: "0",
        type: "EServiceAdded",
      });
      expect(prevention.assertAllowed).toHaveBeenCalledExactlyOnceWith(
        {
          fields: [
            { fieldId: "description", text: "  Original Description  " },
          ],
        },
        { correlationId: ctx.correlationId, logger: ctx.logger }
      );
    } finally {
      release();
      await result;
    }
    expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
      version: "1",
      type: "EServiceDescriptionUpdated",
    });
  });
  afterEach(() => {
    expect(tokenGet.mock.calls.length).toBeLessThanOrEqual(1);
  });
  it("blocks detected personal data with sanitized diagnostics", async () => {
    const results: DetectionResponse["results"] = [
      { fieldId: "description", detectedCategories: ["EMAIL_ADDRESS"] },
    ];
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    detectionTransport.mockResolvedValueOnce({ results });
    const ctx = getMockContext({
      authData: getMockAuthData(eservice.producerId),
    });
    const logs = [
      vi.spyOn(ctx.logger, "info"),
      vi.spyOn(ctx.logger, "error"),
      vi.spyOn(ctx.logger, "warn"),
      vi.spyOn(ctx.logger, "debug"),
    ];
    try {
      const failure = await catalogService
        .updateEServiceDescription(
          eservice.id,
          "description with sensitive-marker",
          ctx
        )
        .catch((err: unknown) => err);
      expect(failure).toMatchObject({ code: "personalDataRejected" });
      expect(JSON.stringify(failure)).not.toContain("sensitive-marker");
      expect(String(failure)).not.toContain("sensitive-marker");
      expect(
        logs
          .flatMap((log) => log.mock.calls)
          .flat()
          .join(" ")
      ).not.toContain("sensitive-marker");
      expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
        version: "0",
        type: "EServiceAdded",
      });
    } finally {
      logs.forEach((log) => log.mockRestore());
    }
  });
  it.each([
    { source: "prevention", error: personalDataPreventionUnavailable() },
    { source: "prevention", error: new Error("sensitive-marker") },
    { source: "token", error: new Error("sensitive-marker") },
  ])(
    "fails open on technical $source failure with sanitized diagnostics",
    async ({ source, error }) => {
      const eservice = {
        ...getMockEService(),
        descriptors: [getMockDescriptor(descriptorState.published)],
      };
      await addOneEService(eservice);
      if (source === "token") {
        tokenGet.mockRejectedValueOnce(error);
      } else {
        detectionTransport.mockRejectedValueOnce(error);
      }
      const ctx = getMockContext({
        authData: getMockAuthData(eservice.producerId),
      });
      const logs = ["info", "error", "warn", "debug"].map((level) =>
        vi.spyOn(ctx.logger, level as "info" | "error" | "warn" | "debug")
      );
      try {
        const description = "description with sensitive-marker";
        await expect(
          catalogService.updateEServiceDescription(
            eservice.id,
            description,
            ctx
          )
        ).resolves.toMatchObject({
          data: { description },
          metadata: { version: 1 },
        });
        const event = await readLastEserviceEvent(eservice.id);
        expect(event).toMatchObject({
          version: "1",
          type: "EServiceDescriptionUpdated",
        });
        expect(
          decodeProtobufPayload({
            messageType: EServiceDescriptionUpdatedV2,
            payload: event.data,
          })
        ).toMatchObject({ eservice: { description } });
        expect(ctx.logger.warn).toHaveBeenCalledExactlyOnceWith(
          "Personal data prevention unavailable; proceeding with the operation"
        );
        expect(
          JSON.stringify(logs.flatMap((log) => log.mock.calls))
        ).not.toContain("sensitive-marker");
        expect(
          JSON.stringify(logs.flatMap((log) => log.mock.calls))
        ).not.toContain("catalog-test-token");
        if (source === "token")
          expect(detectionTransport).not.toHaveBeenCalled();
      } finally {
        logs.forEach((log) => log.mockRestore());
      }
    }
  );
  it("preserves event-store conflicts after a technical prevention failure", async () => {
    const eservice = {
      ...getMockEService(),
      descriptors: [getMockDescriptor(descriptorState.published)],
    };
    await addOneEService(eservice);
    const ctx = getMockContext({
      authData: getMockAuthData(eservice.producerId),
    });
    await catalogService.updateEServiceDescription(
      eservice.id,
      "First description",
      ctx
    );
    tokenGet.mockClear();
    detectionTransport.mockRejectedValueOnce(
      personalDataPreventionUnavailable()
    );
    const warning = vi.spyOn(ctx.logger, "warn");
    try {
      await expect(
        catalogService.updateEServiceDescription(
          eservice.id,
          "Second description",
          ctx
        )
      ).rejects.toMatchObject({ code: "eventConflictError" });
      expect(await readLastEserviceEvent(eservice.id)).toMatchObject({
        version: "1",
      });
      expect(await countEserviceEvents(eservice.id)).toBe(2);
      expect(detectionTransport).toHaveBeenCalledTimes(2);
      expect(warning).toHaveBeenCalledExactlyOnceWith(
        "Personal data prevention unavailable; proceeding with the operation"
      );
    } finally {
      warning.mockRestore();
    }
  });
  it("should write on event-store for the update of the eService description", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.published),
      interface: getMockDocument(),
    };
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [descriptor],
    };
    await addOneEService(eservice);

    const updatedDescription = "eservice new description";
    const returnedEService = await catalogService.updateEServiceDescription(
      eservice.id,
      updatedDescription,
      getMockContext({ authData: getMockAuthData(eservice.producerId) })
    );

    const expectedEService: EService = {
      ...eservice,
      description: updatedDescription,
    };

    const writtenEvent = await readLastEserviceEvent(eservice.id);
    expect(writtenEvent).toMatchObject({
      stream_id: eservice.id,
      version: "1",
      type: "EServiceDescriptionUpdated",
      event_version: 2,
    });
    const writtenPayload = decodeProtobufPayload({
      messageType: EServiceDescriptionUpdatedV2,
      payload: writtenEvent.data,
    });

    expect(writtenPayload).toEqual({
      eservice: toEServiceV2(expectedEService),
    });
    expect(returnedEService).toEqual({
      data: expectedEService,
      metadata: { version: 1 },
    });
    expect(tokenGet).toHaveBeenCalledOnce();
    expect(prevention.assertAllowed).toHaveBeenCalledWith(
      { fields: [{ fieldId: "description", text: updatedDescription }] },
      { correlationId: expect.any(String), logger: expect.anything() }
    );
  });
  it("should write on event-store for the update of the eService description (delegate)", async () => {
    expect(tokenGet).not.toHaveBeenCalled();
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.published),
      interface: getMockDocument(),
    };
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [descriptor],
    };
    const delegation = getMockDelegation({
      kind: delegationKind.delegatedProducer,
      eserviceId: eservice.id,
      state: delegationState.active,
    });

    await addOneEService(eservice);
    await addOneDelegation(delegation);

    const updatedDescription = "eservice new description";
    const returnedEService = await catalogService.updateEServiceDescription(
      eservice.id,
      updatedDescription,
      getMockContext({ authData: getMockAuthData(delegation.delegateId) })
    );

    const expectedEService: EService = {
      ...eservice,
      description: updatedDescription,
    };

    const writtenEvent = await readLastEserviceEvent(eservice.id);
    expect(writtenEvent).toMatchObject({
      stream_id: eservice.id,
      version: "1",
      type: "EServiceDescriptionUpdated",
      event_version: 2,
    });
    const writtenPayload = decodeProtobufPayload({
      messageType: EServiceDescriptionUpdatedV2,
      payload: writtenEvent.data,
    });

    expect(writtenPayload).toEqual({
      eservice: toEServiceV2(expectedEService),
    });
    expect(returnedEService).toEqual({
      data: expectedEService,
      metadata: { version: 1 },
    });
    expect(tokenGet).toHaveBeenCalledOnce();
    expect(prevention.assertAllowed).toHaveBeenCalledWith(
      { fields: [{ fieldId: "description", text: updatedDescription }] },
      { correlationId: expect.any(String), logger: expect.anything() }
    );
  });
  it("should throw eServiceNotFound if the eservice doesn't exist", async () => {
    const eservice = getMockEService();

    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "eservice new description",
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      )
    ).rejects.toThrowError(eServiceNotFound(eservice.id));
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });

  it("should throw operationForbidden if the requester is not the producer", async () => {
    const eservice = getMockEService();
    await addOneEService(eservice);

    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "eservice new description",
        getMockContext({})
      )
    ).rejects.toThrowError(operationForbidden);
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
  it("should throw operationForbidden if the given e-service has been delegated and the requester is not the delegate", async () => {
    const eservice = getMockEService();
    const delegation = getMockDelegation({
      kind: delegationKind.delegatedProducer,
      eserviceId: eservice.id,
      state: delegationState.active,
    });

    await addOneEService(eservice);
    await addOneDelegation(delegation);

    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "eservice new description",
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      )
    ).rejects.toThrowError(operationForbidden);
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
  it("should throw eserviceWithoutValidDescriptors if the eservice doesn't have any descriptors", async () => {
    const eservice = getMockEService();
    await addOneEService(eservice);

    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        "eservice new description",
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      )
    ).rejects.toThrowError(eserviceWithoutValidDescriptors(eservice.id));
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
  it.each([
    descriptorState.draft,
    descriptorState.archived,
    descriptorState.waitingForApproval,
  ])(
    "should throw eserviceWithoutValidDescriptors if the eservice doesn't have valid descriptors (Descriptor with state %s)",
    async (state) => {
      const descriptor: Descriptor = {
        ...getMockDescriptor(state),
        interface: getMockDocument(),
      };
      const eservice: EService = {
        ...getMockEService(),
        descriptors: [descriptor],
      };
      await addOneEService(eservice);

      await expect(
        catalogService.updateEServiceDescription(
          eservice.id,
          "eservice new description",
          getMockContext({ authData: getMockAuthData(eservice.producerId) })
        )
      ).rejects.toThrowError(eserviceWithoutValidDescriptors(eservice.id));
      expect(tokenGet).not.toHaveBeenCalled();
      expect(prevention.assertAllowed).not.toHaveBeenCalled();
    }
  );
  it("should throw templateInstanceNotAllowed if the templateId is defined", async () => {
    const templateId = unsafeBrandId<EServiceTemplateId>(generateId());
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.published),
      interface: getMockDocument(),
    };
    const eService: EService = {
      ...getMockEService(),
      templateId,
      descriptors: [descriptor],
    };
    await addOneEService(eService);

    await expect(
      catalogService.updateEServiceDescription(
        eService.id,
        "eservice new description",
        getMockContext({ authData: getMockAuthData(eService.producerId) })
      )
    ).rejects.toThrowError(templateInstanceNotAllowed(eService.id, templateId));
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
  it("should throw eServiceDescriptionUpdateConflict if the new description is the same as the current one", async () => {
    const descriptor: Descriptor = {
      ...getMockDescriptor(descriptorState.published),
      interface: getMockDocument(),
    };
    const eservice: EService = {
      ...getMockEService(),
      descriptors: [descriptor],
    };
    await addOneEService(eservice);

    await expect(
      catalogService.updateEServiceDescription(
        eservice.id,
        eservice.description,
        getMockContext({ authData: getMockAuthData(eservice.producerId) })
      )
    ).rejects.toThrowError(eServiceUpdateSameDescriptionConflict(eservice.id));
    expect(tokenGet).not.toHaveBeenCalled();
    expect(prevention.assertAllowed).not.toHaveBeenCalled();
  });
});
