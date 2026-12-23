import { AxiosError, AxiosHeaders } from "axios";
import { agreementApi, bffApi } from "pagopa-interop-api-clients";
import { genericLogger } from "pagopa-interop-commons";
import { getMockContext } from "pagopa-interop-commons-test";
import { generateId } from "pagopa-interop-models";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PagoPAInteropBeClients } from "../src/clients/clientsProvider.js";
import { config } from "../src/config/config.js";
import { agreementServiceBuilder } from "../src/services/agreementService.js";
import { fileManager, getBffMockContext } from "./utils.js";

const sentinel = "agreement-private-sentinel";

const personalDataRejection = (): AxiosError => {
  const axiosConfig = { headers: new AxiosHeaders() };
  return new AxiosError(
    "Agreement request failed",
    undefined,
    axiosConfig,
    undefined,
    {
      data: {
        type: "about:blank",
        status: 400,
        title: "Personal data rejected",
        detail: "The submitted text contains personal data",
        correlationId: "agreement-correlation",
        errors: [
          {
            code: "002-0032",
            detail: "The submitted text contains personal data",
            fieldId: "name",
            detectedCategories: ["EMAIL_ADDRESS"],
          },
        ],
      },
      status: 400,
      statusText: "Failure",
      headers: {},
      config: axiosConfig,
    }
  );
};

const captureLogs = (): (() => string) => {
  const spies = [
    vi.spyOn(genericLogger, "info").mockReturnThis(),
    vi.spyOn(genericLogger, "warn").mockReturnThis(),
    vi.spyOn(genericLogger, "error").mockReturnThis(),
  ];
  return () => {
    const calls = spies.flatMap((spy) => spy.mock.calls);
    return calls.map(([message]) => String(message)).join("\n");
  };
};

// Real upload service and file manager: the router tests mock the service.
describe("addAgreementConsumerDocument personal data rejection", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("keeps the rejected file name out of the storage key and the logs", async () => {
    const rejection = personalDataRejection();
    const addAgreementConsumerDocument = vi.fn().mockRejectedValue(rejection);
    const clients = {
      agreementProcessClient: { addAgreementConsumerDocument },
    } as unknown as PagoPAInteropBeClients;
    const agreementService = agreementServiceBuilder(clients, fileManager);
    const storeBytes = vi.spyOn(fileManager, "storeBytes");
    const deleteFile = vi.spyOn(fileManager, "delete");
    const logs = captureLogs();
    const agreementId = generateId();
    const fileName = `${sentinel}.json`;
    const ctx = getBffMockContext(getMockContext({}));

    await expect(
      agreementService.addAgreementConsumerDocument(
        agreementId,
        {
          doc: new File(['"test content"'], fileName, {
            type: "application/json",
          }),
          name: fileName,
          prettyName: "Consumer document",
        } as unknown as bffApi.addAgreementConsumerDocument_Body,
        ctx
      )
    ).rejects.toBe(rejection);

    const seed: agreementApi.DocumentSeed =
      addAgreementConsumerDocument.mock.calls[0][0];
    expect(seed.name).toBe(fileName);
    expect(seed.path).toBe(
      `${config.consumerDocumentsPath}/${agreementId}/${seed.id}`
    );
    expect(storeBytes).toHaveBeenCalledWith(
      expect.objectContaining({ name: seed.id }),
      ctx.logger
    );
    expect(deleteFile).toHaveBeenCalledWith(
      config.consumerDocumentsContainer,
      seed.path,
      ctx.logger
    );
    expect(
      await fileManager.listFiles(
        config.consumerDocumentsContainer,
        genericLogger
      )
    ).toEqual([]);
    expect(logs()).not.toContain(sentinel);
  });
});
