/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { WithLogger } from "pagopa-interop-commons";
import { DescriptorId, EServiceId } from "pagopa-interop-models";

import {
  toBffMonitoringArchiving,
  toBffProducerDashboard,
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
