/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import {
  dateAtRomeZone,
  formatDateyyyyMMddTHHmmss,
  getAllFromPaginated,
  WithLogger,
} from "pagopa-interop-commons";
import { DescriptorId, EServiceId } from "pagopa-interop-models";
import { match } from "ts-pattern";

import {
  toBffMonitoringArchiving,
  toBffProducerDashboard,
  toBffProducerDashboardConsumer,
  toBffProducerEServiceMonitoringArchivingAgreements,
} from "../api/catalogApiConverter.js";
  toBffProducerDashboardConsumer,
  toBffProducerEServiceMonitoringArchivingAgreements,
} from "../api/catalogApiConverter.js";
import {
  toBffProducerDashboardConsumers,
  toBffProducerDashboardSaturation,
  toBffProducerEServiceMonitoring,
  toBffProducerEServiceMonitoringConsumerPurposes,
  toBffProducerEServiceMonitoringSaturation,
} from "../api/purposeApiConverter.js";
import { PagoPAInteropBeClients } from "../clients/clientsProvider.js";
import { BffAppContext } from "../utilities/context.js";

// Exports forward only the sorting: the router does not strip undeclared query
// parameters, so search and page filters must be dropped explicitly.
const EXPORT_PAGE_SIZE = 50;

function escapeCsvValue(value: string | number): string {
  const text =
    typeof value === "string" && /^(?:\s*[=+\-@]|[\t\r\n])/.test(value)
      ? `'${value}`
      : String(value);
  return /[;"\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function createCsvFile(
  filenamePrefix: string,
  header: string,
  rows: Array<Array<string | number>>
): { filename: string; file: Buffer } {
  const csv = [
    header,
    ...rows.map((row) => row.map(escapeCsvValue).join(";")),
  ].join("\r\n");
  const timestamp = formatDateyyyyMMddTHHmmss(new Date())
    .slice(0, 16)
    .replace("T", "_")
    .replace(":", "-");
  return {
    filename: `${filenamePrefix.replace(/[\\/]/g, "_")}_${timestamp}.csv`,
    file: Buffer.from(`${csv}\r\n`, "utf-8"),
  };
}

// Reads every page of a paginated list, returning the first page as well because
// some exports take the filename from data that only the read response carries.
async function getAllPages<
  TPage extends { results: unknown[]; pagination: { totalCount: number } },
>(
  getPage: (offset: number, limit: number) => Promise<TPage>
): Promise<{ firstPage: TPage; rows: TPage["results"] }> {
  const firstPage = await getPage(0, EXPORT_PAGE_SIZE);
  const rows = await getAllFromPaginated(async (offset, limit) => {
    const page =
      offset === 0 && limit === EXPORT_PAGE_SIZE
        ? firstPage
        : await getPage(offset, limit);
    return {
      results: page.results,
      totalCount: page.pagination.totalCount,
    };
  });
  return { firstPage, rows };
}

function toAgreementStateLabel(state: bffApi.AgreementState): string {
  return match(state)
    .with("ACTIVE", () => "Attiva")
    .with("SUSPENDED", () => "Sospesa")
    .otherwise(() => state);
}

function toPurposeStateLabel(
  state: bffApi.PurposeVersionState,
  suspendedByConsumer: boolean | undefined,
  suspendedByProducer: boolean | undefined
): string {
  if (suspendedByConsumer) {
    return "Sospeso dal fruitore";
  }
  if (suspendedByProducer) {
    return "Sospeso dall'erogatore";
  }
  return match(state)
    .with("WAITING_FOR_APPROVAL", () => "In approvazione")
    .with("ACTIVE", () => "Attivo")
    .with("REJECTED", () => "Rifiutato")
    .with("ARCHIVED", () => "Archiviato")
    .with("SUSPENDED", () => "Sospeso")
    .with("DRAFT", () => "Bozza")
    .exhaustive();
}


export function producerDashboardServiceBuilder({
  purposeProcessClient,
  catalogProcessClient,
}: PagoPAInteropBeClients) {
  return {
    async getProducerDashboard({
      headers,
      logger,
      authData,
    }: WithLogger<BffAppContext>): Promise<bffApi.ProducerDashboard> {
      logger.info(
        `Retrieving producer dashboard for ${authData.organizationId}`
      );

      const result = await catalogProcessClient.getProducerDashboardEServices({
        headers,
      });

      return toBffProducerDashboard(result);
    },

    async getProducerDashboardArchiving(
      queries: { offset: number; limit: number },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.MonitoringArchiving> {
      logger.info(
        `Retrieving producer dashboard archiving, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result = await catalogProcessClient.getProducerDashboardArchiving({
        queries,
        headers,
      });

      return toBffMonitoringArchiving(result);
    },
    async getProducerEServiceMonitoringArchivingAgreements(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.DateNameSortBy | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceMonitoringArchivingAgreements> {
      logger.info(
        `Retrieving archiving agreements for e-service ${eserviceId}, descriptor ${descriptorId}, q ${queries.q}, sortBy ${queries.sortBy}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result =
        await catalogProcessClient.getProducerEServiceMonitoringArchivingAgreements(
          {
            params: { eserviceId, descriptorId },
            queries,
            headers,
          }
        );

      return toBffProducerEServiceMonitoringArchivingAgreements(result);
    },
    async exportProducerEServiceMonitoringArchivingAgreements(
      eserviceId: EServiceId,
      descriptorId: DescriptorId,
      queries: { sortBy?: bffApi.DateNameSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting archiving agreements for e-service ${eserviceId}, descriptor ${descriptorId}, sortBy ${queries.sortBy}`
      );

      const { firstPage, rows } = await getAllPages((offset, limit) =>
        this.getProducerEServiceMonitoringArchivingAgreements(
          eserviceId,
          descriptorId,
          { sortBy: queries.sortBy, offset, limit },
          ctx
        )
      );

      return createCsvFile(
        `PDND_erogazione_${firstPage.eservice.name}_v${firstPage.version}_fruitori-in-archiviazione`,
        "Nome fruitore (consumerName);Stato richiesta;Data ricezione richiesta",
        rows.map((row) => [
          row.consumer.name,
          toAgreementStateLabel(row.agreement.state),
          dateAtRomeZone(new Date(row.submittedAt)),
        ])
      );
    },

    async getProducerDashboardSaturation(
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.SaturationSortBy | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerDashboardSaturation> {
      logger.info(
        `Retrieving producer dashboard saturation for q ${queries.q}, sortBy ${queries.sortBy}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result = await purposeProcessClient.getProducerDashboardSaturation({
        queries,
        headers,
      });

      return toBffProducerDashboardSaturation(result);
    },
    async exportProducerDashboardSaturation(
      queries: { sortBy?: bffApi.SaturationSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting producer dashboard saturation, sortBy ${queries.sortBy}`
      );

      const { rows } = await getAllPages((offset, limit) =>
        this.getProducerDashboardSaturation(
          { sortBy: queries.sortBy, offset, limit },
          ctx
        )
      );

      return createCsvFile(
        "PDND_erogazione_consumi-soglia-totale",
        "ID e-service (eServiceId);Nome e-service (eServiceName);ID versione (descriptorId);Versione;Finalità;Percentuale soglia per fruitore;Chiamate approvate;Chiamate totali disponibili;Chiamate da approvare",
        rows.map((row) => [
          row.eservice.id,
          row.eservice.name,
          row.descriptorId,
          row.version,
          row.activePurposesCount,
          row.percentage,
          row.approvedDailyCalls,
          row.dailyCallsTotal,
          row.waitingForApprovalDailyCalls,
        ])
      );
    },

    async getProducerEServiceMonitoringArchiving(
      eserviceId: EServiceId,
      queries: { offset: number; limit: number },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.MonitoringArchiving> {
      logger.info(
        `Retrieving archiving monitoring for e-service ${eserviceId}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result =
        await catalogProcessClient.getProducerEServiceMonitoringArchiving({
          params: { eserviceId },
          queries,
          headers,
        });

      return toBffMonitoringArchiving(result);
    },
    async getProducerDashboardConsumers(
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.ProducerConsumersSortBy | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerDashboardConsumers> {
      logger.info(
        `Retrieving producer dashboard consumers for q ${queries.q}, sortBy ${queries.sortBy}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result = await purposeProcessClient.getProducerDashboardConsumers({
        queries,
        headers,
      });

      return toBffProducerDashboardConsumers(result);
    },
    async exportProducerDashboardConsumers(
      queries: { sortBy?: bffApi.ProducerConsumersSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting producer dashboard consumers, sortBy ${queries.sortBy}`
      );

      const { rows } = await getAllPages((offset, limit) =>
        this.getProducerDashboardConsumers(
          { sortBy: queries.sortBy, offset, limit },
          ctx
        )
      );

      return createCsvFile(
        "PDND_erogazione_fruitori",
        "Nome fruitore (consumerName);E-service fruiti;Finalità",
        rows.map((row) => [
          row.consumer.name,
          row.eservicesCount,
          row.activePurposesCount,
        ])
      );
    },

    async getProducerEServiceMonitoringSaturation(
      eserviceId: string,
      descriptorId: string,
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.SaturationSortBy | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceMonitoringSaturation> {
      logger.info(
        `Retrieving e-service monitoring saturation for e-service ${eserviceId}, descriptor ${descriptorId}, q ${queries.q}, sortBy ${queries.sortBy}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result =
        await purposeProcessClient.getProducerEServiceMonitoringSaturation({
          params: { eserviceId, descriptorId },
          queries,
          headers,
        });

      return toBffProducerEServiceMonitoringSaturation(result);
    },
    async exportProducerEServiceMonitoringSaturation(
      eserviceId: string,
      descriptorId: string,
      queries: { sortBy?: bffApi.SaturationSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting e-service monitoring saturation for e-service ${eserviceId}, descriptor ${descriptorId}, sortBy ${queries.sortBy}`
      );

      const { firstPage, rows } = await getAllPages((offset, limit) =>
        this.getProducerEServiceMonitoringSaturation(
          eserviceId,
          descriptorId,
          { sortBy: queries.sortBy, offset, limit },
          ctx
        )
      );

      return createCsvFile(
        `PDND_erogazione_${firstPage.eservice.name}_consumi-previsti-soglia-per-fruitore`,
        "ID fruitore (consumerId);Nome fruitore (consumerName);Finalità;Percentuale soglia per fruitore;Chiamate approvate;Chiamate totali disponibili;Chiamate da approvare",
        rows.map((row) => [
          row.consumer.id,
          row.consumer.name,
          row.activePurposesCount,
          row.percentage,
          row.approvedDailyCalls,
          row.dailyCallsPerConsumer,
          row.waitingForApprovalDailyCalls,
        ])
      );
    },

    async getProducerDashboardConsumer(
      consumerId: string,
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.ConsumerEServicesSortBy | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerDashboardConsumer> {
      logger.info(
        `Retrieving producer dashboard consumer ${consumerId} for q ${queries.q}, sortBy ${queries.sortBy}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result = await catalogProcessClient.getProducerDashboardConsumer({
        params: { consumerId },
        queries,
        headers,
      });

      return toBffProducerDashboardConsumer(result);
    },
    async exportProducerDashboardConsumer(
      consumerId: string,
      queries: { sortBy?: bffApi.ConsumerEServicesSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting producer dashboard consumer ${consumerId}, sortBy ${queries.sortBy}`
      );

      const { firstPage, rows } = await getAllPages((offset, limit) =>
        this.getProducerDashboardConsumer(
          consumerId,
          { sortBy: queries.sortBy, offset, limit },
          ctx
        )
      );

      // The consumer is absent when it has no relationship with the producer
      const consumerName = firstPage.consumer?.name ?? consumerId;

      return createCsvFile(
        `PDND_erogazione_${consumerName}_eservice-fruiti`,
        "ID e-service (eServiceId);Nome e-service (eServiceName);ID versione (descriptorId);Versione;Finalità;Stato richiesta;Stima totale chiamate richieste",
        rows.map((row) => [
          row.eservice.id,
          row.eservice.name,
          row.descriptorId,
          row.version,
          row.activePurposesCount,
          toAgreementStateLabel(row.agreement.state),
          row.approvedDailyCalls,
        ])
      );
    },

    async getProducerEServiceMonitoringConsumerPurposes(
      eserviceId: string,
      descriptorId: string,
      consumerId: string,
      queries: {
        offset: number;
        limit: number;
        q?: string | undefined;
        sortBy?: bffApi.DateNameSortBy | undefined;
        states?: bffApi.PurposeVersionState[] | undefined;
        includeArchived?: boolean | undefined;
      },
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceMonitoringConsumerPurposes> {
      logger.info(
        `Retrieving purposes of consumer ${consumerId} for e-service ${eserviceId}, descriptor ${descriptorId}, q ${queries.q}, sortBy ${queries.sortBy}, states ${queries.states}, includeArchived ${queries.includeArchived}, offset ${queries.offset}, limit ${queries.limit}`
      );

      const result =
        await purposeProcessClient.getProducerEServiceMonitoringConsumerPurposes(
          {
            params: { eserviceId, descriptorId, consumerId },
            queries,
            headers,
          }
        );

      return toBffProducerEServiceMonitoringConsumerPurposes(result);
    },
    async exportProducerEServiceMonitoringConsumerPurposes(
      eserviceId: string,
      descriptorId: string,
      consumerId: string,
      queries: { sortBy?: bffApi.DateNameSortBy | undefined },
      ctx: WithLogger<BffAppContext>
    ): Promise<{ filename: string; file: Buffer }> {
      ctx.logger.info(
        `Exporting purposes of consumer ${consumerId} for e-service ${eserviceId}, descriptor ${descriptorId}, sortBy ${queries.sortBy}`
      );

      const { firstPage, rows } = await getAllPages((offset, limit) =>
        this.getProducerEServiceMonitoringConsumerPurposes(
          eserviceId,
          descriptorId,
          consumerId,
          {
            sortBy: queries.sortBy,
            states: [],
            includeArchived: true,
            offset,
            limit,
          },
          ctx
        )
      );

      return createCsvFile(
        `PDND_erogazione_${firstPage.eservice.name}_v${firstPage.version}_${firstPage.consumer?.name ?? consumerId}_finalita`,
        "ID finalità (purposeId);Nome finalità (purposeName);Stima chiamate;Stato finalità;Data ricezione richiesta",
        rows.map((row) => [
          row.purposeId,
          row.title,
          row.dailyCalls,
          toPurposeStateLabel(
            row.state,
            row.suspendedByConsumer,
            row.suspendedByProducer
          ),
          dateAtRomeZone(new Date(row.submittedAt)),
        ])
      );
    },

    async getProducerEServiceMonitoring(
      eserviceId: string,
      descriptorId: string,
      { headers, logger }: WithLogger<BffAppContext>
    ): Promise<bffApi.ProducerEServiceMonitoring> {
      logger.info(
        `Retrieving e-service monitoring for e-service ${eserviceId}, descriptor ${descriptorId}`
      );

      const [purposes, agreements] = await Promise.all([
        purposeProcessClient.getProducerEServiceMonitoringPurposes({
          params: { eserviceId, descriptorId },
          headers,
        }),
        catalogProcessClient.getProducerEServiceMonitoringAgreements({
          params: { eserviceId },
          headers,
        }),
      ]);

      return toBffProducerEServiceMonitoring(purposes, agreements);
    },
  };
}

export type ProducerDashboardService = ReturnType<
  typeof producerDashboardServiceBuilder
>;
