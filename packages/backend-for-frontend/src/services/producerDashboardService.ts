/* eslint-disable @typescript-eslint/explicit-function-return-type */
import { bffApi } from "pagopa-interop-api-clients";
import { assertFeatureFlagEnabled, WithLogger } from "pagopa-interop-commons";
import { DescriptorId, EServiceId } from "pagopa-interop-models";

import {
  toBffMonitoringArchiving,
  toBffProducerDashboardConsumer,
  toBffProducerEServiceMonitoringArchivingAgreements,
} from "../api/catalogApiConverter.js";
import {
  toBffProducerDashboardSaturation,
  toBffProducerEServiceMonitoringSaturation,
} from "../api/purposeApiConverter.js";
import { PagoPAInteropBeClients } from "../clients/clientsProvider.js";
import { config } from "../config/config.js";
import { BffAppContext } from "../utilities/context.js";

export function producerDashboardServiceBuilder({
  purposeProcessClient,
  catalogProcessClient,
}: PagoPAInteropBeClients) {
  return {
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
      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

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
      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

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
      assertFeatureFlagEnabled(config, "featureFlagProducerDashboard");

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
  };
}

export type ProducerDashboardService = ReturnType<
  typeof producerDashboardServiceBuilder
>;
