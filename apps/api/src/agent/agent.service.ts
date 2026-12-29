import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import Anthropic from '@anthropic-ai/sdk';
import { PrismaService } from '../prisma/prisma.service';
import { AiUsageService } from '../ai/ai-usage.service';
import { ToolRegistryService } from './tools/tool-registry.service';
import { BrandBrainService } from './brand-brain.service';
import { LlmClientService } from './llm-client.service';
import { findUnfinishedText } from './draft-guard.util';
import { PlanGuardService } from '../common/plan-guard.service';
import { getPlanDisplayName, getAutopilotCadences, resolveAutopilotCadence } from '../common/plan-limits';

// Bounds a single run to a handful of think→act turns so a confused model
// can't loop forever burning tokens. 6 is generous for "check analytics,
// check inbox, propose 1-3 drafts, summarize."
const MAX_TURNS = 6;
// Cost guards. Override on Railway without a deploy-time code change.
const RUN_BUDGET_USD = Number(process.env.AGENT_RUN_BUDGET_USD) || 1.0; // one run stops starting new turns past this
const DAILY_BUDGET_USD = Number(process.env.AGENT_DAILY_BUDGET_USD) || 5; // platform-key runs, all workspaces, rolling 24h
const AGENT_EFFORT = process.env.AGENT_EFFORT || 'medium';
const MODEL = process.env.AGENT_MODEL || 'claude-sonnet-5-5';
// Autopilot windows: slightly under a day / a week so an hourly cron never skips a slot.
const DAILY_WINDOW_MS = 20 * 3600 * 1000;
const WEEKLY_WINDOW_MS = 6.5 * 24 * 3600 * 1000;

