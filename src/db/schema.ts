import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

export const PLAN_TIERS = ["free", "pro", "agency"] as const;
export const PROJECT_STATUSES = ["active", "archived"] as const;
export const CHECKLIST_TYPES = ["file", "text", "confirm"] as const;
export const CHECKLIST_STATUSES = ["pending", "done"] as const;
export const MILESTONE_STATUSES = ["upcoming", "in_review", "approved", "revision_requested"] as const;
export const FEEDBACK_ACTIONS = ["submitted", "approved", "revision_requested"] as const;
export const INVOICE_KINDS = ["deposit", "interim", "final", "other"] as const;
export const INVOICE_STATUSES = ["scheduled", "due", "paid"] as const;
export const BILLING_PROVIDERS = ["stripe", "polar", "creem"] as const;
/** Also the order of the login buttons (Kakao moves to the front for Korean readers). */
export const OAUTH_PROVIDERS = ["google", "microsoft", "github", "kakao"] as const;

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());
const createdAt = () =>
  integer("created_at", { mode: "timestamp_ms" })
    .notNull()
    .$defaultFn(() => new Date());
const timestamp = (name: string) => integer(name, { mode: "timestamp_ms" });

/** An agency is the tenant: every project, client and portal belongs to one. */
export const agencies = sqliteTable("agencies", {
  id: id(),
  name: text("name").notNull(),
  logoUrl: text("logo_url"),
  brandColor: text("brand_color"),
  planTier: text("plan_tier", { enum: PLAN_TIERS }).notNull().default("free"),
  billingProvider: text("billing_provider", { enum: BILLING_PROVIDERS }),
  billingCustomerId: text("billing_customer_id"),
  billingSubscriptionId: text("billing_subscription_id"),
  createdAt: createdAt(),
});

export const users = sqliteTable(
  "users",
  {
    id: id(),
    agencyId: text("agency_id")
      .notNull()
      .references(() => agencies.id),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("users_email_unique").on(t.email)],
);

/**
 * A Google, Microsoft, GitHub or Kakao account that signs a user in. Looked up by the provider's
 * own stable user id, never by email, so a changed address at the provider
 * still reaches the same user.
 */
export const oauthAccounts = sqliteTable(
  "oauth_accounts",
  {
    id: id(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    provider: text("provider", { enum: OAUTH_PROVIDERS }).notNull(),
    providerUserId: text("provider_user_id").notNull(),
    /** The verified address the provider reported when the account was linked. */
    email: text("email").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("oauth_accounts_identity_unique").on(t.provider, t.providerUserId), index("oauth_accounts_user_idx").on(t.userId)],
);

export const sessions = sqliteTable(
  "sessions",
  {
    /** SHA-256 of the cookie token, so a leaked database cannot be replayed as a login. */
    tokenHash: text("token_hash").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id),
    expiresAt: integer("expires_at", { mode: "timestamp_ms" }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("sessions_user_idx").on(t.userId)],
);

export const clients = sqliteTable(
  "clients",
  {
    id: id(),
    agencyId: text("agency_id")
      .notNull()
      .references(() => agencies.id),
    name: text("name").notNull(),
    contactEmail: text("contact_email"),
    createdAt: createdAt(),
  },
  (t) => [index("clients_agency_idx").on(t.agencyId)],
);

export const projects = sqliteTable(
  "projects",
  {
    id: id(),
    agencyId: text("agency_id")
      .notNull()
      .references(() => agencies.id),
    clientId: text("client_id")
      .notNull()
      .references(() => clients.id),
    name: text("name").notNull(),
    templateKey: text("template_key"),
    /** The example project from the empty dashboard. It gives up its portal slot when a real project needs it. */
    isSample: integer("is_sample", { mode: "boolean" }).notNull().default(false),
    status: text("status", { enum: PROJECT_STATUSES }).notNull().default("active"),
    createdAt: createdAt(),
  },
  (t) => [index("projects_agency_idx").on(t.agencyId)],
);

/**
 * One row per issued link. Reissuing revokes the previous row and inserts a new one,
 * so at most one link per project is live at a time.
 */
export const portalLinks = sqliteTable(
  "portal_links",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at"),
    revokedAt: timestamp("revoked_at"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("portal_links_token_unique").on(t.token), index("portal_links_project_idx").on(t.projectId)],
);

export const checklistItems = sqliteTable(
  "checklist_items",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    title: text("title").notNull(),
    description: text("description"),
    type: text("type", { enum: CHECKLIST_TYPES }).notNull(),
    status: text("status", { enum: CHECKLIST_STATUSES }).notNull().default("pending"),
    responseText: text("response_text"),
    sortOrder: integer("sort_order").notNull().default(0),
    completedAt: timestamp("completed_at"),
    createdAt: createdAt(),
  },
  (t) => [index("checklist_items_project_idx").on(t.projectId)],
);

