import { describe, expect, it, vi } from "vitest";
import { mockQueueSummary } from "../../src/lib/mocks/fixtures";
import { analyzeOperations } from "../../src/modules/operations-agent/analytics";
import { createOperationsMetricsTool } from "../../src/modules/operations-agent/metrics-tool";
import {
  createMockOperationsMetricsTool,
  getMockOperationsReport,
} from "../../src/modules/operations-agent/mock";

const { stationId, operatingDate } = mockQueueSummary;
const input = { stationId, windowMinutes: 30 };

describe("read-only Operations metrics tool", () => {
  it("returns only the aggregate fields needed by the shared runtime", async () => {
    const tool = createMockOperationsMetricsTool();

    expect(tool.name).toBe("get_operations_metrics");
    await expect(tool.execute(input)).resolves.toEqual({
      waitingCount: 18,
      servicePaceMinutes: 2,
      servicePaceBasis: "recent_service",
      skipRate: 1 / 6,
      asOf: `${operatingDate}T08:55:00.000Z`,
      sampleSize: 5,
    });
  });

  it("uses the requested metrics window while keeping the same-day wait sample", async () => {
    const tool = createMockOperationsMetricsTool();

    await expect(
      tool.execute({ ...input, windowMinutes: 3 }),
    ).resolves.toMatchObject({
      waitingCount: 18,
      skipRate: null,
      sampleSize: 5,
    });
  });

  it("labels the assumed pace when service history is sparse", async () => {
    const report = analyzeOperations({
      stationId,
      operatingDate,
      asOf: `${operatingDate}T07:00:00.000Z`,
      operatingStatus: "open",
      waitingCount: 1,
      currentService: null,
      outcomes: [],
      source: "synthetic",
    });
    const tool = createOperationsMetricsTool({
      stationId,
      readReport: () => report,
    });

    await expect(tool.execute(input)).resolves.toMatchObject({
      servicePaceMinutes: 2,
      servicePaceBasis: "fallback",
      skipRate: null,
      sampleSize: 0,
    });
  });

  it("rejects invalid requests and unbound stations before reading a report", async () => {
    const readReport = vi.fn(getMockOperationsReport);
    const tool = createOperationsMetricsTool({ stationId, readReport });

    await expect(
      tool.execute({ ...input, windowMinutes: 0 }),
    ).rejects.toThrow();
    await expect(
      tool.execute({ ...input, approvalId: "synthetic" }),
    ).rejects.toThrow();
    await expect(
      tool.execute({
        ...input,
        stationId: "00000000-0000-4000-8000-000000000099",
      }),
    ).rejects.toThrow("unavailable for this station");
    expect(readReport).not.toHaveBeenCalled();
  });

  it("rejects a report from the wrong window or operating day", async () => {
    const report = getMockOperationsReport(input);
    const wrongWindow = createOperationsMetricsTool({
      stationId,
      readReport: () => ({
        ...report,
        metrics: { ...report.metrics, windowMinutes: 10 },
      }),
    });
    const oldDay = createOperationsMetricsTool({
      stationId,
      readReport: () => ({ ...report, operatingStatus: "unavailable" }),
    });

    await expect(wrongWindow.execute(input)).rejects.toThrow(
      "does not match the request",
    );
    await expect(oldDay.execute(input)).rejects.toThrow(
      "does not match the request",
    );
  });
});