@Injectable()
export class AgentService {
  private readonly logger = new Logger(AgentService.name);
  private anthropic: Anthropic;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private aiUsage: AiUsageService,
    private toolRegistry: ToolRegistryService,
    private brandBrain: BrandBrainService,
    private planGuard: PlanGuardService,
    private llm: LlmClientService,
  ) {
    this.anthropic = new Anthropic({
      apiKey: this.config.get<string>('ANTHROPIC_API_KEY'),
    });
  }

  // ── Kill switch controls ──────────────────────────────────────────────

  async enable(workspaceId: string) {
    await this.assertWorkspace(workspaceId);
    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { agentEnabled: true },
    });
  }

  async pause(workspaceId: string) {
    await this.assertWorkspace(workspaceId);
    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { agentPaused: true },
    });
  }

  async resume(workspaceId: string) {
    await this.assertWorkspace(workspaceId);
    return this.prisma.workspace.update({
      where: { id: workspaceId },
      data: { agentPaused: false },
    });
  }

  async getStatus(workspaceId: string) {
    const workspace = await this.assertWorkspace(workspaceId);
    const recentRuns = await this.prisma.agentRun.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take: 5,
    });
    return {
      agentEnabled: workspace.agentEnabled,
      agentPaused: workspace.agentPaused,
      recentRuns,
    };
  }

  async listRuns(workspaceId: string, take = 20) {
    await this.assertWorkspace(workspaceId);
    return this.prisma.agentRun.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      take,
    });
  }

  // ── Campaigns ────────────────────────────────────────────────────────

  /**
   * Creates a Campaign row for a human to later trigger runs against. This
   * doesn't touch the agent or any tool — it's just the brief record. No
   * frontend exists yet for this (Phase 1 backend only); this endpoint also
   * lets us test the orchestrator end-to-end before building the real
   * Campaign Wizard UI.
   */
  async createCampaign(
    workspaceId: string,
    dto: {
      goal: string;
      brief: string;
      platforms: string[];
      clientId?: string;
      autoRunEnabled?: boolean;
      autoRunCadence?: string;
    },
  ) {
    await this.assertWorkspace(workspaceId);
    if (!dto.goal?.trim() || !dto.brief?.trim() || !dto.platforms?.length) {
      throw new BadRequestException('goal, brief, and at least one platform are required.');
    }
    let autoRun = !!dto.autoRunEnabled;
    let autoRunCadence: string | null = null;
    if (autoRun) {
      // Silently ignore Autopilot opt-in on plans without it (rather than block
      // campaign creation) — the campaign is still created, just not on Autopilot.
      const plan = await this.planGuard.getWorkspacePlan(workspaceId);
      // A plan may not allow the requested cadence (Growth is weekly-only): use
      // the plan's own cadence rather than block creation or silently drop Autopilot.
      autoRunCadence = resolveAutopilotCadence(plan, dto.autoRunCadence) ?? resolveAutopilotCadence(plan);
      if (!autoRunCadence) autoRun = false;
    }
    return this.prisma.campaign.create({
      data: {
        workspaceId,
        clientId: dto.clientId || null,
        goal: dto.goal.trim(),
        brief: dto.brief.trim(),
        platforms: dto.platforms,
        status: 'DRAFT',
        // Autopilot defaults OFF; can be opted into at creation.
        autoRunEnabled: autoRun,
        autoRunCadence: autoRun ? autoRunCadence : null,
      },
    });
  }

  async listCampaigns(workspaceId: string) {
    await this.assertWorkspace(workspaceId);
    return this.prisma.campaign.findMany({
      where: { workspaceId },
      orderBy: { createdAt: 'desc' },
      include: {
        tasks: {
          where: { OR: [{ postId: null }, { post: { archivedAt: null } }] }, // archived drafts leave the review list
          orderBy: { createdAt: 'desc' },
          include: { post: { select: { id: true, status: true, scheduledAt: true } } },
        },
      },
    });
  }

  // ── Approval loop: turn an agent proposal into a real scheduled post ─────

  /**
   * Approves a PROPOSED content-draft task. The linked DRAFT post is moved to
   * SCHEDULED (optionally at a chosen time, else immediately), so the normal —
   * and now reliable — scheduler cron picks it up and publishes it. The human
   * may also tweak the copy/media inline before approving. This is the single
   * bridge between "agent proposed" and "content goes out"; it is the only path
   * that promotes an agent draft, and it still requires an explicit human click.
   */
  async approveTask(
    workspaceId: string,
    taskId: string,
    dto: { scheduledAt?: string; content?: string; mediaUrls?: string[] },
  ) {
    await this.assertWorkspace(workspaceId);

    const task = await this.prisma.campaignTask.findUnique({
      where: { id: taskId },
      include: { campaign: true },
    });
    if (!task || task.campaign.workspaceId !== workspaceId) {
      throw new NotFoundException('Task not found for this workspace.');
    }
    if (task.status !== 'PROPOSED') {
      throw new BadRequestException(`Task is already ${task.status} — only PROPOSED tasks can be approved.`);
    }
    if (task.type !== 'CONTENT_DRAFT' || !task.postId) {
      throw new BadRequestException('Only content-draft tasks with a linked post can be scheduled.');
    }

    const scheduledAt = dto.scheduledAt ? new Date(dto.scheduledAt) : new Date();
    if (isNaN(scheduledAt.getTime())) {
      throw new BadRequestException('Invalid scheduled time.');
    }
    // A past date would publish straight away. Five minutes of slack covers slow clicks and clock drift.
    if (dto.scheduledAt && scheduledAt.getTime() < Date.now() - 5 * 60 * 1000) {
      throw new BadRequestException('This post is set for a date in the past. Pick a new date and time, then approve it.');
    }
    // Never let an unfinished AI draft go live.
    const current = await this.prisma.post.findUnique({ where: { id: task.postId }, select: { content: true } });
    const unfinished = findUnfinishedText(dto.content?.trim() || current?.content || '');
    if (unfinished) {
      throw new BadRequestException(`This post still has unfinished text: "${unfinished}". Replace or remove it, then approve.`);
    }

    const post = await this.prisma.post.update({
      where: { id: task.postId },
      data: {
        status: 'SCHEDULED',
        scheduledAt,
        archivedAt: null, // approving from an old tab brings the post back, so it is never scheduled while hidden
        ...(dto.content?.trim() ? { content: dto.content.trim() } : {}),
        ...(Array.isArray(dto.mediaUrls) ? { mediaUrls: dto.mediaUrls } : {}),
      },
      include: { socialAccount: true },
    });

    await this.prisma.campaignTask.update({
      where: { id: taskId },
      data: { status: 'APPROVED' },
    });

    this.logger.log(`Agent task ${taskId} approved → post ${post.id} scheduled for ${scheduledAt.toISOString()}`);
    return {
      taskId,
      postId: post.id,
      status: 'SCHEDULED',
      scheduledAt: scheduledAt.toISOString(),
      platform: post.socialAccount?.platform ?? null,
    };
  }

  /** Rejects a PROPOSED task. Non-destructive: the linked draft stays in the
   *  dashboard's Drafts view so the human can still salvage or edit it. */
  async rejectTask(workspaceId: string, taskId: string) {
    await this.assertWorkspace(workspaceId);

    const task = await this.prisma.campaignTask.findUnique({
      where: { id: taskId },
      include: { campaign: true },
    });
    if (!task || task.campaign.workspaceId !== workspaceId) {
      throw new NotFoundException('Task not found for this workspace.');
    }
    if (task.status !== 'PROPOSED') {
      throw new BadRequestException(`Task is already ${task.status} — only PROPOSED tasks can be rejected.`);
    }

    await this.prisma.campaignTask.update({
      where: { id: taskId },
      data: { status: 'REJECTED' },
    });
    this.logger.log(`Agent task ${taskId} rejected — linked draft left intact.`);
    return { taskId, status: 'REJECTED' };
  }

  // ── Autopilot: scheduled auto-runs ───────────────────────────────────

  /** Turn a campaign's scheduled auto-run on/off and set its cadence. */
  async setCampaignSchedule(
    workspaceId: string,
    campaignId: string,
    dto: { autoRunEnabled: boolean; autoRunCadence?: string },
  ) {
    await this.assertWorkspace(workspaceId);
    const campaign = await this.prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.workspaceId !== workspaceId) {
      throw new NotFoundException('Campaign not found for this workspace.');
    }
    let cadence: string | null = null;
    if (dto.autoRunEnabled) {
      const plan = await this.planGuard.getWorkspacePlan(workspaceId);
      if (getAutopilotCadences(plan).length === 0) {
        throw new ForbiddenException(
          `Autopilot (scheduled auto-runs) starts on the Growth plan. Your ${getPlanDisplayName(plan)} plan does not include it - upgrade to let campaigns run themselves.`,
        );
      }
      cadence = resolveAutopilotCadence(plan, dto.autoRunCadence);
      if (!cadence) {
        throw new ForbiddenException(
          `Daily Autopilot is available on Agency Pro and Enterprise. Your ${getPlanDisplayName(plan)} plan includes weekly Autopilot - choose Weekly, or upgrade for daily runs.`,
        );
      }
    }
    return this.prisma.campaign.update({
      where: { id: campaignId },
      data: {
        autoRunEnabled: !!dto.autoRunEnabled,
        autoRunCadence: dto.autoRunEnabled ? cadence : null,
      },
    });
  }

  /**
   * Autopilot cron — hourly, runs every campaign whose auto-run is due. Honors
   * the workspace kill switch (agentEnabled/agentPaused) and plan limits (the
   * AGENT_ACTION meter inside runCampaignCycle throws when a workspace is over
   * its cap; we catch it so one workspace never blocks the rest). Cadence is
   * enforced by lastAutoRunAt so a campaign runs at most once per window.
   */
  @Cron(CronExpression.EVERY_HOUR)
  async processScheduledCampaigns() {
    let campaigns: any[];
    try {
      campaigns = await this.prisma.campaign.findMany({
        where: { autoRunEnabled: true, workspace: { agentEnabled: true, agentPaused: false } },
        include: { workspace: { select: { id: true } } },
      });
    } catch {
      return; // columns not migrated yet — skip silently
    }
    if (campaigns.length === 0) return;

    const now = Date.now();
    for (const c of campaigns) {
      const windowMs = c.autoRunCadence === 'weekly' ? WEEKLY_WINDOW_MS : DAILY_WINDOW_MS;
      const last = c.lastAutoRunAt ? new Date(c.lastAutoRunAt).getTime() : 0;
      if (now - last < windowMs) continue; // not due yet

      // Defense in depth: skip if the workspace's plan no longer includes
      // Autopilot (e.g. downgraded after enabling it).
      try {
        const plan = await this.planGuard.getWorkspacePlan(c.workspaceId);
        const allowed = getAutopilotCadences(plan);
        if (allowed.length === 0) continue;
        // Plan allows Autopilot but not this cadence (a daily campaign on a
        // workspace now on Growth): keep it running, at the plan's own pace.
        if (!allowed.includes(c.autoRunCadence)) {
          const fallbackMs = allowed[0] === 'weekly' ? WEEKLY_WINDOW_MS : DAILY_WINDOW_MS;
          if (now - last < fallbackMs) continue;
        }
      } catch {
        continue;
      }

      try {
        await this.runCampaignCycle(c.workspaceId, c.id, 'scheduled');
        await this.prisma.campaign.update({ where: { id: c.id }, data: { lastAutoRunAt: new Date() } });
        this.logger.log(`Autopilot ran campaign ${c.id} (${c.autoRunCadence}).`);
      } catch (err: any) {
        // Over plan cap, paused mid-loop, or a model error — log and move on.
        // Still stamp lastAutoRunAt so we don't retry a capped workspace hourly.
        await this.prisma.campaign
          .update({ where: { id: c.id }, data: { lastAutoRunAt: new Date() } })
          .catch(() => {});
        this.logger.warn(`Autopilot skipped campaign ${c.id}: ${err.message}`);
      }
    }
  }

  // ── The orchestrator loop ────────────────────────────────────────────

  /**
   * Runs one shadow-mode reasoning cycle for a campaign: the model gets the
   * campaign brief, Brand Brain memory, and the Tool Registry, and works
   * toward a proposal. Every tool call is logged; the whole run is written
   * to AgentRun as an immutable audit record regardless of outcome. Nothing
   * in this path can publish or schedule — that boundary lives in the tools
   * themselves (see draft-post.tool.ts).
   */
  async runCampaignCycle(workspaceId: string, campaignId: string, trigger: string) {
    const workspace = await this.assertWorkspace(workspaceId);

    if (!workspace.agentEnabled) {
      throw new ForbiddenException('Agent is not enabled for this workspace.');
    }
    if (workspace.agentPaused) {
      throw new ForbiddenException('Agent is paused for this workspace.');
    }

    const campaign = await this.prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.workspaceId !== workspaceId) {
      throw new NotFoundException('Campaign not found for this workspace.');
    }

    // Meters + gates by plan (agentActionsPerMonth — 0 below Growth). Throws
    // ForbiddenException on cap/plan block, same pattern as every other AI
    // feature in this codebase.
    // Platform key: metered against the plan's monthly cap. Own Claude key: the
    // customer pays Anthropic directly, so the run is not counted - but the plan
    // must still include the agent and bring-your-own-key.
    const llm = await this.llm.resolve(workspaceId, this.anthropic);
    if (llm.source === 'platform') {
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const spent = await this.prisma.agentRun.aggregate({
        _sum: { costUsd: true },
        where: { createdAt: { gte: dayAgo }, NOT: { model: { contains: '(own key)' } } },
      });
      if ((spent._sum.costUsd || 0) >= DAILY_BUDGET_USD) {
        this.logger.error(`Daily agent budget reached ($${DAILY_BUDGET_USD}). Platform-key run blocked.`);
        throw new ForbiddenException(
          'The AI agent is at capacity for today. Please try again tomorrow, or connect your own Claude key in Settings > Integrations.',
        );
      }
      await this.aiUsage.checkAndIncrement(workspaceId, 'AGENT_ACTION');
    } else {
      await this.llm.assertOwnKeyAllowed(workspaceId);
    }

    // Semantic retrieval: pull the memories most relevant to THIS campaign
    // (falls back to recent memory when embeddings aren't configured).
    const memories = await this.brandBrain.getRelevantMemories(
      workspaceId,
      `${campaign.goal}\n${campaign.brief}`,
    );

    const system = this.buildSystemPrompt(campaign, memories);
    const toolDefs = this.toolRegistry.getAnthropicToolDefs();

    const messages: Anthropic.MessageParam[] = [
      {
        role: 'user',
        content: `Campaign goal: ${campaign.goal}\n\nBrief: ${campaign.brief}\n\nPlatforms: ${campaign.platforms.join(', ')}`,
      },
    ];

    const toolCallLog: Array<{ tool: string; input: any; error?: string }> = [];
    let tokensIn = 0;
    let tokensOut = 0;
    let outcome: 'SUCCESS' | 'FAILED' | 'NEEDS_APPROVAL' = 'SUCCESS';
    let summary = '';

    try {
      for (let turn = 0; turn < MAX_TURNS; turn++) {
        if (this.estimateCostUsd(tokensIn, tokensOut) >= RUN_BUDGET_USD) {
          outcome = 'NEEDS_APPROVAL';
          summary = summary || 'Run stopped early: it reached the per-run usage budget. Any drafts already created are saved in Scheduler > Drafts. Run it again to continue.';
          break;
        }
        const response = await llm.client.messages.create({
          model: MODEL,
          max_tokens: 8192,
          ...({ output_config: { effort: AGENT_EFFORT } } as any),
          system,
          tools: toolDefs as any,
          messages,
        });

        tokensIn += response.usage?.input_tokens || 0;
        tokensOut += response.usage?.output_tokens || 0;
        if (response.stop_reason === 'max_tokens') {
          this.logger.warn(`Agent turn ${turn + 1} stopped at max_tokens (output so far: ${tokensOut})`);
        }

        const toolUseBlocks = response.content.filter(
          (b): b is Anthropic.ToolUseBlock => b.type === 'tool_use',
        );

        if (toolUseBlocks.length === 0) {
          const textBlock = response.content.find(
            (b): b is Anthropic.TextBlock => b.type === 'text',
          );
          summary = textBlock?.text || '';
          if (!summary) {
            outcome = 'FAILED';
            summary = 'The agent stopped without drafting any posts or writing a summary (it may have run out of output space). Nothing was created. Run it again, or shorten the brief.';
          }
          break;
        }

        messages.push({ role: 'assistant', content: response.content as any });

        const toolResults: Anthropic.ToolResultBlockParam[] = [];
        for (const block of toolUseBlocks) {
          try {
            const result = await this.toolRegistry.execute(block.name, workspaceId, block.input, {
              campaignId,
            });
            toolCallLog.push({ tool: block.name, input: block.input });
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: JSON.stringify(result),
            });
          } catch (err: any) {
            toolCallLog.push({ tool: block.name, input: block.input, error: err.message });
            toolResults.push({
              type: 'tool_result',
              tool_use_id: block.id,
              content: `Error: ${err.message}`,
              is_error: true,
            });
          }
        }
        messages.push({ role: 'user', content: toolResults });

        if (turn === MAX_TURNS - 1) {
          outcome = 'NEEDS_APPROVAL';
          summary = summary || 'Run reached the turn limit before finishing — review tool calls and continue manually.';
        }
      }
    } catch (err: any) {
      outcome = 'FAILED';
      summary = llm.source === 'workspace'
        ? `Agent run failed on your connected Claude key: ${err.message}. Check the key in Settings > Integrations.`
        : `Agent run failed: ${err.message}`;
      this.logger.error(summary, err.stack);
    }

    return this.prisma.agentRun.create({
      data: {
        workspaceId,
        campaignId,
        trigger,
        model: llm.source === 'workspace' ? `${MODEL} (own key)` : MODEL,
        toolCalls: toolCallLog as any,
        tokensIn,
        tokensOut,
        costUsd: this.estimateCostUsd(tokensIn, tokensOut),
        outcome,
        summary: summary ? summary.slice(0, 2000) : null,
      },
    });
  }

  // ── Helpers ──────────────────────────────────────────────────────────

  private async assertWorkspace(workspaceId: string) {
    const workspace = await this.prisma.workspace.findUnique({ where: { id: workspaceId } });
    if (!workspace) {
      throw new NotFoundException('Workspace not found.');
    }
    return workspace;
  }

  private buildSystemPrompt(campaign: { goal: string; brief: string }, memories: Array<{ kind: string; content: string }>) {
    const memoryBlock = memories.length
      ? memories.map((m) => `[${m.kind}] ${m.content}`).join('\n')
      : '(no saved brand memory yet)';

    return [
      'You are the eWork Social AI campaign agent, running in SHADOW MODE.',
      'You cannot publish or schedule anything - there is no tool that does that.',
      'Your only mutating tool is draft_post, which creates a DRAFT awaiting human review.',
      'Read-only context tools:',
      '- get_analytics, search_inbox, list_social_accounts: performance, audience, and accounts.',
      '- search_assets: find an existing on-brand image/video in the Creative Hub; put its url in',
      '  draft_post.mediaUrls instead of inventing a media reference.',
      '- get_client_context: if the campaign targets a specific client, look up their CRM stage,',
      '  notes, and recent posts, and tailor the tone to where the relationship stands (e.g. reassure',
      '  an At Risk client, celebrate a Won one). Pass no arguments to list clients first if unsure.',
      'generate_image (costs a credit): create a NEW on-brand image only when search_assets finds',
      '  nothing suitable and the post needs a visual. Use at most once or twice per run; put the',
      '  returned url in draft_post.mediaUrls.',
      'draft_post requires a real socialAccountId. If you do not already know the id for a',
      'platform, call list_social_accounts first - never guess an id, and never give up and',
      'just describe a post in your summary instead of calling draft_post.',
      '',
      `Current date and time (UTC): ${new Date().toISOString()} (${new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' })}).`,
      'Every suggestedScheduleAt must be in the future. Unless the brief gives dates, start within the',
      'next 7 days, and make any weekday named in a post match its scheduled date.',
      'Never invent prices, opening hours, offer contents or addresses. If the brief does not give a',
      'detail, word the post so it is not needed, and list what to confirm in your summary.',
      '',
      'PLAN A SERIES, NOT ONE POST. Unless the brief clearly asks for a single post, propose a short',
      'multi-day content series (typically 3-7 posts) that builds toward the goal: vary the angle',
      '(hook, value, proof, CTA), and for each post set suggestedScheduleAt to spread them across',
      'sensible days/times. Call draft_post once per post. If the brief spans multiple platforms,',
      'adapt each post to the platform and call draft_post per platform (skip platforms with no',
      'connected account and say so).',
      'Ground proposals in get_analytics, search_inbox, and (when a client is named) get_client_context',
      'before drafting. Prefer attaching a real asset via search_assets over generating a new one.',
      'When you are done, write a short plain-language summary of the series you proposed and why.',
      '',
      'Brand Brain (workspace memory):',
      memoryBlock,
    ].join('\n');
  }

  // Sonnet list pricing as of this build; update if Anthropic's pricing changes.
  private estimateCostUsd(tokensIn: number, tokensOut: number): number {
    const inputCostPerM = 2; // Sonnet 5.5 list price per million tokens
    const outputCostPerM = 10;
    return (tokensIn / 1_000_000) * inputCostPerM + (tokensOut / 1_000_000) * outputCostPerM;
  }
}
