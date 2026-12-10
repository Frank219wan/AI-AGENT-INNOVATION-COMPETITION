import { z } from "zod";
import { stationIdSchema } from "../../lib/contracts/common";
import type { ToolDefinition } from "../../lib/llm/provider";
import type { OperationsReport } from "./analytics";

const operationsMetricsInputSchema = z.strictObject({
  stationId: stationIdSchema,
  windowMinutes: z.number().int().positive(),
});

type OperationsMetricsInput = z.infer<typeof operationsMetricsInputSchema>;

interface OperationsMetricsToolOptions {
  readonly stationId: string;
  readonly readReport: (
    input: OperationsMetricsInput,
  ) => OperationsReport | Promise<OperationsReport>;
}

/** The caller supplies a station-scoped report reader after staff authorization. */
export function createOperationsMetricsTool({
  stationId,
  readReport,
}: OperationsMetricsToolOptions) {
  const authorizedStationId = stationIdSchema.parse(stationId).toLowerCase();
  const definition = {
    name: "get_operations_metrics",
    description:
      "Read aggregate queue metrics for the authorized station. A fallback service pace is an assumption.",
    inputSchema: operationsMetricsInputSchema,
  } satisfies ToolDefinition;

  return {
    ...definition,
    async execute(value: unknown) {
      const input = operationsMetricsInputSchema.parse(value);
      if (input.stationId.toLowerCase() !== authorizedStationId) {
        throw new Error("Operations metrics are unavailable for this station.");
      }

      const report = await readReport({
        ...input,
        stationId: authorizedStationId,
      });
      if (
        report.stationId.toLowerCase() !== authorizedStationId ||
        report.metrics.windowMinutes !== input.windowMinutes ||
        report.operatingStatus === "unavailable"
      ) {
        throw new Error("The operations report does not match the request.");
      }

      return {
        waitingCount: report.metrics.waitingCount,
        servicePaceMinutes: report.metrics.servicePaceMinutes,
        servicePaceBasis: report.metrics.servicePaceBasis,
        skipRate: report.metrics.skipRate,
        asOf: report.asOf,
        sampleSize: report.waitEstimate.sampleSize,
      };
    },
  };
}
