import {
  Controller, Get, Post, Delete,
  Query, Param, Body, UseGuards,
  Req, Res,
} from '@nestjs/common';
import { SocialService } from './social.service';
import { buildOAuthReturnUrl } from './oauth-state.util';
import { PrismaService } from '../prisma/prisma.service';
import { ManagerRoleGuard, WriterRoleGuard } from '../common/role.guards';
import * as NestCommon from '@nestjs/common';
import { JwtGuard } from '../auth/jwt.guard';
import { WorkspaceMemberGuard } from '../common/workspace-member.guard';
import type { Response } from 'express';

@Controller('social')
export class SocialController {
  constructor(
    private socialService: SocialService,
    private prisma: PrismaService,
  ) {}

  @Get('facebook/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getFacebookAuthUrl(
    @Query('workspaceId') workspaceId: string,
    @Req() req: any, @Query('client') client?: string,
  ) {
    return this.socialService.getFacebookAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('facebook/callback')
  async facebookCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';

    if (error || !code || !state) {
      console.log('Facebook callback aborted — error:', error, 'code present:', !!code, 'state present:', !!state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    }

    try {
      await this.socialService.handleFacebookCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err: any) {
      console.error('OAuth error:', err);
      const errorCode = err?.message === 'no_pages_found' ? 'no_pages' : 'failed';
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=${errorCode}`));
    }
  }

  @Get('accounts')
  @UseGuards(JwtGuard, WorkspaceMemberGuard)
  getAccounts(@Query('workspaceId') workspaceId: string) {
    return this.socialService.getAccounts(workspaceId);
  }

  // Re-subscribe connected Meta accounts to their webhook fields (feed, messages,
  // comments) — fixes pages connected before a scope was approved.
  @Post('resync-webhooks')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  resyncWebhooks(@Body() body: { workspaceId: string }) {
    return this.socialService.resyncWebhooks(body.workspaceId);
  }

  @Delete('accounts/:id')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  disconnectAccount(
    @Param('id') id: string,
    @Body() body: { workspaceId: string },
  ) {
    return this.socialService.disconnectAccount(id, body.workspaceId);
  }

  @Get('linkedin/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getLinkedInAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getLinkedInAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('linkedin/callback')
  async linkedInCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    try {
      await this.socialService.handleLinkedInCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err) {
      console.error('LinkedIn OAuth error:', err);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=failed`));
    }
  }

  // ─── LinkedIn Community Management API (Company Pages — second OAuth app) ────

  @Get('linkedin-org/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getLinkedInOrgAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getLinkedInOrgAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('linkedin-org/callback')
  async linkedInOrgCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    try {
      await this.socialService.handleLinkedInOrgCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err: any) {
      console.error('LinkedIn Org OAuth error:', err?.message);
      const errorCode = err?.message?.includes('no_pages_found') ? 'no_pages' : 'failed';
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=${errorCode}`));
    }
  }

  @Post('publish/:postId')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, WriterRoleGuard)
  async publishPost(
    @Param('postId') postId: string,
    @Body() body: { platform: string; workspaceId: string },
  ) {
    // The post must belong to the workspace the caller was verified for, and must be
    // in a state that can be published: never past client approval, never twice.
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      select: { workspaceId: true, status: true },
    });
    if (!post || post.workspaceId !== body.workspaceId) {
      throw new NestCommon.NotFoundException('Post not found');
    }
    if (post.status === 'PENDING_APPROVAL') {
      throw new NestCommon.BadRequestException('This post is waiting for client approval and cannot be published yet.');
    }
    if (post.status === 'PUBLISHED') {
      throw new NestCommon.BadRequestException('This post is already published.');
    }
    if (body.platform === 'INSTAGRAM') return this.socialService.publishToInstagram(postId);
    if (body.platform === 'LINKEDIN') return this.socialService.publishToLinkedIn(postId);
    if (body.platform === 'TIKTOK') return this.socialService.publishToTikTok(postId);
    if (body.platform === 'YOUTUBE') return this.socialService.publishToYouTube(postId);
    if (body.platform === 'GOOGLE_BUSINESS') return this.socialService.publishToGoogleBusiness(postId);
    if (body.platform === 'BLUESKY') return this.socialService.publishToBluesky(postId);
    if (body.platform === 'THREADS') return this.socialService.publishToThreads(postId);
    return this.socialService.publishToFacebook(postId);
  }

  @Post('bluesky/connect')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  connectBluesky(@Body() body: { workspaceId: string; identifier: string; appPassword: string }) {
    return this.socialService.connectBluesky(body.workspaceId, body.identifier, body.appPassword);
  }

  // Temporary: manually set a Threads access token generated from Meta Developer Console
  @Post('threads/manual-token')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  setThreadsToken(@Body() body: { workspaceId: string; accessToken: string }) {
    return this.socialService.setThreadsTokenManually(body.workspaceId, body.accessToken);
  }


  @Get('youtube/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getYouTubeAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getYouTubeAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('youtube/callback')
  async youtubeCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    try {
      await this.socialService.handleYouTubeCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err) {
      console.error('YouTube OAuth error:', err);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=failed`));
    }
  }

  @Get('gbp/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getGbpAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getGbpAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('gbp/pending')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  listGbpPending(@Query('workspaceId') workspaceId: string) {
    return this.socialService.listGbpPending(workspaceId);
  }

  @Post('gbp/confirm')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  confirmGbp(@Body() body: { workspaceId: string; accountIds: string[] }) {
    return this.socialService.confirmGbpLocations(body.workspaceId, body.accountIds);
  }

  @Get('gbp/callback')
  async gbpCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    try {
      const result = await this.socialService.handleGbpCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, result.pending > 0 ? `gbp=pick` : `success=connected`));
    } catch (err) {
      console.error('Google Business OAuth error:', err);
      const msg = String((err as any)?.message || '');
      const code = msg.includes('no_locations') ? 'no_locations' : msg.includes('gbp_api_error') ? 'gbp_error' : 'failed';
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=${code}`));
    }
  }

  @Get('tiktok/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getTikTokAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getTikTokAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('threads/auth-url')
  @UseGuards(JwtGuard, WorkspaceMemberGuard, ManagerRoleGuard)
  getThreadsAuthUrl(@Query('workspaceId') workspaceId: string, @Req() req: any, @Query('client') client?: string) {
    return this.socialService.getThreadsAuthUrl(workspaceId, req.user.sub, client === 'app' ? 'app' : undefined);
  }

  @Get('threads/callback')
  async threadsCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Query('error_reason') errorReason: string,
    @Query('error_description') errorDescription: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) {
      console.error('Threads OAuth denied by Meta:', { error, errorReason, errorDescription });
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    }
    console.log('Threads callback received — code present:', !!code, 'state present:', !!state);
    try {
      await this.socialService.handleThreadsCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err: any) {
      console.error('Threads OAuth token exchange error:', err?.message, err?.response?.data ?? '');
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=failed`));
    }
  }

  @Get('tiktok/callback')
  async tiktokCallback(
    @Query('code') code: string,
    @Query('state') state: string,
    @Query('error') error: string,
    @Res() res: Response,
  ) {
    const frontendUrl = process.env.FRONTEND_URL || 'http://localhost:3000';
    if (error) return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=cancelled`));
    try {
      await this.socialService.handleTikTokCallback(code, state);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `success=connected`));
    } catch (err) {
      console.error('TikTok OAuth error:', err);
      return res.redirect(buildOAuthReturnUrl(state, frontendUrl, `error=failed`));
    }
  }

  @Post('facebook/data-deletion')
  async facebookDataDeletion(@Body() body: any, @Res() res: Response) {
    const confirmationCode = `del_${Date.now()}`;
    return res.json({
      url: `https://app.eworksocial.com/privacy?deletion=${confirmationCode}`,
      confirmation_code: confirmationCode,
    });
  }
}
