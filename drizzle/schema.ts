import { pgTable, serial, bigserial, text, varchar, timestamp, boolean, date, integer, smallint, char, decimal, numeric, jsonb, primaryKey, unique, uniqueIndex, uuid, index, check, type AnyPgColumn } from "drizzle-orm/pg-core"
import { relations, sql } from "drizzle-orm"

// Users table
export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: varchar("role", { length: 50 }).notNull().default("user"),
  avatar: text("avatar"),
  emailVerified: boolean("email_verified").default(false),
  // Additional user profile fields
  jobTitle: varchar("job_title", { length: 255 }),
  department: varchar("department", { length: 255 }),
  location: varchar("location", { length: 255 }),
  bio: text("bio"),
  language: varchar("language", { length: 10 }).default("en-US"),
  timezone: varchar("timezone", { length: 50 }).default("Africa/Nairobi"),
  preferences: jsonb("preferences").default({}),
  // User status for chat
  status: varchar("status", { length: 20 }).default("offline"),
  // Team member skills
  skills: jsonb("skills").default([]),
  // Membership is the visibility boundary: a member sees teammates who share this
  // id. Null means a personal account — every team surface stays dormant, and the
  // member can create an organization or join one through an accepted invitation.
  // The explicit AnyPgColumn return type breaks the users↔organizations circular inference.
  organizationId: integer("organization_id").references((): AnyPgColumn => organizations.id, {
    onDelete: "set null",
  }),
  // Timestamps
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// The tenant boundary (design: org visibility research — Slack workspace / Notion
// membership model). One row per company or team; created by its first owner, joined
// through workspace invitations. Nothing crosses organizations: member lists,
// assignee pickers and team aggregates all filter on this id.
export const organizations = pgTable("organizations", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 120 }).notNull(),
  ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

// Chat tables
export const chats = pgTable("chats", {
  id: uuid("id").defaultRandom().primaryKey(),
  type: varchar("type", { length: 20 }).notNull(), // 'individual' or 'group'
  name: text("name").notNull(),
  description: text("description"),
  avatar: text("avatar"),
  isPinned: boolean("is_pinned").default(false),
  isMuted: boolean("is_muted").default(false),
  isArchived: boolean("is_archived").default(false),
  isGroupAdmin: boolean("is_group_admin").default(false),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

export const chatParticipants = pgTable("chat_participants", {
  chatId: uuid("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id),
  joinedAt: timestamp("joined_at").defaultNow(),
  lastRead: timestamp("last_read"),
  // Per-participant settings blob: { isMuted, isPinned, isBlocked, isAdmin,
  // notificationLevel ('all' | 'mentions' | 'none'), theme }. Kept as one jsonb
  // column instead of six booleans so the chat workspace can evolve without
  // migrations.
  settings: jsonb("settings").notNull().default({}),
}, (table): { pk: ReturnType<typeof primaryKey> } => {
  return {
    pk: primaryKey({ columns: [table.chatId, table.userId] }),
  }
})

// Messages table with explicit replyToId as a nullable UUID column
export const messages = pgTable("messages", {
  id: uuid("id").defaultRandom().primaryKey(),
  content: text("content").notNull(),
  type: varchar("type", { length: 20 }).notNull(), // 'text', 'image', 'video', 'document', 'audio', 'voice'
  timestamp: timestamp("timestamp").defaultNow(),
  fileUrl: text("file_url"),
  fileName: text("file_name"),
  fileSize: integer("file_size"),
  isRead: boolean("is_read").default(false),
  deleted: boolean("deleted").default(false),
  chatId: uuid("chat_id").notNull().references(() => chats.id, { onDelete: "cascade" }),
  senderId: integer("sender_id").notNull().references(() => users.id),
  // Handle replyToId separately with a plain UUID column
  replyToId: uuid("reply_to_id"),
  // Reaction map stored inline: { "👍": [userId, ...], ... }. Toggled by
  // /api/chat/messages/[messageId]/reactions (PUT/POST).
  reactions: jsonb("reactions").notNull().default({}),
  // Original content preserved when a message is soft-deleted so the restore
  // flow can put it back verbatim.
  originalContent: text("original_content"),
  // Set by the edit (PATCH) flow; rendered as an "edited" badge.
  editedAt: timestamp("edited_at"),
})

// Define relations for the messages table
export const messagesRelations = relations(messages, ({ one }) => ({
  replyTo: one(messages, {
    fields: [messages.replyToId],
    references: [messages.id],
  }),
}));

export const reactions = pgTable("reactions", {
  emoji: text("emoji").notNull(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: "cascade" }),
  userId: integer("user_id").notNull().references(() => users.id),
}, (table): { pk: ReturnType<typeof primaryKey> } => {
  return {
    pk: primaryKey({ columns: [table.messageId, table.userId] }),
  }
})

// Password reset tokens table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: serial("id").primaryKey(),
  userId: serial("user_id").references(() => users.id),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
})

export const emailVerificationTokens = pgTable("email_verification_tokens", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  email: varchar("email", { length: 255 }).notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  userIdx: index("email_verification_tokens_user_idx").on(table.userId),
}))

