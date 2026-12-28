import { buildIdeaPrompt, parseIdeaOptions } from './idea-prompt';
import type { IdeaBusiness } from './idea-prompt';
import { Injectable, ForbiddenException, BadRequestException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { AiUsageService } from './ai-usage.service';
import { PlanGuardService } from '../common/plan-guard.service';
import { getPlanLimits } from '../common/plan-limits';
import Anthropic from '@anthropic-ai/sdk';

/** Languages the caption writer accepts. Anything else falls back to English (also keeps free text out of the prompt). */
export const AI_LANGUAGES = [
  'English', 'Portuguese (Brazil)', 'Spanish (Latin America)', 'Spanish (Mexico)', 'Spanish (Colombia)', 'French',
] as const;
function pickLanguage(l?: string): string {
  return (AI_LANGUAGES as readonly string[]).includes(String(l)) ? String(l) : 'English';
}
function languageRules(lang: string): string {
  return `\nLanguage: write every caption entirely in ${lang}, the way a native speaker of that market writes. Do not translate word for word, do not use English marketing jargon where a natural local word exists, and do not mix languages.`;
}

@Injectable()
export class AiService {
  private anthropic: Anthropic;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private planGuard: PlanGuardService,
    private aiUsage: AiUsageService,
  ) {
    this.anthropic = new Anthropic({
      apiKey: this.config.get<string>('ANTHROPIC_API_KEY'),
    });
  }

  async generateCaptions(
    workspaceId: string,
    topic: string,
    platform: string,
    tone: string,
    clientName?: string,
    language?: string,
  ): Promise<{ captions: string[] }> {
    await this.aiUsage.checkAndIncrement(workspaceId, 'CAPTION');
    const lang = pickLanguage(language);

    const platformLimits: Record<string, number> = {
      TWITTER: 280, INSTAGRAM: 2200, FACEBOOK: 63206,
      LINKEDIN: 3000, TIKTOK: 2200, YOUTUBE: 5000, BLUESKY: 300,
    };

    const charLimit = platformLimits[platform] || 2200;

    const prompt = `You are a social media expert for digital agencies and small businesses.

Generate 3 different ${platform} captions for the following topic:
Topic: "${topic}"
${clientName ? `Brand/Client: ${clientName}` : ''}
Tone: ${tone}
Platform: ${platform}
Character limit: ${charLimit}${languageRules(lang)}

Requirements:
- Each caption must be under ${charLimit} characters
- Make them engaging and suited to the audience and local market implied by the topic and the language. Do not assume a region the topic does not mention
- Include relevant emojis
- Include a call to action
- For Instagram/TikTok: include 5-8 relevant hashtags at the end, in the caption's language and relevant to its local market, with no year numbers unless the topic gives one
- For LinkedIn: keep it professional, no hashtag spam
- For Twitter/Bluesky: keep it punchy and concise
- Number each caption as 1., 2., 3.
- Separate each caption with ---

Return ONLY the 3 captions, nothing else.`;

    try {
      const message = await this.anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 1000,
        messages: [{ role: 'user', content: prompt }],
      });

      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      const captions = text
        .split('---')
        .map(c => c.replace(/^\d+\.\s*/, '').trim())
        .filter(c => c.length > 0)
        .slice(0, 3);

      return { captions };
    } catch (err: any) {
      throw new BadRequestException('AI caption generation failed: ' + err.message);
    }
  }

  /**
   * Mobile "Give us an idea": three post options from one sentence, written in the business's saved voice.
   * Metered as IDEA_POST (generous on the free trial, then by plan).
   */
  async generateFromIdea(
    workspaceId: string,
    input: {
      idea: string;
      platform: string;
      business: IdeaBusiness;
      image?: { mediaType: string; data: string };
      hint?: string;
      photoKind?: string;
    },
  ): Promise<{ options: string[] }> {
    await this.aiUsage.checkAndIncrement(workspaceId, 'IDEA_POST');

    const prompt = buildIdeaPrompt({ ...input, hasPhoto: !!input.image });
    // With a photo, Claude gets the picture first and the instructions after it.
    const content: any = input.image
      ? [
          { type: 'image', source: { type: 'base64', media_type: input.image.mediaType, data: input.image.data } },
          { type: 'text', text: prompt },
        ]
      : prompt;

    try {
      const message = await this.anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 1200,
        messages: [{ role: 'user', content }],
      });
      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      const options = parseIdeaOptions(text, input.platform);
      if (options.length === 0) {
        throw new BadRequestException('We could not write that one. Try describing your idea a little differently.');
      }
      return { options };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      throw new BadRequestException('Writing your post failed. Please try again.');
    }
  }

  /** Videos posted from the app this month and the plan's allowance. */
  videoUsage(workspaceId: string) {
    return this.aiUsage.getVideoUsage(workspaceId);
  }

  /** Uses one video from the monthly allowance. Throws when the plan has none left. */
  consumeVideo(workspaceId: string) {
    return this.aiUsage.checkAndIncrement(workspaceId, 'VIDEO_UPLOAD');
  }

  /** AI writes used and left this month for "Give us an idea". */
  ideaUsage(workspaceId: string) {
    return this.aiUsage.getIdeaUsage(workspaceId);
  }

  async generateHashtags(
    workspaceId: string,
    content: string,
    platform: string,
  ): Promise<{ hashtags: string[] }> {
    const plan = await this.planGuard.getWorkspacePlan(workspaceId);
    const limits = getPlanLimits(plan);

    if (!limits.aiHashtagsEnabled) {
      throw new ForbiddenException('Hashtag AI is available on Growth plan and above.');
    }

    await this.aiUsage.checkAndIncrement(workspaceId, 'HASHTAG');

    const prompt = `Generate 10-15 highly relevant hashtags for this ${platform} post. Write the hashtags in the same language as the post.

Post content: "${content}"

Requirements:
- Mix of popular and niche hashtags
- Match the post's local market; only use region-specific hashtags if the post itself points to that region
- Do not include year numbers
- Return ONLY the hashtags, one per line, starting with #
- No explanations, just hashtags`;

    try {
      const message = await this.anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 300,
        messages: [{ role: 'user', content: prompt }],
      });

      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      const hashtags = text
        .split('\n')
        .map(h => h.trim())
        .filter(h => h.startsWith('#'))
        .slice(0, 15);

      return { hashtags };
    } catch (err: any) {
      throw new BadRequestException('Hashtag generation failed: ' + err.message);
    }
  }

  async rewritePost(
    workspaceId: string,
    content: string,
    instruction: string,
    platform: string,
  ): Promise<{ rewritten: string }> {
    const plan = await this.planGuard.getWorkspacePlan(workspaceId);
    const limits = getPlanLimits(plan);

    if (!limits.aiRewriteEnabled) {
      throw new ForbiddenException('Post rewriting is available on Growth plan and above.');
    }

    await this.aiUsage.checkAndIncrement(workspaceId, 'REWRITE');

    const prompt = `Rewrite this ${platform} post with the following instruction: "${instruction}"

Original post:
"${content}"

Requirements:
- Keep it suitable for ${platform}
- Keep the post in its original language unless the instruction says otherwise
- Maintain the core message
- Return ONLY the rewritten post, nothing else`;

    try {
      const message = await this.anthropic.messages.create({
        model: 'claude-haiku-4-5',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      });

      const rewritten = message.content[0].type === 'text' ? message.content[0].text.trim() : content;
      return { rewritten };
    } catch (err: any) {
      throw new BadRequestException('Post rewrite failed: ' + err.message);
    }
  }

  async getCrmInsights(workspaceId: string): Promise<{ insights: string[] }> {
    const plan = await this.planGuard.getWorkspacePlan(workspaceId);
    const limits = getPlanLimits(plan);

    if (!limits.aiCrmInsightsEnabled) {
      throw new ForbiddenException('AI CRM Insights are available on Growth plan and above.');
    }

    await this.aiUsage.checkAndIncrement(workspaceId, 'CRM_INSIGHT');

    const [clients, posts] = await Promise.all([
      this.prisma.client.findMany({
        where: { workspaceId },
        include: { tasks: true, notes: true, posts: true },
      }),
      this.prisma.post.findMany({
        where: { workspaceId },
        orderBy: { createdAt: 'desc' },
        take: 50,
      }),
    ]);

    const summary = {
      totalClients: clients.length,
      byStage: clients.reduce((acc: any, c) => {
        acc[c.stage] = (acc[c.stage] || 0) + 1;
        return acc;
      }, {}),
      clientsWithNoRecentPosts: clients.filter(c =>
        !c.posts.some(p => new Date(p.createdAt) > new Date(Date.now() - 14 * 24 * 60 * 60 * 1000))
      ).map(c => c.name),
      failedPosts: posts.filter(p => p.status === 'FAILED').length,
      publishedPosts: posts.filter(p => p.status === 'PUBLISHED').length,
    };

    const prompt = `You are a business intelligence analyst for a digital marketing agency.

Analyze this CRM data and provide 3-5 specific, actionable insights:

Data:
${JSON.stringify(summary, null, 2)}

Requirements:
- Each insight should be 1-2 sentences
- Be specific and actionable
- Flag any churn risks
- Suggest follow-up actions
- Number each insight as 1., 2., etc.
- Return ONLY the numbered insights, nothing else`;

    try {
      const message = await this.anthropic.messages.create({
        model: 'claude-sonnet-5-5',
        max_tokens: 500,
        messages: [{ role: 'user', content: prompt }],
      });

      const text = message.content[0].type === 'text' ? message.content[0].text : '';
      const insights = text
        .split('\n')
        .filter(line => line.match(/^\d+\./))
        .map(line => line.replace(/^\d+\.\s*/, '').trim())
        .filter(i => i.length > 0);

      return { insights };
    } catch (err: any) {
      throw new BadRequestException('CRM insights failed: ' + err.message);
    }
  }
}
