import { z } from "zod";
import { COMPETITION_RULES } from "../business-rules";
import { stationIdSchema } from "./common";

/**
 * Human approval for Agent writes (B9). Approvals are created only by explicit
 * human HTTP actions and are never accepted from LLM tool arguments: the
 * server-side Agent executor receives the approval id from the confirming
 * client request and passes it to the database, which binds it to the actor,
 * the exact parameters, a 120-second expiry and single use.
 */
export const APPROVAL_TTL_SECONDS = COMPETITION_RULES.approval.ttlSeconds;

// POST /api/agent/issue-approval (same-origin browser with its cookie).
export const issueApprovalRequestSchema = z.strictObject({
  stationId: stationIdSchema,
});
// POST /api/agent/issue-ticket after browser confirmation. These fields come
// from the browser request, never from LLM tool arguments.
export const confirmedAgentIssueRequestSchema = z.strictObject({
  stationId: stationIdSchema,
  approvalId: z.string().uuid(),
});
export const announcementTextSchema = z
  .string()
  .max(500)
  .refine((text) => text.trim().length > 0, "Text is required");
// POST /api/staff/announcements/approval (staff bearer token). The text is
// stored only as a digest; publication must send the identical string.
export const announcementApprovalRequestSchema = z.strictObject({
  stationId: stationIdSchema,
  text: announcementTextSchema,
});
export const approvalHandleSchema = z.object({
  approvalId: z.string().uuid(),
  action: z.enum(["issue_ticket", "publish_announcement"]),
  expiresAt: z.iso.datetime(),
  text: z.string().optional(),
});
// POST /api/staff/announcements (staff bearer token).
export const publishAnnouncementRequestSchema = z.strictObject({
  text: announcementTextSchema,
  approvalId: z.string().uuid(),
  expectedVersion: z.number().int().nonnegative().optional(),
});
export const announcementSchema = z.object({
  id: z.string().uuid(),
  text: z.string(),
  status: z.enum(["published", "withdrawn"]),
  publishedAt: z.iso.datetime(),
});
export const publishAnnouncementResultSchema = z.object({
  announcement: announcementSchema,
  queueVersion: z.number().int().nonnegative(),
});
// GET /api/staff/announcements (staff bearer token). Students only see an
// announcement on the Kuala Lumpur date it was published (migration 010).
export const currentAnnouncementSchema = announcementSchema.extend({
  visibleToStudents: z.boolean(),
});
export const currentAnnouncementResultSchema = z.object({
  announcement: currentAnnouncementSchema.nullable(),
  queueVersion: z.number().int().nonnegative(),
});
// POST /api/staff/announcements/withdraw (staff bearer token). Idempotent by ID.
export const withdrawAnnouncementRequestSchema = z.strictObject({
  announcementId: z.string().uuid(),
});
export const withdrawAnnouncementResultSchema = z.object({
  changed: z.boolean(),
  queueVersion: z.number().int().nonnegative(),
});
export type CurrentAnnouncement = z.infer<typeof currentAnnouncementSchema>;
export type ApprovalHandle = z.infer<typeof approvalHandleSchema>;
export type Announcement = z.infer<typeof announcementSchema>;
export type PublishAnnouncementResult = z.infer<
  typeof publishAnnouncementResultSchema
>;
