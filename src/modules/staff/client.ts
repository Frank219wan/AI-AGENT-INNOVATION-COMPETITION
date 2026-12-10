import type { z } from "zod";
import type {
  Announcement,
  ApprovalHandle,
  announcementApprovalRequestSchema,
  publishAnnouncementRequestSchema,
} from "@/lib/contracts/approvals";
import type { ApiError } from "@/lib/contracts/common";
import type {
  StaffAction,
  StaffQueueSnapshot,
  issuanceControlRequestSchema,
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

export interface StaffClient {
  now(): number;
  queue(): Promise<StaffQueueSnapshot>;
  act(action: StaffAction): Promise<void>;
  setIssuance(
    request: z.infer<typeof issuanceControlRequestSchema>,
  ): Promise<void>;
  saveSettings(
    request: z.infer<typeof stationSettingsPatchSchema>,
  ): Promise<void>;
  approve(
    request: z.infer<typeof announcementApprovalRequestSchema>,
  ): Promise<ApprovalHandle>;
  publish(
    request: z.infer<typeof publishAnnouncementRequestSchema>,
  ): Promise<Announcement>;
}