// Sprints table
export const sprints = pgTable("sprints", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  description: text("description"),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: varchar("status", { length: 50 }).notNull().default("planning"),
  capacity: integer("capacity").notNull().default(0),
  completed: integer("completed").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Tasks table
export const tasks = pgTable("tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  status: varchar("status", { length: 50 }).notNull().default("todo"),
  priority: varchar("priority", { length: 50 }).notNull().default("medium"),
  storyPoints: integer("story_points").notNull().default(0),
  assigneeId: integer("assignee_id").references(() => users.id),
  sprintId: integer("sprint_id").references(() => sprints.id),
  dueDate: date("due_date"),
  tags: jsonb("tags").default("[]"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
  // Phase 1 additions (design §13). All nullable: no existing route selects them and no
  // current behaviour changes. The Gantt needs a start, tasks only had a due date;
  // discipline is what makes a report role-aware; source_plan_id keeps a promoted task
  // traceable to the plan that created it, and is written ONLY by the promote route.
  // Declared last because Postgres ADD COLUMN appends.
  startDate: date("start_date"),
  discipline: varchar("discipline", { length: 40 }),
  sourcePlanId: integer("source_plan_id"),
  // Ops engine metadata: pack-specific fields (category, support_type, site, asset_ref, resolved_at, sla_target)
  metadata: jsonb("metadata").default("{}"),
  cadence: varchar("cadence", { length: 20 }).default("one-off"),
  parentTaskId: integer("parent_task_id").references((): AnyPgColumn => tasks.id),
  isTemplate: boolean("is_template").notNull().default(false),
  checklistItems: jsonb("checklist_items").default("[]"),
})

export const ticketDepartments = pgTable("ticket_departments", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  code: varchar("code", { length: 40 }).notNull(),
  managerId: integer("manager_id").references(() => users.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  organizationCode: uniqueIndex("ticket_departments_org_code_idx").on(table.organizationId, table.code),
}))

export const tickets = pgTable("tickets", {
  id: serial("id").primaryKey(),
  organizationId: integer("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  subject: varchar("subject", { length: 255 }).notNull(),
  description: text("description").notNull(),
  status: varchar("status", { length: 30 }).notNull().default("new"),
  priority: varchar("priority", { length: 20 }).notNull().default("medium"),
  category: varchar("category", { length: 80 }),
  requesterId: integer("requester_id").notNull().references(() => users.id),
  createdBy: integer("created_by").notNull().references(() => users.id),
  assigneeId: integer("assignee_id").references(() => users.id, { onDelete: "set null" }),
  departmentId: integer("department_id").references(() => ticketDepartments.id, { onDelete: "set null" }),
  slaDueAt: timestamp("sla_due_at", { withTimezone: true }),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  organizationStatus: index("tickets_org_status_idx").on(table.organizationId, table.status),
  organizationUpdated: index("tickets_org_updated_idx").on(table.organizationId, table.updatedAt),
  requester: index("tickets_requester_idx").on(table.requesterId),
  assignee: index("tickets_assignee_idx").on(table.assigneeId),
}))

export const ticketComments = pgTable("ticket_comments", {
  id: serial("id").primaryKey(),
  ticketId: integer("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  authorId: integer("author_id").notNull().references(() => users.id),
  body: text("body").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  ticketCreated: index("ticket_comments_ticket_created_idx").on(table.ticketId, table.createdAt),
}))

export const ticketEvents = pgTable("ticket_events", {
  id: serial("id").primaryKey(),
  ticketId: integer("ticket_id").notNull().references(() => tickets.id, { onDelete: "cascade" }),
  actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
  type: varchar("type", { length: 40 }).notNull(),
  fromValue: text("from_value"),
  toValue: text("to_value"),
  metadata: jsonb("metadata").notNull().default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => ({
  ticketCreated: index("ticket_events_ticket_created_idx").on(table.ticketId, table.createdAt),
}))

// Wellbeing metrics table
export const wellbeingMetrics = pgTable("wellbeing_metrics", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  date: date("date").notNull(),
  wellbeingScore: integer("wellbeing_score").notNull(),
  mood: varchar("mood", { length: 50 }).notNull(),
  workload: varchar("workload", { length: 50 }).notNull(),
  stressLevel: integer("stress_level").notNull(),
  overtimeHours: decimal("overtime_hours").notNull().default("0"),
  createdAt: timestamp("created_at").defaultNow(),
})