export const uploads = sqliteTable(
  "uploads",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    checklistItemId: text("checklist_item_id")
      .notNull()
      .references(() => checklistItems.id),
    fileName: text("file_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("uploads_item_idx").on(t.checklistItemId)],
);

export const milestones = sqliteTable(
  "milestones",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    title: text("title").notNull(),
    description: text("description"),
    status: text("status", { enum: MILESTONE_STATUSES }).notNull().default("upcoming"),
    deliverableUrl: text("deliverable_url"),
    note: text("note"),
    sortOrder: integer("sort_order").notNull().default(0),
    decidedAt: timestamp("decided_at"),
    createdAt: createdAt(),
  },
  (t) => [index("milestones_project_idx").on(t.projectId)],
);

export const milestoneFeedback = sqliteTable(
  "milestone_feedback",
  {
    id: id(),
    milestoneId: text("milestone_id")
      .notNull()
      .references(() => milestones.id),
    action: text("action", { enum: FEEDBACK_ACTIONS }).notNull(),
    comment: text("comment"),
    createdAt: createdAt(),
  },
  (t) => [index("milestone_feedback_milestone_idx").on(t.milestoneId)],
);

export const invoices = sqliteTable(
  "invoices",
  {
    id: id(),
    projectId: text("project_id")
      .notNull()
      .references(() => projects.id),
    label: text("label").notNull(),
    kind: text("kind", { enum: INVOICE_KINDS }).notNull().default("other"),
    /** Minor units (cents). Zero-decimal currencies such as KRW store the whole amount. */
    amountMinor: integer("amount_minor").notNull().default(0),
    currency: text("currency").notNull().default("USD"),
    status: text("status", { enum: INVOICE_STATUSES }).notNull().default("scheduled"),
    dueDate: timestamp("due_date"),
    paymentUrl: text("payment_url"),
    paidAt: timestamp("paid_at"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [index("invoices_project_idx").on(t.projectId)],
);

/** Processed webhook deliveries, keyed so a retried delivery is applied once. */
export const billingEvents = sqliteTable(
  "billing_events",
  {
    id: id(),
    provider: text("provider", { enum: BILLING_PROVIDERS }).notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    agencyId: text("agency_id"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("billing_events_provider_event_unique").on(t.provider, t.eventId)],
);

/**
 * Fixed-window counters for throttling logins and signups. Kept in the database
 * so the limit holds across serverless instances. `resetAt` is epoch milliseconds.
 */
export const rateLimits = sqliteTable("rate_limits", {
  key: text("key").primaryKey(),
  count: integer("count").notNull(),
  resetAt: integer("reset_at").notNull(),
});

export type Agency = typeof agencies.$inferSelect;
export type User = typeof users.$inferSelect;
export type Client = typeof clients.$inferSelect;
export type Project = typeof projects.$inferSelect;
export type PortalLink = typeof portalLinks.$inferSelect;
export type ChecklistItem = typeof checklistItems.$inferSelect;
export type Upload = typeof uploads.$inferSelect;
export type Milestone = typeof milestones.$inferSelect;
export type MilestoneFeedback = typeof milestoneFeedback.$inferSelect;
export type Invoice = typeof invoices.$inferSelect;

export type PlanTier = (typeof PLAN_TIERS)[number];
export type BillingProvider = (typeof BILLING_PROVIDERS)[number];
export type OAuthProvider = (typeof OAUTH_PROVIDERS)[number];
export type ChecklistType = (typeof CHECKLIST_TYPES)[number];
export type MilestoneStatus = (typeof MILESTONE_STATUSES)[number];
export type InvoiceKind = (typeof INVOICE_KINDS)[number];
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];
