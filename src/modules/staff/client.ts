import type { z } from "zod";
import type {
  Announcement,
  ApprovalHandle,
  CurrentAnnouncement,
  announcementApprovalRequestSchema,
  publishAnnouncementRequestSchema,
} from "@/lib/contracts/approvals";
import type { ApiError } from "@/lib/contracts/common";
import type {
  StaffAction,
  StaffQueueSnapshot,
  issuanceControlRequestSchema,
  StationHoursRequest,
  NoShowTimeoutRequest,
  stationSettingsPatchSchema,
} from "@/lib/contracts/queue";

export type StaffRole = StaffQueueSnapshot["role"];

export class StaffClientError extends Error {
  constructor(
    readonly code: ApiError["error"]["code"],
    message: string,
  ) {
    super(message);
  }
}

interface QueueActions {
  queue(): Promise<StaffQueueSnapshot>;
  act(action: StaffAction): Promise<void>;
  setIssuance(
    request: z.infer<typeof issuanceControlRequestSchema>,
  ): Promise<void>;
  approve(
    request: z.infer<typeof announcementApprovalRequestSchema>,
  ): Promise<ApprovalHandle>;
  publish(
    request: z.infer<typeof publishAnnouncementRequestSchema>,
  ): Promise<Announcement>;
  // The live announcement, or null. Editing republishes through approve/publish.
  currentAnnouncement(): Promise<CurrentAnnouncement | null>;
  // Direct staff action confirmed in the console; no Agent tool can call it.
  withdraw(announcementId: string): Promise<void>;
  // Manager only (Business Rules v1.2). Refused while unfinished tickets exist.
  setHours(request: StationHoursRequest): Promise<void>;
  // Manager only (Business Rules v1.3). Refused while a ticket is called.
  setNoShowTimeout(request: NoShowTimeoutRequest): Promise<void>;
}

export interface QueueClient extends QueueActions {
  kind: "live";
}

export interface DemoStaffClient extends QueueActions {
  kind: "demo";
  saveSettings(
    request: z.infer<typeof stationSettingsPatchSchema>,
  ): Promise<void>;
}

export type StaffClient = QueueClient | DemoStaffClient;