// Gamification table
export const gamification = pgTable("gamification", {
  id: serial("id").primaryKey(),
  userId: integer("user_id")
    .references(() => users.id)
    .notNull(),
  level: integer("level").notNull().default(1),
  xp: integer("xp").notNull().default(0),
  tasksCompleted: integer("tasks_completed").notNull().default(0),
  achievements: jsonb("achievements").default("[]"),
  skillTrees: jsonb("skill_trees").default("{}"),
  rewards: jsonb("rewards").default("[]"),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Ethical metrics table
export const ethicalMetrics = pgTable("ethical_metrics", {
  id: serial("id").primaryKey(),
  date: date("date").notNull(),
  payEquityScore: integer("pay_equity_score").notNull(),
  workloadBalanceScore: integer("workload_balance_score").notNull(),
  deiTaskDistributionScore: integer("dei_task_distribution_score").notNull(),
  overtimeCompliance: integer("overtime_compliance").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
})

// Sprint analytics table
export const sprintAnalytics = pgTable("sprint_analytics", {
  id: serial("id").primaryKey(),
  sprintId: integer("sprint_id")
    .references(() => sprints.id)
    .notNull(),
  velocity: integer("velocity").notNull().default(0),
  completionRate: integer("completion_rate").notNull().default(0),
  qualityScore: integer("quality_score").notNull().default(0),
  teamSentiment: varchar("team_sentiment", { length: 50 }).default("neutral"),
  createdAt: timestamp("created_at").defaultNow(),
})

// AI insights table
export const aiInsights = pgTable("ai_insights", {
  id: serial("id").primaryKey(),
  type: varchar("type", { length: 50 }).notNull(),
  title: text("title").notNull(),
  description: text("description").notNull(),
  status: varchar("status", { length: 50 }).notNull().default("active"),
  createdAt: timestamp("created_at").defaultNow(),
  expiresAt: timestamp("expires_at"),
})

// Kanban Columns table
export const kanbanColumns = pgTable("kanban_columns", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  color: text("color").notNull().default("bg-slate-400"),
  order: integer("order").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Kanban Tasks table
export const kanbanTasks = pgTable("kanban_tasks", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  priority: varchar("priority", { length: 20 }).notNull().default("medium"),
  status: varchar("status", { length: 50 }).notNull().default("backlog"),
  columnId: integer("column_id").references(() => kanbanColumns.id).notNull(),
  assigneeId: integer("assignee_id").references(() => users.id),
  sprintId: integer("sprint_id").references(() => sprints.id),
  dueDate: date("due_date"),
  order: integer("order").notNull(),
  tags: text("tags").array(),
  attachments: integer("attachments").default(0),
  comments: integer("comments").default(0),
  subtasks: jsonb("subtasks"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Kanban Task Comments table
export const kanbanTaskComments = pgTable("kanban_task_comments", {
  id: serial("id").primaryKey(),
  taskId: integer("task_id").references(() => kanbanTasks.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  content: text("content").notNull(),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Kanban Task Attachments table
export const kanbanTaskAttachments = pgTable("kanban_task_attachments", {
  id: serial("id").primaryKey(),
  taskId: integer("task_id").references(() => kanbanTasks.id).notNull(),
  userId: integer("user_id").references(() => users.id).notNull(),
  filename: text("filename").notNull(),
  fileUrl: text("file_url").notNull(),
  fileSize: integer("file_size").notNull(),
  fileType: varchar("file_type", { length: 100 }).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
})

// Calendar Events table
export const calendarEvents = pgTable("calendar_events", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description"),
  startTime: timestamp("start_time").notNull(),
  endTime: timestamp("end_time").notNull(),
  location: text("location"),
  eventType: varchar("event_type", { length: 50 }).notNull().default("meeting"), // meeting, sprint, demo, etc
  organizerId: integer("organizer_id").references(() => users.id).notNull(),
  isAllDay: boolean("is_all_day").default(false),
  isRecurring: boolean("is_recurring").default(false),
  recurringPattern: jsonb("recurring_pattern").default({}),
  attendees: jsonb("attendees").default([]),
  color: varchar("color", { length: 50 }).default("blue"),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// Notifications table
export const notifications = pgTable("notifications", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  type: varchar("type", { length: 50 }).notNull().default("info"),
  title: text("title").notNull(),
  body: text("body"),
  isRead: boolean("is_read").default(false),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow(),
});

// Saved reports table — analytics snapshots (name + filter config) persisted
// per user by the analytics workspace. Additive-only; nothing existing refers to it.
export const savedReports = pgTable("saved_reports", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  config: jsonb("config").default({}),
  createdAt: timestamp("created_at").defaultNow(),
})

// Landing-page CMS: per-section content overrides edited by super-admins.
// One row per (page, section); `fields` holds only paths declared in
// lib/cms-registry.ts. Additive-only; nothing existing refers to it.
export const cmsContentOverrides = pgTable(
  "cms_content_overrides",
  {
    id: serial("id").primaryKey(),
    pageId: varchar("page_id", { length: 64 }).notNull(),
    sectionId: varchar("section_id", { length: 64 }).notNull(),
    fields: jsonb("fields").notNull().default({}),
    isPublished: boolean("is_published").notNull().default(true),
    updatedBy: integer("updated_by"),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (table) => [unique("cms_overrides_page_section").on(table.pageId, table.sectionId)],
)

// Audit trail for CMS mutations (save / publish / unpublish / reset).
export const cmsAuditLog = pgTable("cms_audit_log", {
  id: serial("id").primaryKey(),
  pageId: varchar("page_id", { length: 64 }).notNull(),
  sectionId: varchar("section_id", { length: 64 }).notNull(),
  action: varchar("action", { length: 32 }).notNull(),
  userId: integer("user_id"),
  detail: jsonb("detail").notNull().default({}),
  createdAt: timestamp("created_at").notNull().defaultNow(),
})

// Team workspace settings: exactly one row, read by the team APIs so member
// defaults and notification preferences round-trip instead of being hard-coded.
export const teamSettings = pgTable("team_settings", {
  id: serial("id").primaryKey(),
  teamName: varchar("team_name", { length: 120 }).notNull().default("Team"),
  defaultMemberRole: varchar("default_member_role", { length: 32 }).notNull().default("user"),
  notifyMemberJoined: boolean("notify_member_joined").notNull().default(true),
  notifyMemberRemoved: boolean("notify_member_removed").notNull().default(true),
  notifyProfileUpdated: boolean("notify_profile_updated").notNull().default(true),
  notifyRoleChanged: boolean("notify_role_changed").notNull().default(true),
  notifyWellbeingAlert: boolean("notify_wellbeing_alert").notNull().default(true),
  updatedBy: integer("updated_by"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
})

// Who changed whose system role, and when. Written by /api/team/members/[id]/role.
export const teamRoleAudit = pgTable("team_role_audit", {
  id: serial("id").primaryKey(),
  memberId: integer("member_id").notNull(),
  memberName: varchar("member_name", { length: 160 }),
  fromRole: varchar("from_role", { length: 32 }),
  toRole: varchar("to_role", { length: 32 }).notNull(),
  changedBy: integer("changed_by"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
})

/* ------------------------------------------------------------------ worklog, reports,
      planner and assistant (design §13, phase 1)

   These tables are created in the live database by scripts/create-worklog-tables.mjs,
   which is raw SQL. The column names, modes and defaults below must match that DDL
   line for line — a drift here is a runtime type error against production, not a
   compile error, because the schema file is never pushed.                             */

// Every status transition on the tasks table, written by lib/worklog/capture.ts.
// The system of record for "what happened on day X". `cascade` on task_id means a
// deleted task takes its history with it, which is why there is no `deleted` event.
export const taskEvents = pgTable(
  "task_events",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id")
      .notNull()
      .references(() => tasks.id, { onDelete: "cascade" }),
    actorId: integer("actor_id").references(() => users.id, { onDelete: "set null" }),
    fromStatus: varchar("from_status", { length: 50 }).notNull(),
    toStatus: varchar("to_status", { length: 50 }).notNull(),
    at: timestamp("at", { withTimezone: true }).defaultNow().notNull(),
    source: varchar("source", { length: 20 }).notNull().default("route"),
  },
  (table) => [
    index("task_events_task_at_idx").on(table.taskId, table.at),
    index("task_events_at_idx").on(table.at),
  ],
)

export const agentPlans = pgTable("agent_plans", {
  id: serial("id").primaryKey(),
  title: text("title").notNull(),
  summary: text("summary"),
  sourceKind: varchar("source_kind", { length: 20 }).notNull().default("text"),
  sourceName: text("source_name"),
  sourceText: text("source_text"),
  objectKey: text("object_key"),
  model: varchar("model", { length: 80 }),
  horizonStart: date("horizon_start"),
  horizonEnd: date("horizon_end"),
  cadence: varchar("cadence", { length: 20 }).notNull().default("weekly"),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
  promotedAt: timestamp("promoted_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

export const planItems = pgTable(
  "plan_items",
  {
    id: serial("id").primaryKey(),
    planId: integer("plan_id")
      .notNull()
      .references(() => agentPlans.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    discipline: varchar("discipline", { length: 40 }),
    estimatePoints: integer("estimate_points").notNull().default(0),
    startDate: date("start_date"),
    dueDate: date("due_date"),
    status: varchar("status", { length: 50 }).notNull().default("todo"),
    dependsOn: jsonb("depends_on").notNull().default("[]"),
    milestone: boolean("milestone").notNull().default(false),
    cadence: varchar("cadence", { length: 20 }),
    // `sort_order`, not `order`: ORDER is a reserved word and every query would need it quoted.
    sortOrder: integer("sort_order").notNull().default(0),
    deliverable: jsonb("deliverable"),
    sourceTaskId: integer("source_task_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("plan_items_plan_idx").on(table.planId, table.sortOrder)],
)

export const deliverables = pgTable(
  "deliverables",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    type: varchar("type", { length: 30 }).notNull().default("other"),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    planItemId: integer("plan_item_id").references(() => planItems.id, { onDelete: "set null" }),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    discipline: varchar("discipline", { length: 40 }),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    producedOn: date("produced_on"),
    link: text("link"),
    objectKey: text("object_key"),
    evidence: text("evidence"),
    createdBy: integer("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("deliverables_owner_status_idx").on(table.ownerId, table.status),
    index("deliverables_produced_idx").on(table.producedOn),
  ],
)

// The member's own account of a day. `worked_on` is a plain date on purpose: it is
// resolved through the member's timezone (lib/worklog/local-day.ts, shipped in phase 2),
// so a 23:40 entry lands on the day the member thinks it is.
export const workLogEntries = pgTable(
  "work_log_entries",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    workedOn: date("worked_on").notNull(),
    taskId: integer("task_id").references(() => tasks.id, { onDelete: "set null" }),
    planItemId: integer("plan_item_id").references(() => planItems.id, { onDelete: "set null" }),
    kind: varchar("kind", { length: 20 }).notNull().default("action"),
    title: text("title").notNull(),
    body: text("body"),
    discipline: varchar("discipline", { length: 40 }),
    minutes: integer("minutes"),
    deliverableId: integer("deliverable_id").references(() => deliverables.id, {
      onDelete: "set null",
    }),
    // The run route sets both; a row that names a playbook version is a claim the printed
    // sheet and the report can check.
    playbookId: integer("playbook_id").references(() => playbooks.id, { onDelete: "set null" }),
    playbookVersion: integer("playbook_version"),
    links: jsonb("links").notNull().default("[]"),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    redatedAt: timestamp("redated_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("work_log_entries_user_day_idx").on(table.userId, table.workedOn),
    index("work_log_entries_task_idx").on(table.taskId),
  ],
)

export const workReports = pgTable(
  "work_reports",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    periodType: varchar("period_type", { length: 10 }).notNull().default("weekly"),
    periodStart: date("period_start").notNull(),
    periodEnd: date("period_end").notNull(),
    title: text("title").notNull(),
    template: varchar("template", { length: 40 }).notNull().default("general"),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    content: jsonb("content").notNull().default("{}"),
    metrics: jsonb("metrics").notNull().default("{}"),
    moduleScope: jsonb("module_scope").default(null),
    revisionOf: integer("revision_of").references((): any => workReports.id, {
      onDelete: "set null",
    }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    returnedNote: text("returned_note"),
    kpiBindings: jsonb("kpi_bindings").default("{}"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("work_reports_user_period_idx").on(table.userId, table.periodStart),
    index("work_reports_status_idx").on(table.status),
  ],
)

export const workReportRecipients = pgTable(
  "work_report_recipients",
  {
    reportId: integer("report_id")
      .notNull()
      .references(() => workReports.id, { onDelete: "cascade" }),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    notifiedAt: timestamp("notified_at", { withTimezone: true }).defaultNow().notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    ackAt: timestamp("ack_at", { withTimezone: true }),
    note: text("note"),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.reportId, table.userId] }),
    userIdx: index("work_report_recipients_user_read_idx").on(table.userId, table.readAt),
  }),
)

export const assistantThreads = pgTable("assistant_threads", {
  id: uuid("id").defaultRandom().primaryKey(),
  userId: integer("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  scope: varchar("scope", { length: 20 }).notNull().default("workspace"),
  title: text("title"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
})

export const assistantMessages = pgTable(
  "assistant_messages",
  {
    id: serial("id").primaryKey(),
    threadId: uuid("thread_id")
      .notNull()
      .references(() => assistantThreads.id, { onDelete: "cascade" }),
    role: varchar("role", { length: 12 }).notNull(),
    content: text("content").notNull(),
    references: jsonb("references").notNull().default("[]"),
    tokens: integer("tokens").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("assistant_messages_thread_idx").on(table.threadId, table.id)],
)

// The durable half of the public-bot caps (design §7): in-memory rate limiting is
// per serverless instance, this is the ceiling.
export const aiUsageDaily = pgTable(
  "ai_usage_daily",
  {
    date: date("date").notNull(),
    scope: varchar("scope", { length: 20 }).notNull(),
    calls: integer("calls").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.date, table.scope] }),
  }),
)

// ---- Career ladder (design §11) --------------------------------------------------
// Bands are config about a rung, never about a person: no table below stores what an
// individual is paid, and a test keeps it that way.

export const careerLevels = pgTable(
  "career_levels",
  {
    id: serial("id").primaryKey(),
    discipline: varchar("discipline", { length: 40 }).notNull(),
    level: smallint("level").notNull(),
    title: text("title").notNull(),
    summary: text("summary"),
    expectations: text("expectations"),
    // Null until the owner publishes a real range; nothing invents one.
    bandMin: integer("band_min"),
    bandMax: integer("band_max"),
    bandCurrency: char("band_currency", { length: 3 }),
    signals: jsonb("signals").notNull().default("{}"),
    checklist: jsonb("checklist").notNull().default("[]"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("career_levels_discipline_level_idx").on(table.discipline, table.level)],
)

// Current state only. History is read from approved career_requests, so there is no
// parallel ledger to keep in sync.
export const careerPlacement = pgTable(
  "career_placement",
  {
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    discipline: varchar("discipline", { length: 40 }).notNull(),
    level: smallint("level").notNull(),
    placedBy: integer("placed_by").references(() => users.id, { onDelete: "set null" }),
    placedAt: timestamp("placed_at", { withTimezone: true }).defaultNow().notNull(),
    note: text("note"),
  },
  (table) => [primaryKey({ columns: [table.userId, table.discipline] })],
)

// Admin-only in the route (design §11): a member cannot certify themselves.
export const careerSignoffs = pgTable(
  "career_signoffs",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    levelId: integer("level_id")
      .notNull()
      .references(() => careerLevels.id, { onDelete: "cascade" }),
    itemKey: varchar("item_key", { length: 80 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("ticked"),
    tickedBy: integer("ticked_by")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    tickedAt: timestamp("ticked_at", { withTimezone: true }).defaultNow().notNull(),
    note: text("note"),
  },
  (table) => [
    uniqueIndex("career_signoffs_user_level_item_idx").on(table.userId, table.levelId, table.itemKey),
  ],
)

export const careerRequests = pgTable(
  "career_requests",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    discipline: varchar("discipline", { length: 40 }).notNull(),
    fromLevel: smallint("from_level").notNull(),
    toLevel: smallint("to_level").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    // Frozen readiness output plus the counted row ids, so the reviewer reads a stable
    // artefact and the member can see exactly what was counted.
    evidence: jsonb("evidence").notNull().default("{}"),
    note: text("note"),
    requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
    reviewedBy: integer("reviewed_by").references(() => users.id, { onDelete: "set null" }),
    reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
    returnNote: text("return_note"),
    effectiveDate: date("effective_date"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("career_requests_user_status_idx").on(table.userId, table.status)],
)

// Append-only by design: a dated snapshot the member can reread, not a mutable field.
export const growthReviews = pgTable(
  "growth_reviews",
  {
    id: serial("id").primaryKey(),
    userId: integer("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    kind: varchar("kind", { length: 30 }).notNull(),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    payload: jsonb("payload").notNull().default("{}"),
    narrative: text("narrative"),
    sourceRefs: jsonb("source_refs").notNull().default("[]"),
    asOf: timestamp("as_of", { withTimezone: true }).defaultNow().notNull(),
    model: varchar("model", { length: 80 }),
    aiMarked: boolean("ai_marked").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("growth_reviews_user_kind_idx").on(table.userId, table.kind, table.asOf)],
)

// A role pack is what a person is the keeper of, as data (design §12). Discipline says how
// their work is judged; the pack says which registers they hold, which sections their day
// opens with, and which method their playbooks default to. Admins author these rows.
export const rolePacks = pgTable(
  "role_packs",
  {
    id: serial("id").primaryKey(),
    packKey: varchar("pack_key", { length: 60 }).notNull().unique(),
    title: text("title").notNull(),
    disciplines: jsonb("disciplines").notNull().default("[]"),
    registerKinds: jsonb("register_kinds").notNull().default("[]"),
    sections: jsonb("sections").notNull().default("[]"),
    reportTemplate: varchar("report_template", { length: 30 }),
    ladderDiscipline: varchar("ladder_discipline", { length: 40 }),
    onboarding: jsonb("onboarding").notNull().default("[]"),
    method: jsonb("method").notNull().default("[]"),
    opsConfig: jsonb("ops_config"),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("role_packs_active_idx").on(table.isActive)],
)

// Audit trail for operations config changes: who changed what, when, and how much moved.
// The route handlers write one row per apply/revert/reset; the config page reads them to show the history.
export const opsConfigAudit = pgTable(
  "ops_config_audit",
  {
    id: serial("id").primaryKey(),
    packKey: varchar("pack_key", { length: 60 }).notNull(),
    discipline: varchar("discipline", { length: 60 }).notNull(),
    userId: integer("user_id").notNull(),
    operation: varchar("operation", { length: 20 }).notNull(),
    summary: jsonb("summary").notNull().default("{}"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("ops_config_audit_pack_idx").on(table.packKey)],
)

// What the role is responsible for, one row per thing: a server, an account console, a
// printer, an open ticket. `last_verified_at` + `verify_interval_days` are the only inputs
// to staleness; the state itself is computed (lib/registers/staleness.ts), never stored.
export const registerItems = pgTable(
  "register_items",
  {
    id: serial("id").primaryKey(),
    packKey: varchar("pack_key", { length: 60 }).notNull(),
    kind: varchar("kind", { length: 40 }).notNull(),
    title: text("title").notNull(),
    fields: jsonb("fields").notNull().default("{}"),
    status: varchar("status", { length: 20 }).notNull().default("in_service"),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    custody: varchar("custody", { length: 10 }).notNull().default("member"),
    lastVerifiedAt: date("last_verified_at"),
    verifyIntervalDays: integer("verify_interval_days"),
    parentId: integer("parent_id").references((): AnyPgColumn => registerItems.id, {
      onDelete: "set null",
    }),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("register_items_pack_kind_idx").on(table.packKey, table.kind),
    index("register_items_owner_idx").on(table.ownerId),
    index("register_items_status_idx").on(table.status),
  ],
)

// Ops log entries: generic time-series log for all packs. Each row is one event
// (backup, incident, maintenance, etc.) with pack-specific fields stored as JSONB.
// The fields are validated against the pack's opsConfig at write time.
export const opsLogEntries = pgTable(
  "ops_log_entries",
  {
    id: serial("id").primaryKey(),
    packKey: varchar("pack_key", { length: 60 }).notNull(),
    entityKey: varchar("entity_key", { length: 40 }).notNull(),
    ownerId: integer("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    status: varchar("status", { length: 30 }),
    fields: jsonb("fields").notNull().default("{}"),
    source: varchar("source", { length: 30 }).notNull().default("manual"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("ops_log_entries_owner_idx").on(table.ownerId),
    index("ops_log_entries_pack_idx").on(table.packKey),
    index("ops_log_entries_entity_idx").on(table.entityKey),
    index("ops_log_entries_occurred_idx").on(table.occurredAt),
  ],
)

// A playbook is the method for a job, as data (design §12 item 5): the method phases, the
// steps inside them, and the precautions that make the procedure safe. JSON keys inside
// `steps` follow the spec verbatim (`tools_parts`, `time_estimate`, ...), because the
// printed sheet and the API hand the same objects around.
export const playbooks = pgTable(
  "playbooks",
  {
    id: serial("id").primaryKey(),
    packKey: varchar("pack_key", { length: 60 }).notNull(),
    discipline: varchar("discipline", { length: 40 }),
    title: text("title").notNull(),
    summary: text("summary"),
    scopeKind: varchar("scope_kind", { length: 40 }),
    method: jsonb("method").notNull().default("[]"),
    steps: jsonb("steps").notNull().default("[]"),
    precautions: jsonb("precautions").notNull().default("[]"),
    recommendations: jsonb("recommendations").notNull().default("[]"),
    tags: jsonb("tags").notNull().default("[]"),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    version: integer("version").notNull().default(1),
    authorId: integer("author_id").references(() => users.id, { onDelete: "set null" }),
    source: varchar("source", { length: 20 }).notNull().default("manual"),
    aiMarked: boolean("ai_marked").notNull().default(false),
    lastVerifiedAt: date("last_verified_at"),
    verifyIntervalDays: integer("verify_interval_days"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("playbooks_pack_status_idx").on(table.packKey, table.status),
    index("playbooks_author_idx").on(table.authorId),
  ],
)

// Phase 17: joining a workspace is a token, not an admin typing an email at the roster.
// Only the SHA-256 digest is stored; the raw token is shown to the inviter exactly once.
export const workspaceInvitations = pgTable(
  "workspace_invitations",
  {
    id: serial("id").primaryKey(),
    email: varchar("email", { length: 255 }).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    role: varchar("role", { length: 32 }).notNull().default("user"),
    // The organization the invitation belongs to. Accepting sets this id on the
    // joining user; an invitation minted by an org-less admin carries null and
    // grants workspace access without membership.
    organizationId: integer("organization_id").references(() => organizations.id, {
      onDelete: "set null",
    }),
    invitedBy: integer("invited_by").references(() => users.id, { onDelete: "set null" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    acceptedBy: integer("accepted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("workspace_invitations_email_idx").on(table.email)],
)

// A login is a row, not a cookie. The browser only ever holds the raw token; this
// table stores its SHA-256 digest, so a database leak cannot be replayed as a
// session. Deleting a user cascades away their sessions, which is what makes a
// deleted account stop bouncing between /login and /dashboard.
// id is BIGSERIAL (a sequence), not GENERATED BY DEFAULT AS IDENTITY: drizzle-kit
// compares those two column types as different even though they behave the same,
// and the pairing has produced a destructive diff in this repo before.
export const authSessions = pgTable(
  "auth_sessions",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    tokenHash: text("token_hash").notNull().unique(),
    userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).defaultNow().notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (table) => [index("auth_sessions_user_idx").on(table.userId)],
)

// When the hourly schedule last fired and what it found. One row, upserted — not a log: per-item
// history already lives in report_runs, automation_runs and email_digest.status. The fact none of
// them holds is "the hour ran and found nothing", which is the only thing that distinguishes a live
// scheduler with empty queues from a dead one. The CHECK makes one row structural. No seed row:
// an empty table has to mean "never fired".
export const schedulerHeartbeat = pgTable(
  "scheduler_heartbeat",
  {
    id: smallint("id").primaryKey().default(1),
    lastFiredAt: timestamp("last_fired_at", { withTimezone: true }).defaultNow().notNull(),
    ok: boolean("ok").default(true).notNull(),
    jobs: jsonb("jobs").default({}).notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [check("scheduler_heartbeat_singleton", sql`${table.id} = 1`)],
)

// Whether an account has ever been through setup is a fact about the account, not a
// preference, so it gets its own row: one row per user, created by the gate on first
// contact or by the backfill for accounts that predate the wizard. The answers themselves
// stay in users.preferences.settings.onboarding.data; this is the gate's memory.
// status: not_started | in_progress | completed | skipped. Only completed and skipped
// let a member into the workspace.
export const userOnboarding = pgTable(
  "user_onboarding",
  {
    userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
    status: varchar("status", { length: 16 }).notNull().default("not_started"),
    step: integer("step").notNull().default(0),
    version: integer("version").notNull().default(1),
    // How the row came to exist: gate | wizard | signup | backfill.
    source: varchar("source", { length: 16 }).notNull().default("gate"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    skippedAt: timestamp("skipped_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("user_onboarding_status_idx").on(table.status)],
)

export const taskInstances = pgTable(
  "task_instances",
  {
    id: serial("id").primaryKey(),
    taskId: integer("task_id").notNull().references(() => tasks.id, { onDelete: "cascade" }),
    instanceDate: date("instance_date").notNull(),
    status: varchar("status", { length: 50 }).notNull().default("todo"),
    completedAt: timestamp("completed_at"),
    completedBy: integer("completed_by").references(() => users.id),
    notes: text("notes"),
    checklistResponses: jsonb("checklist_responses").default("[]"),
    createdAt: timestamp("created_at").defaultNow(),
  },
  (table) => [
    uniqueIndex("idx_task_instances_task_date").on(table.taskId, table.instanceDate),
    index("idx_task_instances_status").on(table.status),
  ],
)

export const taskReportTemplates = pgTable("task_report_templates", {
  id: serial("id").primaryKey(),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  cadence: varchar("cadence", { length: 20 }).notNull().default("monthly"),
  discipline: varchar("discipline", { length: 40 }),
  sections: jsonb("sections").notNull().default([]),
  dataSources: jsonb("data_sources").notNull().default({}),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

export const taskReports = pgTable("task_reports", {
  id: serial("id").primaryKey(),
  templateId: integer("template_id").notNull().references(() => taskReportTemplates.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 255 }).notNull(),
  periodStart: date("period_start").notNull(),
  periodEnd: date("period_end").notNull(),
  content: jsonb("content").notNull().default({}),
  status: varchar("status", { length: 20 }).notNull().default("draft"),
  authorId: integer("author_id").notNull().references(() => users.id),
  createdAt: timestamp("created_at").defaultNow(),
  updatedAt: timestamp("updated_at").defaultNow(),
})

// ---------------------------------------------------------------------------
// The twelve tables below were created by additive scripts and read with raw SQL
// by 37 live files, but were never declared here. drizzle-kit push removes what
// this file does not describe, so an undeclared table is one push away from
// being dropped from production. Declaring them changes no behaviour and needs
// no migration: the tables already exist. Each mirrors the DDL in its creating
// script — scripts/create-goals-table.mjs, create-retro-tables.mjs,
// create-reports-tables.mjs, create-automation-tables.mjs, create-email-tables.mjs.
// ---------------------------------------------------------------------------

export const goals = pgTable(
  "goals",
  {
    id: serial("id").primaryKey(),
    title: varchar("title", { length: 255 }).notNull(),
    description: text("description"),
    ownerId: integer("owner_id").notNull().references(() => users.id),
    quarter: varchar("quarter", { length: 20 }),
    status: varchar("status", { length: 20 }).notNull().default("on_track"),
    startDate: date("start_date").notNull().default(sql`CURRENT_DATE`),
    dueDate: date("due_date"),
    metricType: varchar("metric_type", { length: 20 }).notNull().default("percent"),
    baseline: numeric("baseline"),
    target: numeric("target").notNull(),
    current: numeric("current").notNull().default("0"),
    // Deleting a parent keeps its children as roots rather than orphaning them.
    parentId: integer("parent_id").references((): AnyPgColumn => goals.id, { onDelete: "set null" }),
    createdBy: integer("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    index("goals_owner_idx").on(table.ownerId),
    index("goals_parent_idx").on(table.parentId),
    check(
      "goals_status_check",
      sql`${table.status} IN ('not_started','on_track','at_risk','behind','achieved','archived')`,
    ),
    check(
      "goals_metric_type_check",
      sql`${table.metricType} IN ('percent','number','currency','boolean')`,
    ),
  ],
)

export const goalCheckins = pgTable(
  "goal_checkins",
  {
    id: serial("id").primaryKey(),
    goalId: integer("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
    value: numeric("value").notNull(),
    note: text("note"),
    authorId: integer("author_id").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("goal_checkins_goal_idx").on(table.goalId, table.createdAt)],
)

export const retros = pgTable(
  "retros",
  {
    id: serial("id").primaryKey(),
    sprintId: integer("sprint_id").references(() => sprints.id, { onDelete: "set null" }),
    title: varchar("title", { length: 255 }).notNull(),
    date: date("date").notNull().default(sql`CURRENT_DATE`),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    createdBy: integer("created_by").notNull().references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    check(
      "retros_status_check",
      sql`${table.status} IN ('draft','scheduled','completed','archived')`,
    ),
  ],
)

export const retroNotes = pgTable(
  "retro_notes",
  {
    id: serial("id").primaryKey(),
    retroId: integer("retro_id").notNull().references(() => retros.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 30 }).notNull(),
    body: text("body").notNull(),
    authorId: integer("author_id").notNull().references(() => users.id),
    // votes is the derived count of voters; the vote route writes the array.
    votes: integer("votes").notNull().default(0),
    voters: jsonb("voters").notNull().default([]),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [
    index("retro_notes_retro_idx").on(table.retroId),
    check(
      "retro_notes_category_check",
      sql`${table.category} IN ('went_well','went_bad','try_next')`,
    ),
  ],
)

export const retroActions = pgTable(
  "retro_actions",
  {
    id: serial("id").primaryKey(),
    retroId: integer("retro_id").notNull().references(() => retros.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    ownerId: integer("owner_id").references(() => users.id, { onDelete: "set null" }),
    dueDate: date("due_date"),
    done: boolean("done").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow(),
  },
  (table) => [index("retro_actions_retro_idx").on(table.retroId)],
)

export const reportSchedules = pgTable("report_schedules", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  dataset: varchar("dataset", { length: 40 }).notNull().default("tasks"),
  config: jsonb("config").notNull().default({}),
  cadence: varchar("cadence", { length: 20 }).notNull().default("weekly"),
  recipients: jsonb("recipients").notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  nextRunAt: timestamp("next_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export const reportRuns = pgTable("report_runs", {
  id: serial("id").primaryKey(),
  scheduleId: integer("schedule_id").notNull().references(() => reportSchedules.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 20 }).notNull().default("ok"),
  rows: integer("rows").notNull().default(0),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

export const automationRules = pgTable("automation_rules", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id),
  name: varchar("name", { length: 255 }).notNull(),
  description: text("description"),
  trigger: varchar("trigger", { length: 40 }).notNull(),
  conditions: jsonb("conditions").notNull().default({}),
  actions: jsonb("actions").notNull().default([]),
  isActive: boolean("is_active").notNull().default(true),
  runCount: integer("run_count").notNull().default(0),
  lastRunAt: timestamp("last_run_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
})

export const automationRuns = pgTable("automation_runs", {
  id: serial("id").primaryKey(),
  ruleId: integer("rule_id").notNull().references(() => automationRules.id, { onDelete: "cascade" }),
  status: varchar("status", { length: 20 }).notNull().default("ok"),
  matched: integer("matched").notNull().default(0),
  acted: integer("acted").notNull().default(0),
  detail: text("detail"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
})

// The email workspace was created with TIMESTAMP, not TIMESTAMPTZ. Drizzle appends "+0000" when
// reading a naive timestamp only if withTimezone is false, so these three must stay naive or every
// stored instant shifts by the server's offset.
export const emailTemplates = pgTable("email_templates", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 255 }).notNull(),
  subject: varchar("subject", { length: 500 }),
  body: text("body"),
  eventType: varchar("event_type", { length: 50 }).default("info"),
  enabled: boolean("enabled").default(true),
  createdAt: timestamp("created_at").defaultNow(),
})

// One row per member holding the subscription matrix — keyed by user, with no surrogate id.
export const emailPreferences = pgTable("email_preferences", {
  userId: integer("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  data: jsonb("data").notNull().default({}),
  updatedAt: timestamp("updated_at").defaultNow(),
})

export const emailDigest = pgTable("email_digest", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // RFC 5321 maximum address length.
  toEmail: varchar("to_email", { length: 320 }),
  subject: varchar("subject", { length: 500 }),
  body: text("body"),
  eventType: varchar("event_type", { length: 50 }),
  status: varchar("status", { length: 20 }).default("queued"),
  createdAt: timestamp("created_at").defaultNow(),
})
