export const PLAN_LIMITS = {
  FREE: {
    // ── Core limits ──────────────────────────────────────
    maxSocialAccounts:      3,        // Reduced from 5 — still beats Buffer free (3 channels)
    maxPostsPerMonth:       30,       // Enough to feel the scheduler; not enough to run a business
    maxTeamMembers:         1,
    maxClients:             5,        // Increased from 3 — generous enough to explore CRM
    analyticsHistoryDays:   7,

    // ── Platform access ───────────────────────────────────
    allowedPlatforms:       ['FACEBOOK', 'INSTAGRAM'],
    twitterEnabled:         false,

    // ── Scheduling ────────────────────────────────────────
    watermarkEnabled:           true,
    whiteLabelEnabled:          false,
    apiAccessEnabled:           false,
    bulkSchedulingEnabled:      false,
    perPlatformEditorEnabled:   false,
    automationEnabled:          false,

    // ── Auto-responder ────────────────────────────────────
    autoResponder:              'none' as const,
    maxAutoResponderRules:      0,

    // ── Engagement Hub (Inbox) ────────────────────────────
    inboxEnabled:               true,   // Basic inbox — view & reply
    inboxTagsEnabled:           false,  // Tags unlock at Starter
    inboxCrmLinkEnabled:        false,  // CRM link unlocks at Starter
    inboxAssignEnabled:         false,  // Assign unlocks at Growth (needs team)

    // ── AI features ───────────────────────────────────────
    aiCaptionsPerMonth:     3,          // Taste of AI — enough to show value
    aiHashtagsEnabled:      false,
    aiRewriteEnabled:       false,
    aiReplyEnabled:         false,
    aiReplyPerMonth:        0,
    aiCrmInsightsEnabled:   false,
    agentActionsPerMonth:   0,          // AI OS Phase 1 — no agent access on Free
    assetUploadsPerMonth:   5,          // Creative Hub — vision tagging + embedding cap
    videosPerMonth:         2,          // Short videos posted from the app (storage and bandwidth cost)
    aiImageGenPerMonth:     0,          // AI image generation — premium only
    byokEnabled:            false,      // Bring-your-own AI key — premium only
    autopilotEnabled:       false,      // Scheduled auto-runs — Agency Pro & Enterprise only

    // ── Collaboration ─────────────────────────────────────
    clientApprovalEnabled:  false,

    // ── CRM feature flags ─────────────────────────────────
    crmPipelineEnabled:     false,  // Kanban pipeline view — unlocks at Starter
    crmActivityLogEnabled:  false,  // Activity history per client — unlocks at Growth
    crmExportEnabled:       false,  // CSV export — unlocks at Growth
    crmAssignEnabled:       false,  // Assign clients to team members — unlocks at Growth
  },

  STARTER: {
    // ── Core limits ──────────────────────────────────────
    maxSocialAccounts:      10,
    maxPostsPerMonth:       200,
    maxTeamMembers:         1,
    maxClients:             25,       // At $5/mo — generous enough for a freelancer with 25 clients
    analyticsHistoryDays:   30,

    // ── Platform access ───────────────────────────────────
    allowedPlatforms:       ['FACEBOOK', 'INSTAGRAM', 'LINKEDIN'],
    twitterEnabled:         false,    // Twitter inbox = Growth upgrade hook

    // ── Scheduling ────────────────────────────────────────
    watermarkEnabled:           false,  // Watermark removed at Starter ✅
    whiteLabelEnabled:          false,
    apiAccessEnabled:           false,
    bulkSchedulingEnabled:      false,
    perPlatformEditorEnabled:   false,
    automationEnabled:          false,

    // ── Auto-responder ────────────────────────────────────
    autoResponder:              'basic' as const,  // Comments only
    maxAutoResponderRules:      5,

    // ── Engagement Hub (Inbox) ────────────────────────────
    inboxEnabled:               true,
    inboxTagsEnabled:           true,   // Tags unlock at Starter ✅
    inboxCrmLinkEnabled:        true,   // CRM link unlocks at Starter ✅
    inboxAssignEnabled:         false,  // No team members on Starter — assign stays locked

    // ── AI features ───────────────────────────────────────
    aiCaptionsPerMonth:     20,         // Increased from 5 — ~5 posts/week, actually useful
    aiHashtagsEnabled:      false,
    aiRewriteEnabled:       false,
    aiReplyEnabled:         true,
    aiReplyPerMonth:        25,         // Increased from 10 — ~1 AI reply per day
    aiCrmInsightsEnabled:   false,
    agentActionsPerMonth:   0,          // AI OS Phase 1 — agent access starts at Growth (Copilot tier)
    assetUploadsPerMonth:   25,         // Creative Hub — vision tagging + embedding cap
    videosPerMonth:         10,          // Short videos posted from the app (storage and bandwidth cost)
    aiImageGenPerMonth:     0,          // AI image generation — premium only (Growth+)
    byokEnabled:            false,      // Bring-your-own AI key — premium only (Growth+)
    autopilotEnabled:       false,      // Scheduled auto-runs — Agency Pro & Enterprise only

    // ── Collaboration ─────────────────────────────────────
    clientApprovalEnabled:  false,      // Collaboration feature — unlocks at Growth

    // ── CRM feature flags ─────────────────────────────────
    crmPipelineEnabled:     true,   // Pipeline Kanban unlocks at Starter ✅ — shows CRM value
    crmActivityLogEnabled:  false,  // Activity log unlocks at Growth
    crmExportEnabled:       false,  // CSV export unlocks at Growth
    crmAssignEnabled:       false,  // No team members on Starter — assign stays locked
  },

  GROWTH: {
    // ── Core limits ──────────────────────────────────────
    maxSocialAccounts:      30,
    maxPostsPerMonth:       2000,
    maxTeamMembers:         5,
    maxClients:             999999,
    analyticsHistoryDays:   180,

    // ── Platform access ───────────────────────────────────
    allowedPlatforms:       ['FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'TWITTER', 'TIKTOK', 'GOOGLE_BUSINESS'],
    twitterEnabled:         true,     // Twitter inbox unlocks at Growth ✅

    // ── Scheduling ────────────────────────────────────────
    watermarkEnabled:           false,
    whiteLabelEnabled:          false,
    apiAccessEnabled:           false,
    bulkSchedulingEnabled:      true,
    perPlatformEditorEnabled:   true,
    automationEnabled:          true,

    // ── Auto-responder ────────────────────────────────────
    autoResponder:              'advanced' as const, // Comments + DMs
    maxAutoResponderRules:      25,

    // ── Engagement Hub (Inbox) ────────────────────────────
    inboxEnabled:               true,
    inboxTagsEnabled:           true,
    inboxCrmLinkEnabled:        true,
    inboxAssignEnabled:         true,  // Assign unlocks at Growth ✅ (has team members)

    // ── AI features ───────────────────────────────────────
    aiCaptionsPerMonth:     100,        // Increased from 50 — enough for a team of 5
    aiHashtagsEnabled:      true,
    aiRewriteEnabled:       true,
    aiReplyEnabled:         true,
    aiReplyPerMonth:        150,        // Increased from 50 — teams handle multiple client inboxes
    aiCrmInsightsEnabled:   true,       // Moved from AGENCY_PRO — makes Growth feel complete ✅
    agentActionsPerMonth:   20,         // AI OS Phase 1 — shadow-mode agent actions/month (Copilot tier)
    assetUploadsPerMonth:   100,        // Creative Hub — vision tagging + embedding cap
    videosPerMonth:         40,          // Short videos posted from the app (storage and bandwidth cost)
    aiImageGenPerMonth:     50,         // AI image generation — unlocks at Growth
    byokEnabled:            true,       // Bring-your-own AI key — unlocks at Growth
    autopilotEnabled:       true,       // Growth = WEEKLY Autopilot only (see AUTOPILOT_CADENCES); daily is Agency Pro+

    // ── Collaboration ─────────────────────────────────────
    clientApprovalEnabled:  true,       // Moved from AGENCY_PRO — core agency workflow ✅

    // ── CRM feature flags ─────────────────────────────────
    crmPipelineEnabled:     true,
    crmActivityLogEnabled:  true,   // Full history unlocks at Growth ✅
    crmExportEnabled:       true,   // CSV export unlocks at Growth ✅
    crmAssignEnabled:       true,   // Assign to team — confirmed Growth ✅
  },

  AGENCY_PRO: {
    // ── Core limits ──────────────────────────────────────
    maxSocialAccounts:      100,
    maxPostsPerMonth:       10000,
    maxTeamMembers:         15,
    maxClients:             999999,
    analyticsHistoryDays:   365,

    // ── Platform access ───────────────────────────────────
    allowedPlatforms:       ['FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'TWITTER', 'TIKTOK', 'YOUTUBE', 'GOOGLE_BUSINESS'],
    twitterEnabled:         true,

    // ── Scheduling ────────────────────────────────────────
    watermarkEnabled:           false,
    whiteLabelEnabled:          true,   // AGENCY_PRO exclusive ✅
    apiAccessEnabled:           true,   // AGENCY_PRO exclusive ✅
    bulkSchedulingEnabled:      true,
    perPlatformEditorEnabled:   true,
    automationEnabled:          true,

    // ── Auto-responder ────────────────────────────────────
    autoResponder:              'full' as const, // All types + keyword chains
    maxAutoResponderRules:      999999,

    // ── Engagement Hub (Inbox) ────────────────────────────
    inboxEnabled:               true,
    inboxTagsEnabled:           true,
    inboxCrmLinkEnabled:        true,
    inboxAssignEnabled:         true,

    // ── AI features ───────────────────────────────────────
    aiCaptionsPerMonth:     999999,
    aiHashtagsEnabled:      true,
    aiRewriteEnabled:       true,
    aiReplyEnabled:         true,
    aiReplyPerMonth:        999999,
    aiCrmInsightsEnabled:   true,
    agentActionsPerMonth:   100,        // Agency Pro: 100 agent runs/month on the platform key (unlimited on the customer's own Claude key)
    assetUploadsPerMonth:   1000,       // Creative Hub — high cap, not truly unlimited (protects against bulk-upload abuse)
    videosPerMonth:         200,          // Short videos posted from the app (storage and bandwidth cost)
    aiImageGenPerMonth:     500,        // AI image generation — high cap (Autopilot tier)
    byokEnabled:            true,       // Bring-your-own AI key — enabled
    autopilotEnabled:       true,       // Scheduled auto-runs — enabled

    // ── Collaboration ─────────────────────────────────────
    clientApprovalEnabled:  true,

    // ── CRM feature flags ─────────────────────────────────
    crmPipelineEnabled:     true,
    crmActivityLogEnabled:  true,
    crmExportEnabled:       true,
    crmAssignEnabled:       true,
  },

  // Enterprise - contact-sales tier. Everything unlocked at custom scale; the
  // actual limits/SLA/white-label/SSO are negotiated, so caps here are "very
  // high" sentinels rather than hard product ceilings. Also the home of the
  // managed-service (done-for-you) option handled off-platform by the agency.
  ENTERPRISE: {
    maxSocialAccounts:      999999,
    maxPostsPerMonth:       999999,
    maxTeamMembers:         999999,
    maxClients:             999999,
    analyticsHistoryDays:   999999,

    allowedPlatforms:       ['FACEBOOK', 'INSTAGRAM', 'LINKEDIN', 'TWITTER', 'TIKTOK', 'YOUTUBE', 'THREADS', 'BLUESKY', 'GOOGLE_BUSINESS'],
    twitterEnabled:         true,

    watermarkEnabled:           false,
    whiteLabelEnabled:          true,
    apiAccessEnabled:           true,
    bulkSchedulingEnabled:      true,
    perPlatformEditorEnabled:   true,
    automationEnabled:          true,

    autoResponder:              'full' as const,
    maxAutoResponderRules:      999999,

    inboxEnabled:               true,
    inboxTagsEnabled:           true,
    inboxCrmLinkEnabled:        true,
    inboxAssignEnabled:         true,

    aiCaptionsPerMonth:     999999,
    aiHashtagsEnabled:      true,
    aiRewriteEnabled:       true,
    aiReplyEnabled:         true,
    aiReplyPerMonth:        999999,
    aiCrmInsightsEnabled:   true,
    agentActionsPerMonth:   999999,
    assetUploadsPerMonth:   999999,
    videosPerMonth:         999999,          // Short videos posted from the app (storage and bandwidth cost)
    aiImageGenPerMonth:     999999,
    byokEnabled:            true,
    autopilotEnabled:       true,

    clientApprovalEnabled:  true,

    crmPipelineEnabled:     true,
    crmActivityLogEnabled:  true,
    crmExportEnabled:       true,
    crmAssignEnabled:       true,
  },
} as const;

export type PlanName = keyof typeof PLAN_LIMITS;
export type PlanLimitsType = typeof PLAN_LIMITS[PlanName];

export function getPlanLimits(plan: string): PlanLimitsType {
  return PLAN_LIMITS[plan as PlanName] || PLAN_LIMITS.FREE;
}

/** Human-readable plan name for error messages */
export function getPlanDisplayName(plan: string): string {
  const names: Record<string, string> = {
    FREE: 'Free',
    STARTER: 'Starter',
    GROWTH: 'Growth',
    AGENCY_PRO: 'Agency Pro',
    ENTERPRISE: 'Enterprise',
  };
  return names[plan] || plan;
}

/** Minimum plan required for a feature — used for upgrade prompts */
export const FEATURE_MIN_PLAN: Record<string, string> = {
  // Inbox
  inboxTags:            'STARTER',
  inboxCrmLink:         'STARTER',
  inboxAssign:          'GROWTH',
  aiReply:              'STARTER',
  // Platform
  twitter:              'GROWTH',
  // Collaboration
  clientApproval:       'GROWTH',
  // AI
  aiCrmInsights:        'GROWTH',
  // Scheduling
  bulkScheduling:       'GROWTH',
  teamMembers:          'GROWTH',
  // CRM
  crmPipeline:          'STARTER',
  crmActivityLog:       'GROWTH',
  crmExport:            'GROWTH',
  crmAssign:            'GROWTH',
  // Agency
  whiteLabel:           'AGENCY_PRO',
  apiAccess:            'AGENCY_PRO',
  // AI OS Phase 1
  agentAccess:          'GROWTH',
  // AI OS Phase 2 — generative creative + BYOK
  aiImageGen:           'GROWTH',
  byok:                 'GROWTH',
  // Autopilot (scheduled auto-runs) — Agency Pro and above
  autopilot:            'GROWTH',      // weekly on Growth; daily needs Agency Pro (AUTOPILOT_CADENCES)
};

// ── Autopilot cadence + trial caps ────────────────────────────────────────

export type AutopilotCadence = 'daily' | 'weekly';

/** Which Autopilot cadences each plan may use, fastest first. Growth is weekly-only. */
export const AUTOPILOT_CADENCES: Record<string, readonly AutopilotCadence[]> = {
  FREE: [],
  STARTER: [],
  GROWTH: ['weekly'],
  AGENCY_PRO: ['daily', 'weekly'],
  ENTERPRISE: ['daily', 'weekly'],
};

export function getAutopilotCadences(plan: string): readonly AutopilotCadence[] {
  if (!getPlanLimits(plan).autopilotEnabled) return [];
  return AUTOPILOT_CADENCES[plan] || [];
}

/**
 * The cadence a plan may actually run:
 *  - a valid requested cadence the plan allows  -> that cadence
 *  - a valid requested cadence it does NOT allow -> null (caller rejects or falls back)
 *  - nothing / anything else requested          -> the plan's fastest allowed cadence
 *  - plan has no Autopilot                      -> null
 */
export function resolveAutopilotCadence(plan: string, requested?: string | null): AutopilotCadence | null {
  const allowed = getAutopilotCadences(plan);
  if (allowed.length === 0) return null;
  if (requested === 'daily' || requested === 'weekly') {
    return allowed.includes(requested) ? requested : null;
  }
  return allowed[0];
}

/** Agent runs allowed during a free trial, whatever tier the trial grants. */
export const TRIAL_AGENT_ACTIONS = 3;

/** Monthly agent-run cap for a plan, tightened (never raised) while trialling. */
export function getAgentActionLimit(plan: string, isTrialing: boolean): number {
  const base: number = getPlanLimits(plan).agentActionsPerMonth;
  return isTrialing ? Math.min(base, TRIAL_AGENT_ACTIONS) : base;
}

/** Videos allowed during a free trial, whatever tier the trial grants. */
export const TRIAL_VIDEOS = 5;

/** Monthly video allowance for a plan, tightened (never raised) while trialling. */
export function getVideoLimit(plan: string, isTrialing: boolean): number {
  const base: number = getPlanLimits(plan).videosPerMonth;
  return isTrialing ? Math.min(base, TRIAL_VIDEOS) : base;
}
