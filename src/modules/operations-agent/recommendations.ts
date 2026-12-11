import { COMPETITION_RULES } from "../../lib/business-rules";
import { publishAnnouncementToolInputSchema } from "../../lib/contracts/agents";
import type { OperationsReport } from "./analytics";

function hasClosingRisk(report: OperationsReport) {
  return (
    report.closing.estimatedUnservedWaiting > 0 || report.closing.calledAtRisk
  );
}

export function getOperationsAnnouncementText(report: OperationsReport) {
  const { open: openingTime, close: closingTime } = report.hours ?? {
    open: COMPETITION_RULES.station.openingTime,
    close: COMPETITION_RULES.station.closingTime,
  };
  if (report.operatingStatus === "unavailable") return null;
  if (report.operatingStatus === "closed") {
    return `The parcel station is closed. Please request a new ticket during the next shift from ${openingTime} to ${closingTime}.`;
  }
  if (hasClosingRisk(report)) {
    return `The parcel station closes at ${closingTime}. Some customers in the current queue may not be served before closing. Unfinished tickets expire at closing.`;
  }
  if (report.congestion.triggers.length > 0) {
    return "The parcel station is experiencing longer waits. Check your ticket status before travelling to the station.";
  }
  return `The parcel station closes at ${closingTime}. Please have your ticket ready when called. Any unfinished tickets will expire at closing.`;
}

export function buildOperationsAdvice(report: OperationsReport) {
  const staffRecommendations: string[] = [];

  if (report.operatingStatus === "unavailable") {
    staffRecommendations.push(
      "Refresh the queue for the current operating day.",
    );
  } else if (report.operatingStatus === "closed") {
    staffRecommendations.push(
      "Review the backend’s recorded expiry counts for this operating day.",
    );
  } else if (hasClosingRisk(report)) {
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

  const text = report.congestion.analysisDue
    ? getOperationsAnnouncementText(report)
    : null;
  const announcementDraft = text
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
