import { COMPETITION_RULES } from "../../lib/business-rules";
import { publishAnnouncementToolInputSchema } from "../../lib/contracts/agents";
import type { OperationsReport } from "./analytics";

export function buildOperationsAdvice(report: OperationsReport) {
  const staffRecommendations: string[] = [];
  const closingRisk =
    report.closing.estimatedUnservedWaiting > 0 || report.closing.calledAtRisk;

  if (report.operatingStatus === "unavailable") {
    staffRecommendations.push(
      "Refresh the queue for the current operating day.",
    );
  } else if (report.operatingStatus === "closed") {
    staffRecommendations.push(
      "Review the backend’s recorded expiry counts for this operating day.",
    );
  } else if (closingRisk) {
    staffRecommendations.push(
      "Review the closing forecast and prepare a notice for customers who may not be served today.",
    );
    if (report.operatingStatus === "open") {
      staffRecommendations.push(
        "Consider pausing new ticket issuance if the existing queue cannot clear before closing.",
      );
    }
  } else if (report.congestion.triggers.length > 0) {
    staffRecommendations.push(
      "Review the queue and consider posting a delay notice so customers can plan their arrival.",
    );
  }

  const closingTime = COMPETITION_RULES.station.closingTime;
  const text = closingRisk
    ? `The parcel station closes at ${closingTime}. Some customers in the current queue may not be served before closing. Unfinished tickets expire at closing.`
    : "The parcel station is experiencing longer waits. Check your ticket status before travelling to the station.";
  const shouldDraft = report.congestion.analysisDue;
  const announcementDraft = shouldDraft
    ? {
        ...publishAnnouncementToolInputSchema.parse({
          stationId: report.stationId,
          text,
        }),
        requiresStaffApproval: true as const,
      }
    : null;

  return { staffRecommendations, announcementDraft };
}
