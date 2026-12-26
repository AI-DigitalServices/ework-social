import { Injectable, BadRequestException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import axios from 'axios';
import { BskyAgent, RichText } from '@atproto/api';
import { createCipheriv, createDecipheriv, randomBytes } from 'crypto';
import { PostHogService } from '../analytics/posthog.service';

import { signOAuthState, verifyOAuthState } from './oauth-state.util';
import {
  buildGbpPostPayload,
  gbpLocationPath,
  isGbpEnabled,
  isGbpLocationPath,
  GBP_MAX_LOCATIONS_PER_CONNECT,
} from './google-business.util';

@Injectable()
export class SocialService {
  private readonly logger = new Logger(SocialService.name);

  /** Cache of the LinkedIn API version we've confirmed is active (LinkedIn
   *  expires versions ~yearly). Resolved lazily on first successful publish. */
  private linkedInApiVersion: string | null = null;

  constructor(
    private config: ConfigService,
    private prisma: PrismaService,
    private posthog: PostHogService,
  ) {}

  /**
   * Dev-only debug logging. These statements dump raw Graph API responses that
   * contain page access tokens and PII, so they must never run in production.
   */
  private dbg(...args: any[]): void {
    if (process.env.NODE_ENV !== 'production') {
      // eslint-disable-next-line no-console
      console.log(...args);
    }
  }

  // Encrypt token before saving to database
  private encryptToken(token: string): string {
    const key = Buffer.from(this.config.get<string>('ENCRYPTION_KEY')!, 'hex');
    const iv = randomBytes(16);
    const cipher = createCipheriv('aes-256-cbc', key, iv);
    const encrypted = cipher.update(token, 'utf8', 'hex') + cipher.final('hex');
    return iv.toString('hex') + ':' + encrypted;
  }

  // Decrypt token after reading from database
  private decryptToken(encryptedToken: string): string {
    try {
      const [ivHex, encrypted] = encryptedToken.split(':');
      if (!ivHex || !encrypted) return encryptedToken; // return as-is if not encrypted format
      const key = Buffer.from(this.config.get<string>('ENCRYPTION_KEY')!, 'hex');
      const iv = Buffer.from(ivHex, 'hex');
      const decipher = createDecipheriv('aes-256-cbc', key, iv);
      return decipher.update(encrypted, 'hex', 'utf8') + decipher.final('utf8');
    } catch {
      // If decryption fails, return original (handles legacy unencrypted tokens)
      return encryptedToken;
    }
  }

  getFacebookAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const appId = this.config.get('META_APP_ID');
    const redirectUri = this.config.get('META_REDIRECT_URI');
    const state = signOAuthState('facebook', workspaceId, userId, undefined, client);

    const scopes = [
      'public_profile',
      'pages_show_list',
      'pages_read_engagement',
      'pages_manage_posts',
      'pages_manage_metadata',   // required for messages webhook subscription
      'instagram_basic',
      'instagram_content_publish',
      // ⚠️ DO NOT re-add 'instagram_manage_comments' until Meta grants Advanced
      // Access for it. Requesting an unapproved scope makes Facebook degrade or
      // decline the WHOLE permission set, producing tokens without
      // instagram_content_publish — which breaks publishing entirely
      // ("Media ID is not available"). See commit 1217034.
      'instagram_manage_messages',
      // Advanced Access GRANTED by Meta 2026-08-24 for all three below (App
      // Review submission approved — pages_read_user_content, pages_manage_engagement,
      // pages_messaging). Safe to request on production now.
      'pages_manage_engagement',
      'pages_messaging',
      'pages_read_user_content',
      'business_management',
    ].join(',');

    return {
      url: `https://www.facebook.com/v19.0/dialog/oauth?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes}&state=${state}&response_type=code`,
    };
  }

  async handleFacebookCallback(code: string, state: string) {
    const appId = this.config.get('META_APP_ID');
    const appSecret = this.config.get('META_APP_SECRET');
    const redirectUri = this.config.get('META_REDIRECT_URI');

    this.dbg('--- handleFacebookCallback ---');
    this.dbg('appId:', appId);
    this.dbg('redirectUri:', redirectUri);
    this.dbg('code length:', code?.length);

    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('facebook', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
      this.dbg('workspaceId:', workspaceId);
      this.dbg('userId:', userId);
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    // Step 1: Exchange code for short-lived token
    this.dbg('Step 1: Exchanging code for token...');
    let shortLivedToken: string;
    try {
      const tokenRes = await axios.get('https://graph.facebook.com/v19.0/oauth/access_token', {
        params: { client_id: appId, client_secret: appSecret, redirect_uri: redirectUri, code },
      });
      shortLivedToken = tokenRes.data.access_token;
      this.dbg('Short-lived token received:', !!shortLivedToken);
    } catch (err: any) {
      console.error('Token exchange error:', err?.response?.data || err?.message);
      throw new BadRequestException('Token exchange failed: ' + JSON.stringify(err?.response?.data));
    }

    // Step 2: Exchange for long-lived token
    this.dbg('Step 2: Getting long-lived token...');
    let longLivedToken: string;
    try {
      const longLivedRes = await axios.get('https://graph.facebook.com/v19.0/oauth/access_token', {
        params: { grant_type: 'fb_exchange_token', client_id: appId, client_secret: appSecret, fb_exchange_token: shortLivedToken },
      });
      longLivedToken = longLivedRes.data.access_token;
      this.dbg('Long-lived token received:', !!longLivedToken);
    } catch (err: any) {
      console.error('Long-lived token error:', err?.response?.data || err?.message);
      throw new BadRequestException('Long-lived token failed');
    }

    // Log which permissions Facebook ACTUALLY granted. Requesting an unapproved
    // scope can cause Facebook to silently withhold others (e.g. dropping
    // instagram_content_publish breaks publishing) — this makes that visible
    // immediately instead of surfacing later as a confusing publish failure.
    try {
      const permsRes = await axios.get('https://graph.facebook.com/v19.0/me/permissions', {
        params: { access_token: longLivedToken },
      });
      const granted = (permsRes.data?.data || [])
        .filter((p: any) => p.status === 'granted')
        .map((p: any) => p.permission);
      const declined = (permsRes.data?.data || [])
        .filter((p: any) => p.status !== 'granted')
        .map((p: any) => p.permission);
      this.logger.log(`Meta permissions GRANTED: ${granted.join(', ') || 'none'}`);
      if (declined.length) this.logger.warn(`Meta permissions DECLINED: ${declined.join(', ')}`);
      if (!granted.includes('instagram_content_publish')) {
        this.logger.error('instagram_content_publish NOT granted — Instagram publishing will fail');
      }
    } catch {
      // diagnostic only — never block the connection flow
    }

    // Step 3: Get Facebook Pages
    this.dbg('Step 3: Getting Facebook pages...');
    let pages: any[] = [];
    try {
      const pagesRes = await axios.get('https://graph.facebook.com/v19.0/me/accounts', {
        params: { access_token: longLivedToken, fields: 'id,name,category,tasks,access_token' },
      });
      pages = pagesRes.data.data || [];
      this.dbg('Pages found:', pages.length);
      this.dbg('Pages raw response:', JSON.stringify(pagesRes.data));

      // Fallback: try Business Management API if me/accounts returns empty
      if (pages.length === 0) {
        this.dbg('me/accounts empty — trying Business Management API...');
        try {
          const bizRes = await axios.get('https://graph.facebook.com/v19.0/me/businesses', {
            params: { access_token: longLivedToken, fields: 'id,name,owned_pages{id,name,access_token,category}' },
          });
          this.dbg('Businesses response:', JSON.stringify(bizRes.data));
          const businesses = bizRes.data.data || [];
          for (const biz of businesses) {
            const bizPages = biz.owned_pages?.data || [];
            pages = [...pages, ...bizPages];
          }
          this.dbg('Pages from Business API:', pages.length);
        } catch (bizErr: any) {
          this.dbg('Business API error:', JSON.stringify(bizErr?.response?.data));
        }
      }

      // Debug: check what the token can actually access
      try {
        const debugRes = await axios.get('https://graph.facebook.com/v19.0/me', {
          params: { fields: 'id,name,accounts', access_token: longLivedToken },
        });
        this.dbg('ME response:', JSON.stringify(debugRes.data));
        
        // Try direct accounts call with different fields
        const acctRes = await axios.get('https://graph.facebook.com/v19.0/me/accounts', {
          params: { 
            fields: 'id,name,access_token,category',
            access_token: longLivedToken,
            limit: 100,
          },
        });
        this.dbg('Accounts with fields:', JSON.stringify(acctRes.data));
      } catch (dbgErr: any) {
        this.dbg('Debug error:', JSON.stringify(dbgErr?.response?.data));
      }
    } catch (err: any) {
      console.error('Pages fetch error:', err?.response?.data || err?.message);
      throw new BadRequestException('Failed to fetch pages');
    }

    const connectedAccounts: any[] = [];

    for (const page of pages) {
      this.dbg('Processing page:', page.name, page.id, 'has_token:', !!page.access_token);

      if (!page.access_token) {
        console.warn(`Skipping page ${page.name} — no access_token returned by Facebook API`);
        continue;
      }

      // Reactivate inactive record first (can't delete — Posts may be linked via foreign key)
      await this.prisma.socialAccount.updateMany({
        where: { workspaceId, platform: 'FACEBOOK', accountId: page.id, isActive: false },
        data: { isActive: true },
      });
      const fbAccount = await this.prisma.socialAccount.upsert({
        where: { workspaceId_platform_accountId: { workspaceId, platform: 'FACEBOOK', accountId: page.id } },
        update: { accountName: page.name, accessToken: this.encryptToken(page.access_token), isActive: true },
        create: { workspaceId, platform: 'FACEBOOK', accountId: page.id, accountName: page.name, accessToken: this.encryptToken(page.access_token), isActive: true },
      });
      this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'FACEBOOK' });
      connectedAccounts.push(fbAccount);
      this.dbg('Facebook page saved:', fbAccount.id);

      // Page-level webhook subscription — split into separate calls so an
      // ungranted field (messages, pending pages_messaging) doesn't block
      // an already-approved one (feed, via pages_read_engagement)
      try {
        const feedSubRes = await axios.post(
          `https://graph.facebook.com/v19.0/${page.id}/subscribed_apps`,
          null,
          { params: { subscribed_fields: 'feed', access_token: page.access_token } }
        );
        this.dbg('Facebook page FEED webhook subscription result:', JSON.stringify(feedSubRes.data));
      } catch (subErr: any) {
        console.error('Facebook page FEED webhook subscription failed:', subErr?.response?.data || subErr?.message);
      }

      try {
        const msgSubRes = await axios.post(
          `https://graph.facebook.com/v19.0/${page.id}/subscribed_apps`,
          null,
          { params: { subscribed_fields: 'messages', access_token: page.access_token } }
        );
        this.dbg('Facebook page MESSAGES webhook subscription result:', JSON.stringify(msgSubRes.data));
      } catch (subErr: any) {
        console.error('Facebook page MESSAGES webhook subscription failed:', subErr?.response?.data || subErr?.message);
      }

      // Check for Instagram
      try {
        const igRes = await axios.get(`https://graph.facebook.com/v19.0/${page.id}`, {
          params: { fields: 'instagram_business_account', access_token: page.access_token },
        });

        if (igRes.data.instagram_business_account) {
          const igId = igRes.data.instagram_business_account.id;
          const igDetailsRes = await axios.get(`https://graph.facebook.com/v19.0/${igId}`, {
            params: { fields: 'id,name,username,profile_picture_url', access_token: page.access_token },
          });
          const igDetails = igDetailsRes.data;
          this.dbg('Instagram found:', igDetails.username || igDetails.name);

          const igAccount = await this.prisma.socialAccount.upsert({
            where: { workspaceId_platform_accountId: { workspaceId, platform: 'INSTAGRAM', accountId: igId } },
            update: { accountName: igDetails.username || igDetails.name, accessToken: this.encryptToken(page.access_token), isActive: true },
            create: { workspaceId, platform: 'INSTAGRAM', accountId: igId, accountName: igDetails.username || igDetails.name, accessToken: this.encryptToken(page.access_token), isActive: true },
          });
          this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'INSTAGRAM' });
          connectedAccounts.push(igAccount);
          this.dbg('Instagram saved:', igAccount.id);

          // Account-level webhook subscription — required per Meta docs for comments+messages
          // Must be called after connect with the page access token
          try {
            const subRes = await axios.post(
              `https://graph.facebook.com/v19.0/${igId}/subscribed_apps`,
              null,
              { params: { subscribed_fields: 'comments,messages', access_token: page.access_token } }
            );
            this.dbg('Instagram account webhook subscription result:', JSON.stringify(subRes.data));
          } catch (subErr: any) {
            this.dbg('Instagram account webhook subscription error:', JSON.stringify(subErr?.response?.data ?? subErr?.message));
          }
        }
      } catch (igErr: any) {
        this.dbg('No Instagram for page:', page.name, igErr?.response?.data || igErr?.message);
      }
    }

    this.dbg('Total connected:', connectedAccounts.length);

    if (connectedAccounts.length === 0) {
      throw new BadRequestException('no_pages_found');
    }

    return { success: true, connectedAccounts, message: `Connected ${connectedAccounts.length} account(s)` };
  }

  async disconnectAccount(accountId: string, workspaceId: string) {
    const existing = await this.prisma.socialAccount.findFirst({
      where: { id: accountId, workspaceId },
      select: { platform: true },
    });
    // Google Business: also drop the refresh token so we hold no way back into the profile.
    const isGbp = existing?.platform === 'GOOGLE_BUSINESS';
    await this.prisma.socialAccount.updateMany({
      where: { id: accountId, workspaceId },
      data: isGbp
        ? { isActive: false, accessToken: null, refreshToken: null }
        : { isActive: false, accessToken: null },
    });
    return { success: true };
  }

  async getAccounts(workspaceId: string) {
    return this.prisma.socialAccount.findMany({
      where: { workspaceId, isActive: true },
      orderBy: { createdAt: 'desc' },
    });
  }

  /**
   * Re-subscribe all connected Meta accounts to their webhook fields.
   * Pages connected before a scope (e.g. `messages`) was approved never got
   * subscribed to that field — this re-runs the subscription with the now-granted
   * permissions, so Facebook DMs/comments start flowing without a full reconnect.
   */
  async resyncWebhooks(workspaceId: string) {
    // Filter platform in JS (not the WHERE) — avoids the Prisma-binds-enum-as-text
    // vs native-enum-column issue seen elsewhere in the codebase.
    const allAccounts = await this.prisma.socialAccount.findMany({
      where: { workspaceId, isActive: true },
    });
    const accounts = allAccounts.filter(
      (a) => a.platform === 'FACEBOOK' || a.platform === 'INSTAGRAM',
    );

    const results: { account: string; platform: string; fields: string; ok: boolean; error?: string }[] = [];

    for (const account of accounts) {
      if (!account.accessToken) continue;
      const token = this.decryptToken(account.accessToken);
      const fields =
        account.platform === 'INSTAGRAM' ? 'comments,messages' : 'feed,messages';
      try {
        await axios.post(
          `https://graph.facebook.com/v19.0/${account.accountId}/subscribed_apps`,
          null,
          { params: { subscribed_fields: fields, access_token: token } },
        );
        results.push({ account: account.accountName, platform: account.platform, fields, ok: true });
        this.logger.log(`Resynced webhooks for ${account.platform} ${account.accountName} (${fields})`);
      } catch (err: any) {
        const detail = err?.response?.data?.error?.message || err?.message;
        results.push({ account: account.accountName, platform: account.platform, fields, ok: false, error: detail });
        this.logger.warn(`Resync failed for ${account.platform} ${account.accountName}: ${detail}`);
      }
    }

    return { success: true, resynced: results };
  }

  async publishToFacebook(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new BadRequestException('Post or account not found');

    try {
      const accessToken = this.decryptToken(post.socialAccount.accessToken);
      const pageId = post.socialAccount.accountId;
      let res: any;

      const imageUrls = (post.mediaUrls || []).filter((u: string) => !this.isVideoUrl(u));
      const videoUrl = (post.mediaUrls || []).find((u: string) => this.isVideoUrl(u));

      if (videoUrl) {
        // Post video to Facebook
        res = await axios.post(
          `https://graph.facebook.com/v19.0/${pageId}/videos`,
          {
            description: post.content,
            file_url: videoUrl,
            access_token: accessToken,
          },
        );
      } else if (imageUrls.length === 1) {
        // Post single image
        res = await axios.post(
          `https://graph.facebook.com/v19.0/${pageId}/photos`,
          {
            caption: post.content,
            url: imageUrls[0],
            access_token: accessToken,
          },
        );
      } else if (imageUrls.length > 1) {
        // Post multiple images as album
        const photoIds: string[] = [];
        for (const imageUrl of imageUrls) {
          const photoRes = await axios.post(
            `https://graph.facebook.com/v19.0/${pageId}/photos`,
            {
              url: imageUrl,
              published: false,
              access_token: accessToken,
            },
          );
          photoIds.push(photoRes.data.id);
        }
        const attachedMedia = photoIds.map(id => ({ media_fbid: id }));
        res = await axios.post(
          `https://graph.facebook.com/v19.0/${pageId}/feed`,
          {
            message: post.content,
            attached_media: attachedMedia,
            access_token: accessToken,
          },
        );
      } else {
        // Text only post
        res = await axios.post(
          `https://graph.facebook.com/v19.0/${pageId}/feed`,
          { message: post.content, access_token: accessToken },
        );
      }

      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'PUBLISHED', externalId: res.data.id },
      });
      return { success: true, postId: res.data.id };
    } catch (err: any) {
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'FAILED' } });
      throw new BadRequestException(err.response?.data?.error?.message || 'Failed to publish to Facebook');
    }
  }

  private isVideoUrl(url: string): boolean {
    return /\.(mp4|mov|avi|webm)$/i.test(url);
  }

  // Poll Instagram container status until FINISHED or ERROR (max ~3 min —
  // Reels/video containers routinely take longer than 90s to process, which
  // previously surfaced as "Media ID is not available" on publish)
  private async waitForInstagramContainer(containerId: string, accessToken: string): Promise<void> {
    for (let i = 0; i < 36; i++) {
      await new Promise(r => setTimeout(r, 5000)); // wait 5s per attempt
      const statusRes = await axios.get(
        `https://graph.facebook.com/v19.0/${containerId}`,
        { params: { fields: 'status_code', access_token: accessToken } }
      );
      const code = statusRes.data.status_code;
      this.logger.log(`Instagram container ${containerId} status: ${code}`);
      if (code === 'FINISHED') return;
      if (code === 'ERROR' || code === 'EXPIRED') {
        throw new Error(`Instagram media processing failed with status: ${code}`);
      }
    }
    throw new Error('Instagram media processing timed out after 3 minutes — retry the post shortly');
  }

  async publishToInstagram(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post) throw new BadRequestException('Post not found');

    // A post whose account has no token is orphaned — this happens when the
    // account was disconnected (disconnect nulls the token) after the post was
    // scheduled. Say so plainly and stop retrying it every cron tick.
    if (!post.socialAccount?.accessToken) {
      const message = post.socialAccount
        ? `The ${post.socialAccount.platform} account "${post.socialAccount.accountName}" was disconnected. Reconnect it, then edit this post to select the reconnected account.`
        : 'This post has no social account attached. Edit the post and choose an account.';
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'FAILED', errorMessage: message },
      });
      throw new BadRequestException(message);
    }

    // Instagram requires at least one image or video
    if (!post.mediaUrls || post.mediaUrls.length === 0) {
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'FAILED', errorMessage: 'Instagram requires at least one image or video.' },
      });
      throw new BadRequestException('Instagram requires at least one image or video.');
    }

    try {
      const mediaUrl = post.mediaUrls[0];
      const accountId = post.socialAccount.accountId;
      const accessToken = this.decryptToken(post.socialAccount.accessToken);
      const isVideo = this.isVideoUrl(mediaUrl);

      // Step 1: Create media container (IMAGE or REELS for video)
      const containerParams: any = {
        caption: post.content,
        access_token: accessToken,
      };

      if (isVideo) {
        containerParams.media_type = 'REELS';
        containerParams.video_url = mediaUrl;
        containerParams.share_to_feed = 'true';
      } else {
        containerParams.media_type = 'IMAGE';
        containerParams.image_url = mediaUrl;
      }

      const mediaRes = await axios.post(
        `https://graph.facebook.com/v19.0/${accountId}/media`,
        null,
        { params: containerParams },
      );

      const creationId = mediaRes.data.id;
      if (!creationId) throw new Error('No creation ID returned from Instagram');

      // Step 2: For video, wait until Instagram finishes processing
      if (isVideo) {
        await this.waitForInstagramContainer(creationId, accessToken);
      }

      // Step 3: Publish the container
      const publishRes = await axios.post(
        `https://graph.facebook.com/v19.0/${accountId}/media_publish`,
        null,
        { params: { creation_id: creationId, access_token: accessToken } },
      );

      this.logger.log(`✅ Instagram post PUBLISHED — media id: ${publishRes.data.id}`);
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'PUBLISHED', externalId: publishRes.data.id },
      });
      return { success: true, postId: publishRes.data.id };
    } catch (err: any) {
      const rawMessage = err.response?.data?.error?.message || err.message || 'Failed to publish to Instagram';
      const errorMessage = /aspect ratio/i.test(rawMessage)
        ? 'Instagram needs a photo that is not too tall or too wide (between 4:5 and 1.91:1). Crop the photo and try again.'
        : rawMessage;
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'FAILED', errorMessage },
      });
      throw new BadRequestException(errorMessage);
    }
  }

  getLinkedInAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const clientId = this.config.get('LINKEDIN_CLIENT_ID');
    const redirectUri = this.config.get('LINKEDIN_REDIRECT_URI');
    const state = signOAuthState('linkedin', workspaceId, userId, undefined, client);
    const scopes = ['openid', 'profile', 'email', 'w_member_social'].join(' ');
    return {
      url: `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopes)}&state=${state}`,
    };
  }

  async handleLinkedInCallback(code: string, state: string) {
    const clientId = this.config.get('LINKEDIN_CLIENT_ID');
    const clientSecret = this.config.get('LINKEDIN_CLIENT_SECRET');
    const redirectUri = this.config.get('LINKEDIN_REDIRECT_URI');

    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('linkedin', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    // Exchange code for access token
    let accessToken: string;
    try {
      const tokenRes = await axios.post(
        'https://www.linkedin.com/oauth/v2/accessToken',
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );
      accessToken = tokenRes.data.access_token;
    } catch (err: any) {
      throw new BadRequestException('LinkedIn token exchange failed: ' + JSON.stringify(err?.response?.data));
    }

    // Step 2: Fetch personal profile
    let profile: any;
    try {
      const profileRes = await axios.get('https://api.linkedin.com/v2/userinfo', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      profile = profileRes.data;
    } catch (err: any) {
      throw new BadRequestException('Failed to fetch LinkedIn profile');
    }

    const personAccountId = profile.sub;
    const personAccountName = profile.name || `${profile.given_name} ${profile.family_name}`;
    const encryptedToken = this.encryptToken(accessToken);

    const connectedAccounts: any[] = [];

    // Store personal profile
    const personalAccount = await this.prisma.socialAccount.upsert({
      where: { workspaceId_platform_accountId: { workspaceId, platform: 'LINKEDIN', accountId: personAccountId } },
      update: { accountName: personAccountName, accessToken: encryptedToken, isActive: true },
      create: { workspaceId, platform: 'LINKEDIN', accountId: personAccountId, accountName: personAccountName, accessToken: encryptedToken, isActive: true },
    });
    connectedAccounts.push(personalAccount);

    // Step 3: Discover Company Pages this user is admin of (Community Management API)
    // Each page gets stored as its own SocialAccount so the user can pick it in the composer.
    try {
      const aclRes = await axios.get(
        'https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=50',
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'X-Restli-Protocol-Version': '2.0.0',
          },
        },
      );

      const elements: any[] = aclRes.data?.elements || [];
      this.logger.log(`LinkedIn: found ${elements.length} org page(s) for workspace ${workspaceId}`);

      for (const el of elements) {
        // org URN looks like "urn:li:organization:12345"
        const orgUrn: string = el.organization || el['organization'];
        if (!orgUrn) continue;

        const orgId = orgUrn.split(':').pop(); // extract numeric ID
        // Detect entity type — Company Page = "organization", Showcase/Brand = "organizationBrand"
        const isOrgBrand = orgUrn.includes(':organizationBrand:');
        const nameEndpoint = isOrgBrand
          ? `https://api.linkedin.com/v2/organizationBrands/${orgId}?projection=(id,localizedName)`
          : `https://api.linkedin.com/v2/organizations/${orgId}?projection=(id,localizedName)`;

        // Fetch org / brand name
        let orgName = `LinkedIn Page (${orgId})`;
        try {
          const orgRes = await axios.get(nameEndpoint, {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'X-Restli-Protocol-Version': '2.0.0',
            },
          });
          orgName = orgRes.data?.localizedName || orgName;
        } catch {
          this.logger.warn(`Could not fetch name for LinkedIn ${isOrgBrand ? 'brand' : 'org'} ${orgId} — using fallback`);
        }

        // Store org page — accountId is the full URN so publishToLinkedIn can detect it
        const orgAccount = await this.prisma.socialAccount.upsert({
          where: { workspaceId_platform_accountId: { workspaceId, platform: 'LINKEDIN', accountId: orgUrn } },
          update: { accountName: orgName, accessToken: encryptedToken, isActive: true },
          create: {
            workspaceId,
            platform: 'LINKEDIN',
            accountId: orgUrn,           // full URN: "urn:li:organization:12345"
            accountName: orgName,
            accessToken: encryptedToken,
            isActive: true,
          },
        });
        connectedAccounts.push(orgAccount);
        this.logger.log(`LinkedIn org page stored: ${orgName} (${orgUrn})`);
      }
    } catch (err: any) {
      // Org page discovery failing should NOT block the personal profile connection
      this.logger.warn(`LinkedIn org page discovery failed: ${err?.response?.data?.message || err.message}`);
    }

    this.posthog.capture(workspaceId, 'social_account_connected', {
      platform: 'LINKEDIN',
      accountsConnected: connectedAccounts.length,
    });

    return {
      success: true,
      connectedAccounts,
      message: `LinkedIn connected — ${connectedAccounts.length} account(s) added`,
    };
  }

  async uploadImageToLinkedIn(imageUrl: string, accessToken: string, authorUrn: string): Promise<string> {
    // Step 1: Register upload — owner must match the post author (person or org URN)
    const registerRes = await axios.post(
      'https://api.linkedin.com/v2/assets?action=registerUpload',
      {
        registerUploadRequest: {
          recipes: ['urn:li:digitalmediaRecipe:feedshare-image'],
          owner: authorUrn,
          serviceRelationships: [{ relationshipType: 'OWNER', identifier: 'urn:li:userGeneratedContent' }],
        },
      },
      { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' } }
    );

    const uploadUrl = registerRes.data.value.uploadMechanism['com.linkedin.digitalmedia.uploading.MediaUploadHttpRequest'].uploadUrl;
    const asset = registerRes.data.value.asset;

    // Step 2: Download image from Supabase and upload to LinkedIn
    const imgRes = await axios.get(imageUrl, { responseType: 'arraybuffer' });
    await axios.put(uploadUrl, imgRes.data, {
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'image/jpeg' },
    });

    return asset;
  }

  /** Upload a video via the /rest/videos flow (initialize → PUT parts →
   *  finalize → poll until AVAILABLE); returns the video URN. */
  private async uploadVideoToLinkedInRest(
    videoUrl: string,
    token: string,
    ownerUrn: string,
    apiVersion: string,
  ): Promise<string> {
    const restHeaders = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      'X-Restli-Protocol-Version': '2.0.0',
      'LinkedIn-Version': apiVersion,
    };

    // Step 0: fetch the video from storage (Supabase public URL)
    const vidRes = await axios.get(videoUrl, {
      responseType: 'arraybuffer',
      maxContentLength: 500 * 1024 * 1024,
      maxBodyLength: 500 * 1024 * 1024,
    });
    const buffer: Buffer = Buffer.from(vidRes.data);

    // Step 1: initialize upload
    const initRes = await axios.post(
      'https://api.linkedin.com/rest/videos?action=initializeUpload',
      {
        initializeUploadRequest: {
          owner: ownerUrn,
          fileSizeBytes: buffer.length,
          uploadCaptions: false,
          uploadThumbnail: false,
        },
      },
      { headers: restHeaders },
    );
    const videoUrn: string | undefined = initRes.data?.value?.video;
    const uploadToken: string = initRes.data?.value?.uploadToken ?? '';
    const instructions: Array<{ uploadUrl: string; firstByte: number; lastByte: number }> =
      initRes.data?.value?.uploadInstructions ?? [];
    if (!videoUrn || instructions.length === 0) {
      throw new Error('LinkedIn video initializeUpload returned no upload instructions');
    }

    // Step 2: upload each part; collect ETags in order
    const uploadedPartIds: string[] = [];
    for (const inst of instructions) {
      const chunk = buffer.subarray(inst.firstByte, inst.lastByte + 1);
      const partRes = await axios.put(inst.uploadUrl, chunk, {
        headers: { 'Content-Type': 'application/octet-stream' },
        maxContentLength: 500 * 1024 * 1024,
        maxBodyLength: 500 * 1024 * 1024,
      });
      const etag = partRes.headers?.etag || partRes.headers?.ETag;
      if (!etag) throw new Error('LinkedIn video part upload returned no ETag');
      uploadedPartIds.push(String(etag));
    }

    // Step 3: finalize
    await axios.post(
      'https://api.linkedin.com/rest/videos?action=finalizeUpload',
      { finalizeUploadRequest: { video: videoUrn, uploadToken, uploadedPartIds } },
      { headers: restHeaders },
    );

    // Step 4: poll until processed (LinkedIn must transcode before the URN is
    // usable in a post). Typical processing is well under a minute.
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const statusRes = await axios.get(
        `https://api.linkedin.com/rest/videos/${encodeURIComponent(videoUrn)}`,
        { headers: restHeaders },
      );
      const status = statusRes.data?.status;
      if (status === 'AVAILABLE') {
        this.logger.log(`LinkedIn video ready: ${videoUrn}`);
        return videoUrn;
      }
      if (status === 'PROCESSING_FAILED') throw new Error('LinkedIn video processing failed');
      await new Promise((r) => setTimeout(r, 4000));
    }
    throw new Error('LinkedIn video processing timed out after 120 seconds — retry the post shortly');
  }

  /** Escape LinkedIn "commentary" reserved characters (little-text format).
   *  Unescaped ( ) [ ] { } < > @ # * _ ~ | \ cause the Posts API to reject the
   *  text; LinkedIn strips the backslashes on display. */
  private escapeLinkedInText(text: string): string {
    return (text || '').replace(/[\\<>@|{}\[\]()#*_~]/g, '\\$&');
  }

  /** Upload an image via the new /rest/images flow; returns the image URN. */
  private async uploadImageToLinkedInRest(
    imageUrl: string,
    token: string,
    ownerUrn: string,
    apiVersion: string,
  ): Promise<string> {
    const initRes = await axios.post(
      'https://api.linkedin.com/rest/images?action=initializeUpload',
      { initializeUploadRequest: { owner: ownerUrn } },
      {
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Restli-Protocol-Version': '2.0.0',
          'LinkedIn-Version': apiVersion,
        },
      },
    );
    const uploadUrl = initRes.data?.value?.uploadUrl;
    const imageUrn = initRes.data?.value?.image;
    if (!uploadUrl || !imageUrn) throw new Error('LinkedIn image initializeUpload returned no upload URL');

    const imgRes = await axios.get(imageUrl, { responseType: 'arraybuffer' });
    await axios.put(uploadUrl, imgRes.data, {
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/octet-stream' },
    });

    return imageUrn;
  }

  /** Candidate LinkedIn API versions to try, newest-first. LinkedIn only keeps
   *  ~12 months active and expires older ones, so we probe until one works and
   *  cache it. A value in LINKEDIN_API_VERSION is tried first. */
  private linkedInVersionCandidates(): string[] {
    const env = this.config.get<string>('LINKEDIN_API_VERSION');
    const builtin = [
      '202606', '202603', '202512', '202509', '202506', '202503',
      '202412', '202409', '202406',
    ];
    return [this.linkedInApiVersion, env, ...builtin]
      .filter((v): v is string => !!v && /^\d{6}$/.test(v))
      .filter((v, i, a) => a.indexOf(v) === i);
  }

  async publishToLinkedIn(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new BadRequestException('Post or account not found');

    const storedId = post.socialAccount.accountId;
    const authorUrn = storedId.startsWith('urn:li:') ? storedId : `urn:li:person:${storedId}`;
    const token = this.decryptToken(post.socialAccount.accessToken);

    // Only attach real IMAGES. LinkedIn video needs a separate /rest/videos flow
    // (multi-part upload) — attempting it through the image endpoint corrupts the
    // post. For posts with video we publish the text and skip the media.
    const imageUrls = (post.mediaUrls || []).filter((u) => !this.isVideoUrl(u));
    // LinkedIn posts carry EITHER one video OR image(s). If a video is attached
    // we upload it via /rest/videos and prefer it over images.
    const videoUrl = (post.mediaUrls || []).find((u) => this.isVideoUrl(u));

    let lastError: any;
    for (const version of this.linkedInVersionCandidates()) {
      try {
        const restHeaders = {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'X-Restli-Protocol-Version': '2.0.0',
          'LinkedIn-Version': version,
        };

        // Upload video (best-effort — a failed video falls back to text/images).
        // A NONEXISTENT_VERSION error propagates so the outer loop tries the
        // next LinkedIn-Version candidate.
        let videoUrn: string | null = null;
        if (videoUrl) {
          try {
            videoUrn = await this.uploadVideoToLinkedInRest(videoUrl, token, authorUrn, version);
          } catch (vidErr: any) {
            if (vidErr?.response?.data?.code === 'NONEXISTENT_VERSION' || vidErr?.response?.status === 426) throw vidErr;
            this.logger.error(`LinkedIn video upload skipped: ${JSON.stringify(vidErr?.response?.data ?? vidErr?.message)}`);
          }
        }

        // Upload images (best-effort — a failed image never blocks the text post)
        const imageUrns: string[] = [];
        for (const imageUrl of imageUrls) {
          try {
            imageUrns.push(await this.uploadImageToLinkedInRest(imageUrl, token, authorUrn, version));
          } catch (imgErr: any) {
            // If the image failed on the VERSION, let the outer loop try the next
            // version; otherwise just skip this image.
            if (imgErr?.response?.data?.code === 'NONEXISTENT_VERSION') throw imgErr;
            this.logger.error(`LinkedIn image upload skipped: ${JSON.stringify(imgErr?.response?.data ?? imgErr?.message)}`);
          }
        }

        const body: any = {
          author: authorUrn,
          commentary: this.escapeLinkedInText(post.content),
          visibility: 'PUBLIC',
          distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
          lifecycleState: 'PUBLISHED',
          isReshareDisabledByAuthor: false,
        };
        if (videoUrn) body.content = { media: { id: videoUrn } };
        else if (imageUrns.length === 1) body.content = { media: { id: imageUrns[0] } };
        else if (imageUrns.length > 1) body.content = { multiImage: { images: imageUrns.map((id) => ({ id })) } };

        const res = await axios.post('https://api.linkedin.com/rest/posts', body, { headers: restHeaders });

        const postUrn = res.headers?.['x-restli-id'] || res.headers?.['x-linkedin-id'] || res.data?.id || 'unknown';
        this.linkedInApiVersion = version; // cache the working version
        this.logger.log(`✅ LinkedIn post PUBLISHED (v${version}) — post id: ${postUrn}`);
        await this.prisma.post.update({
          where: { id: postId },
          data: { status: 'PUBLISHED', externalId: String(postUrn) },
        });
        return { success: true, postId: String(postUrn) };
      } catch (err: any) {
        // Inactive version → try the next candidate; any other error → stop.
        if (err?.response?.data?.code === 'NONEXISTENT_VERSION' || err?.response?.status === 426) {
          this.logger.warn(`LinkedIn version ${version} not active — trying next`);
          lastError = err;
          continue;
        }
        lastError = err;
        break;
      }
    }

    // All candidate versions exhausted, or a non-version error occurred.
    const errorMessage =
      lastError?.response?.data?.message || lastError?.response?.data?.error || lastError?.message || 'Failed to publish to LinkedIn';
    this.logger.error(
      `LinkedIn publish failed — status:${lastError?.response?.status} body:${JSON.stringify(lastError?.response?.data ?? lastError?.message)}`,
    );
    const isTokenExpired = String(errorMessage).toLowerCase().includes('expired') || lastError?.response?.status === 401;
    await this.prisma.post.update({
      where: { id: postId },
      data: { status: 'FAILED', errorMessage: String(errorMessage) },
    });
    if (isTokenExpired) {
      await this.prisma.socialAccount.update({ where: { id: post.socialAccount!.id }, data: { isActive: false } });
      this.logger.warn(`LinkedIn token expired for account ${post.socialAccount!.id} — marked inactive`);
    }
    throw new BadRequestException(String(errorMessage));
  }


  // ─── LinkedIn Community Management API (second app — org pages only) ────────

  getLinkedInOrgAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const clientId = this.config.get('LINKEDIN_ORG_CLIENT_ID');
    const redirectUri = this.config.get('LINKEDIN_ORG_REDIRECT_URI');

    if (!clientId || !redirectUri) {
      throw new BadRequestException(
        'LinkedIn Company Pages not configured — set LINKEDIN_ORG_CLIENT_ID and LINKEDIN_ORG_REDIRECT_URI in Railway',
      );
    }

    const state = signOAuthState('linkedin-org', workspaceId, userId, undefined, client);
    // This app has ONLY Community Management API — no openid/profile scopes available
    const scopes = ['w_organization_social', 'r_organization_social', 'rw_organization_admin'].join(' ');

    return {
      url: `https://www.linkedin.com/oauth/v2/authorization?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopes)}&state=${state}`,
    };
  }

  async handleLinkedInOrgCallback(code: string, state: string) {
    const clientId = this.config.get('LINKEDIN_ORG_CLIENT_ID')!;
    const clientSecret = this.config.get('LINKEDIN_ORG_CLIENT_SECRET')!;
    const redirectUri = this.config.get('LINKEDIN_ORG_REDIRECT_URI')!;

    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('linkedin-org', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    // Exchange code for access token using the org app credentials
    let accessToken: string;
    try {
      const tokenRes = await axios.post(
        'https://www.linkedin.com/oauth/v2/accessToken',
        new URLSearchParams({
          grant_type: 'authorization_code',
          code,
          redirect_uri: redirectUri,
          client_id: clientId,
          client_secret: clientSecret,
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      accessToken = tokenRes.data.access_token;
    } catch (err: any) {
      throw new BadRequestException(
        'LinkedIn org token exchange failed: ' + JSON.stringify(err?.response?.data),
      );
    }

    const encryptedToken = this.encryptToken(accessToken);
    const connectedAccounts: any[] = [];

    // Discover all Company Pages + Showcase Pages (Brands) this user is admin of
    try {
      const aclRes = await axios.get(
        'https://api.linkedin.com/v2/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED&count=50',
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'X-Restli-Protocol-Version': '2.0.0',
          },
        },
      );

      const elements: any[] = aclRes.data?.elements || [];
      this.logger.log(`LinkedIn Community API: found ${elements.length} org page(s) for workspace ${workspaceId}`);

      for (const el of elements) {
        const orgUrn: string = el.organization;
        if (!orgUrn) continue;

        const orgId = orgUrn.split(':').pop();
        const isOrgBrand = orgUrn.includes(':organizationBrand:');
        const nameEndpoint = isOrgBrand
          ? `https://api.linkedin.com/v2/organizationBrands/${orgId}?projection=(id,localizedName)`
          : `https://api.linkedin.com/v2/organizations/${orgId}?projection=(id,localizedName)`;

        let orgName = `LinkedIn Page (${orgId})`;
        try {
          const orgRes = await axios.get(nameEndpoint, {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'X-Restli-Protocol-Version': '2.0.0',
            },
          });
          orgName = orgRes.data?.localizedName || orgName;
        } catch {
          this.logger.warn(`Could not fetch name for LinkedIn ${isOrgBrand ? 'brand' : 'org'} ${orgId}`);
        }

        // Upsert — reactivate if previously disconnected
        await this.prisma.socialAccount.updateMany({
          where: { workspaceId, platform: 'LINKEDIN', accountId: orgUrn, isActive: false },
          data: { isActive: true },
        });

        const orgAccount = await this.prisma.socialAccount.upsert({
          where: { workspaceId_platform_accountId: { workspaceId, platform: 'LINKEDIN', accountId: orgUrn } },
          update: { accountName: orgName, accessToken: encryptedToken, isActive: true },
          create: {
            workspaceId,
            platform: 'LINKEDIN',
            accountId: orgUrn,
            accountName: orgName,
            accessToken: encryptedToken,
            isActive: true,
          },
        });

        connectedAccounts.push(orgAccount);
        this.logger.log(`LinkedIn org page stored: ${orgName} (${orgUrn})`);
        this.posthog.capture(workspaceId, 'social_account_connected', {
          platform: 'LINKEDIN_ORG',
          orgName,
          orgUrn,
        });
      }
    } catch (err: any) {
      throw new BadRequestException(
        `Failed to discover LinkedIn Company Pages: ${err?.response?.data?.message || err.message}`,
      );
    }

    if (connectedAccounts.length === 0) {
      throw new BadRequestException(
        'no_pages_found — no LinkedIn Company Pages found where you are an Administrator. ' +
        'Make sure you have the ADMINISTRATOR role on the pages you want to connect.',
      );
    }

    return {
      success: true,
      connectedAccounts,
      message: `${connectedAccounts.length} LinkedIn Company Page(s) connected`,
    };
  }

  getYouTubeAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const clientId = this.config.get('YOUTUBE_CLIENT_ID');
    const redirectUri = this.config.get('YOUTUBE_REDIRECT_URI');
    const state = signOAuthState('youtube', workspaceId, userId, undefined, client);
    // Scopes ordered per incremental authorization best practice:
    // identity scopes first, then feature-specific scopes at point of need.
    // youtube.upload is requested here because the explicit "Connect YouTube"
    // action signals the user's intent to use publishing features.
    const scopes = [
      'https://www.googleapis.com/auth/userinfo.profile',
      'https://www.googleapis.com/auth/userinfo.email',
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube.upload',
    ].join(' ');
    return {
      // include_granted_scopes=true is required for incremental authorization compliance —
      // it rolls any previously granted scopes into the combined token.
      url: `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopes)}&state=${state}&response_type=code&access_type=offline&prompt=consent&include_granted_scopes=true`,
    };
  }

  async handleYouTubeCallback(code: string, state: string) {
    const clientId = this.config.get('YOUTUBE_CLIENT_ID');
    const clientSecret = this.config.get('YOUTUBE_CLIENT_SECRET');
    const redirectUri = this.config.get('YOUTUBE_REDIRECT_URI');

    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('youtube', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    // Exchange code for tokens
    let accessToken: string;
    let refreshToken: string;
    try {
      const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );
      accessToken = tokenRes.data.access_token;
      refreshToken = tokenRes.data.refresh_token;
    } catch (err: any) {
      throw new BadRequestException('YouTube token exchange failed: ' + JSON.stringify(err?.response?.data));
    }

    // Get channel info
    let channelName = 'YouTube Channel';
    let channelId = userId;
    try {
      const channelRes = await axios.get(
        'https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      const channel = channelRes.data.items?.[0];
      if (channel) {
        channelName = channel.snippet.title;
        channelId = channel.id;
      }
    } catch (err) {
      this.logger.error('Failed to fetch YouTube channel', err);
    }

    const account = await this.prisma.socialAccount.upsert({
      where: { workspaceId_platform_accountId: { workspaceId, platform: 'YOUTUBE', accountId: channelId } },
      update: { accountName: channelName, accessToken: this.encryptToken(accessToken), refreshToken: this.encryptToken(refreshToken), isActive: true },
      create: { workspaceId, platform: 'YOUTUBE', accountId: channelId, accountName: channelName, accessToken: this.encryptToken(accessToken), refreshToken: this.encryptToken(refreshToken), isActive: true },
    });

    this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'YOUTUBE' });

    return { success: true, connectedAccounts: [account], message: 'YouTube connected successfully' };
  }

  // Refresh YouTube access token using stored refresh token
  private async refreshYouTubeToken(accountId: string): Promise<string> {
    const account = await this.prisma.socialAccount.findUnique({
      where: { id: accountId },
    });
    if (!account?.refreshToken) throw new BadRequestException('No refresh token available for YouTube account');

    const decryptedRefreshToken = this.decryptToken(account.refreshToken);

    try {
      const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          client_id: this.config.get('YOUTUBE_CLIENT_ID')!,
          client_secret: this.config.get('YOUTUBE_CLIENT_SECRET')!,
          refresh_token: decryptedRefreshToken,
          grant_type: 'refresh_token',
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );

      const newAccessToken = tokenRes.data.access_token;

      // Save the new encrypted access token
      await this.prisma.socialAccount.update({
        where: { id: accountId },
        data: { accessToken: this.encryptToken(newAccessToken) },
      });

      return newAccessToken;
    } catch (err: any) {
      throw new BadRequestException('Failed to refresh YouTube token: ' + JSON.stringify(err?.response?.data));
    }
  }

  async publishToYouTube(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new BadRequestException('Post or account not found');

    const videoUrl = post.mediaUrls?.find((url: string) => url.match(/\.(mp4|mov|avi|webm)$/i));
    if (!videoUrl) throw new BadRequestException('YouTube posts require a video file');

    try {
      // Always refresh YouTube token before publishing — expires in 1 hour
      let accessToken: string;
      try {
        accessToken = await this.refreshYouTubeToken(post.socialAccount.id);
      } catch {
        // Fall back to decrypting stored token if refresh fails
        accessToken = this.decryptToken(post.socialAccount.accessToken);
      }

      // Download video from Supabase
      const videoRes = await axios.get(videoUrl, { responseType: 'stream' });

      // Upload to YouTube
      const uploadRes = await axios.post(
        'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
        {
          snippet: {
            title: post.content.slice(0, 100),
            description: post.content,
            categoryId: '22',
          },
          status: { privacyStatus: 'public' },
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
            'X-Upload-Content-Type': 'video/mp4',
          },
        }
      );

      const uploadUrl = uploadRes.headers.location;
      const finalRes = await axios.put(uploadUrl, videoRes.data, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'video/mp4',
        },
      });

      const videoId = finalRes.data.id;
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'PUBLISHED', externalId: videoId },
      });
      return { success: true, videoId, url: `https://youtube.com/watch?v=${videoId}` };
    } catch (err: any) {
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'FAILED' } });
      throw new BadRequestException(err?.response?.data?.error?.message || 'Failed to publish to YouTube');
    }
  }


  // ─── Google Business Profile ────────────────────────────────────────────────
  // Dormant until GBP_ENABLED=true (set only after Google approves the Cloud project).
  // Uses the same Google OAuth client as YouTube unless GBP_CLIENT_ID/SECRET are set.
  // Each connected location is one SocialAccount; accountId = "accounts/X/locations/Y".
  private gbpClient() {
    return {
      clientId: this.config.get('GBP_CLIENT_ID') || this.config.get('YOUTUBE_CLIENT_ID'),
      clientSecret: this.config.get('GBP_CLIENT_SECRET') || this.config.get('YOUTUBE_CLIENT_SECRET'),
      redirectUri: this.config.get('GBP_REDIRECT_URI'),
    };
  }

  private assertGbpEnabled() {
    if (!isGbpEnabled(this.config.get('GBP_ENABLED'))) {
      throw new BadRequestException('Google Business Profile is not available yet.');
    }
  }

  getGbpAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    this.assertGbpEnabled();
    const { clientId, redirectUri } = this.gbpClient();
    const state = signOAuthState('gbp', workspaceId, userId, undefined, client);
    const scope = 'https://www.googleapis.com/auth/business.manage';
    return {
      url: `https://accounts.google.com/o/oauth2/v2/auth?client_id=${clientId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scope)}&state=${state}&response_type=code&access_type=offline&prompt=consent`,
    };
  }

  async handleGbpCallback(code: string, state: string) {
    this.assertGbpEnabled();
    const { clientId, clientSecret, redirectUri } = this.gbpClient();

    let workspaceId: string;
    try {
      workspaceId = verifyOAuthState('gbp', state).workspaceId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    let accessToken: string;
    let refreshToken: string;
    try {
      const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          code,
          client_id: clientId,
          client_secret: clientSecret,
          redirect_uri: redirectUri,
          grant_type: 'authorization_code',
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      accessToken = tokenRes.data.access_token;
      refreshToken = tokenRes.data.refresh_token;
    } catch (err: any) {
      throw new BadRequestException('Google Business token exchange failed: ' + JSON.stringify(err?.response?.data));
    }
    if (!refreshToken) {
      throw new BadRequestException('Google did not grant offline access. Remove eWork Social from your Google account permissions and connect again.');
    }

    const auth = { Authorization: `Bearer ${accessToken}` };
    let accounts: any[] = [];
    try {
      const accRes = await axios.get('https://mybusinessaccountmanagement.googleapis.com/v1/accounts', { headers: auth });
      accounts = accRes.data?.accounts ?? [];
    } catch (err: any) {
      throw new BadRequestException('Could not list your Google Business accounts: ' + JSON.stringify(err?.response?.data));
    }

    // Locations are held as PENDING (inactive) until the user picks which ones to connect.
    // Any earlier unconfirmed picks are discarded first.
    await this.prisma.socialAccount.deleteMany({
      where: { workspaceId, platform: 'GOOGLE_BUSINESS', isActive: false, refreshToken: { not: null } },
    });

    const found: any[] = [];
    const apiErrors: string[] = [];
    for (const acc of accounts) {
      if (found.length >= GBP_MAX_LOCATIONS_PER_CONNECT) break;
      let locations: any[] = [];
      try {
        const locRes = await axios.get(
          `https://mybusinessbusinessinformation.googleapis.com/v1/${acc.name}/locations`,
          { headers: auth, params: { readMask: 'name,title', pageSize: 100 } },
        );
        locations = locRes.data?.locations ?? [];
      } catch (err: any) {
        const reason = err?.response?.data?.error?.message || err?.message || 'unknown error';
        this.logger.warn(`GBP: could not list locations for ${acc.name}: ${reason}`);
        apiErrors.push(reason);
        continue;
      }
      for (const loc of locations) {
        if (found.length >= GBP_MAX_LOCATIONS_PER_CONNECT) break;
        const path = gbpLocationPath(acc.name, loc.name);
        const title = loc.title || 'Google Business location';
        const row = await this.prisma.socialAccount.upsert({
          where: { workspaceId_platform_accountId: { workspaceId, platform: 'GOOGLE_BUSINESS', accountId: path } },
          // Already-connected locations stay connected (tokens refreshed); new ones start pending.
          update: { accountName: title, accessToken: this.encryptToken(accessToken), refreshToken: this.encryptToken(refreshToken) },
          create: { workspaceId, platform: 'GOOGLE_BUSINESS', accountId: path, accountName: title, accessToken: this.encryptToken(accessToken), refreshToken: this.encryptToken(refreshToken), isActive: false },
        });
        found.push(row);
      }
    }

    if (found.length === 0) {
      if (apiErrors.length > 0) {
        throw new BadRequestException(`gbp_api_error — Google rejected the request: ${apiErrors[0]}`);
      }
      throw new BadRequestException('no_locations — no Google Business Profile locations found on this Google account.');
    }

    const pending = found.filter((r) => !r.isActive).length;
    return {
      success: true,
      pending,
      found: found.length,
      message: pending > 0 ? `${pending} location(s) ready to choose` : 'Google Business reconnected',
    };
  }

  async listGbpPending(workspaceId: string) {
    this.assertGbpEnabled();
    // Unconfirmed picks expire after an hour so we never keep tokens for locations nobody chose.
    await this.prisma.socialAccount.deleteMany({
      where: {
        workspaceId, platform: 'GOOGLE_BUSINESS', isActive: false, refreshToken: { not: null },
        updatedAt: { lt: new Date(Date.now() - 60 * 60 * 1000) },
      },
    });
    return this.prisma.socialAccount.findMany({
      where: { workspaceId, platform: 'GOOGLE_BUSINESS', isActive: false, refreshToken: { not: null } },
      select: { id: true, accountName: true },
      orderBy: { accountName: 'asc' },
    });
  }

  /** Activates the chosen pending locations and deletes every other pending one (tokens included). */
  async confirmGbpLocations(workspaceId: string, accountIds: string[]) {
    this.assertGbpEnabled();
    const ids = (Array.isArray(accountIds) ? accountIds : [])
      .filter((i) => typeof i === 'string')
      .slice(0, GBP_MAX_LOCATIONS_PER_CONNECT);
    const pendingWhere = {
      workspaceId, platform: 'GOOGLE_BUSINESS' as const, isActive: false, refreshToken: { not: null },
    };
    const activated = ids.length
      ? await this.prisma.socialAccount.updateMany({ where: { ...pendingWhere, id: { in: ids } }, data: { isActive: true } })
      : { count: 0 };
    await this.prisma.socialAccount.deleteMany({ where: pendingWhere });
    if (activated.count > 0) {
      this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'GOOGLE_BUSINESS', locations: activated.count });
    }
    return { success: true, connected: activated.count };
  }

  private async refreshGbpToken(socialAccountId: string): Promise<string> {
    const account = await this.prisma.socialAccount.findUnique({ where: { id: socialAccountId } });
    if (!account?.refreshToken) throw new BadRequestException('No refresh token available for this Google Business location');
    const { clientId, clientSecret } = this.gbpClient();
    try {
      const tokenRes = await axios.post(
        'https://oauth2.googleapis.com/token',
        new URLSearchParams({
          client_id: clientId,
          client_secret: clientSecret,
          refresh_token: this.decryptToken(account.refreshToken),
          grant_type: 'refresh_token',
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
      );
      const newAccessToken = tokenRes.data.access_token;
      await this.prisma.socialAccount.update({
        where: { id: socialAccountId },
        data: { accessToken: this.encryptToken(newAccessToken) },
      });
      return newAccessToken;
    } catch (err: any) {
      throw new BadRequestException('Failed to refresh Google Business token: ' + JSON.stringify(err?.response?.data));
    }
  }

  async publishToGoogleBusiness(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.refreshToken) throw new BadRequestException('Post or account not found');

    const fail = async (message: string): Promise<never> => {
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'FAILED', errorMessage: message } });
      throw new BadRequestException(message);
    };

    const locationPath = post.socialAccount.accountId;
    if (!isGbpLocationPath(locationPath)) {
      return fail('This Google Business location needs to be reconnected.');
    }

    let payload: ReturnType<typeof buildGbpPostPayload>;
    try {
      payload = buildGbpPostPayload(post.content, post.mediaUrls);
    } catch (err: any) {
      return fail(err?.message || 'Invalid Google Business post');
    }

    try {
      const accessToken = await this.refreshGbpToken(post.socialAccount.id);
      const res = await axios.post(
        `https://mybusiness.googleapis.com/v4/${locationPath}/localPosts`,
        payload,
        { headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' } },
      );
      const externalId = res.data?.name;
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'PUBLISHED', externalId, errorMessage: null },
      });
      return { success: true, postName: externalId, url: res.data?.searchUrl };
    } catch (err: any) {
      return fail(err?.response?.data?.error?.message || err?.message || 'Failed to publish to Google Business Profile');
    }
  }

  getTikTokAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const clientKey = this.config.get('TIKTOK_CLIENT_KEY');
    const redirectUri = this.config.get('TIKTOK_REDIRECT_URI');
    const state = signOAuthState('tiktok', workspaceId, userId, undefined, client);
    const scopes = 'user.info.basic,video.publish,video.upload';
    return {
      url: `https://www.tiktok.com/v2/auth/authorize?client_key=${clientKey}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${encodeURIComponent(scopes)}&state=${state}&response_type=code`,
    };
  }

  async handleTikTokCallback(code: string, state: string) {
    const clientKey = this.config.get('TIKTOK_CLIENT_KEY');
    const clientSecret = this.config.get('TIKTOK_CLIENT_SECRET');
    const redirectUri = this.config.get('TIKTOK_REDIRECT_URI');
    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('tiktok', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }
    let accessToken: string;
    let openId: string;
    let refreshTokenValue: string | undefined;
    try {
      const tokenRes = await axios.post(
        'https://open.tiktokapis.com/v2/oauth/token/',
        new URLSearchParams({
          client_key: clientKey,
          client_secret: clientSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );
      accessToken = tokenRes.data.access_token;
      openId = tokenRes.data.open_id;
      refreshTokenValue = tokenRes.data.refresh_token;
    } catch (err: any) {
      throw new BadRequestException('TikTok token exchange failed: ' + JSON.stringify(err?.response?.data));
    }
    let displayName = 'TikTok User';
    try {
      const userRes = await axios.get(
        'https://open.tiktokapis.com/v2/user/info/?fields=display_name',
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      displayName = userRes.data?.data?.user?.display_name || displayName;
    } catch (err) {
      this.logger.error('Failed to fetch TikTok user info', err);
    }
    const account = await this.prisma.socialAccount.upsert({
      where: { workspaceId_platform_accountId: { workspaceId, platform: 'TIKTOK', accountId: openId } },
      update: { accountName: displayName, accessToken, refreshToken: refreshTokenValue, isActive: true },
      create: { workspaceId, platform: 'TIKTOK', accountId: openId, accountName: displayName, accessToken, refreshToken: refreshTokenValue, isActive: true },
    });
    this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'TIKTOK' });
    return { success: true, connectedAccounts: [account], message: 'TikTok connected successfully' };
  }

  // TikTok access tokens are short-lived (~24h). Rather than tracking expiry proactively,
  // refresh reactively: on an auth error during publish, use the stored refresh_token to get
  // a fresh access token (TikTok rotates the refresh_token on each use, so persist the new one
  // too), then retry the publish exactly once before giving up.
  private async refreshTikTokToken(socialAccountId: string, refreshToken: string): Promise<string> {
    const clientKey = this.config.get('TIKTOK_CLIENT_KEY');
    const clientSecret = this.config.get('TIKTOK_CLIENT_SECRET');
    const res = await axios.post(
      'https://open.tiktokapis.com/v2/oauth/token/',
      new URLSearchParams({
        client_key: clientKey,
        client_secret: clientSecret,
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }).toString(),
      { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } },
    );
    const newAccessToken = res.data.access_token;
    const newRefreshToken = res.data.refresh_token;
    await this.prisma.socialAccount.update({
      where: { id: socialAccountId },
      data: { accessToken: newAccessToken, refreshToken: newRefreshToken },
    });
    return newAccessToken;
  }

  async publishToTikTok(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new BadRequestException('Post or account not found');
    const videoUrl = post.mediaUrls?.find((url: string) => url.match(/\.(mp4|mov|avi|webm)$/i));
    if (!videoUrl) throw new BadRequestException('TikTok posts require a video file');

    const attemptPublish = (token: string) =>
      axios.post(
        'https://open.tiktokapis.com/v2/post/publish/video/init/',
        {
          post_info: {
            title: post.content.slice(0, 150),
            privacy_level: 'PUBLIC_TO_EVERYONE',
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
          },
          source_info: { source: 'URL', video_url: videoUrl },
        },
        { headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } },
      );

    try {
      let initRes;
      try {
        initRes = await attemptPublish(post.socialAccount.accessToken);
      } catch (err: any) {
        const isAuthError =
          err?.response?.status === 401 || err?.response?.data?.error?.code === 'access_token_invalid';
        if (isAuthError && post.socialAccount.refreshToken) {
          const freshToken = await this.refreshTikTokToken(post.socialAccount.id, post.socialAccount.refreshToken);
          initRes = await attemptPublish(freshToken);
        } else {
          throw err;
        }
      }
      const publishId = initRes.data?.data?.publish_id;
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'PUBLISHED', externalId: publishId } });
      return { success: true, publishId };
    } catch (err: any) {
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'FAILED' } });
      throw new BadRequestException(err?.response?.data?.error?.message || 'Failed to publish to TikTok');
    }
  }


  async connectBluesky(workspaceId: string, identifier: string, appPassword: string) {
    try {
      // '@handle' is read by Bluesky as an email with an empty local part, so normalise first.
      const id = (identifier || '').trim().replace(/^@+/, '').toLowerCase();
      if (!id || !(appPassword || '').trim()) {
        throw new BadRequestException('Enter your Bluesky handle (like name.bsky.social) and an App Password.');
      }
      const agent = new BskyAgent({ service: 'https://bsky.social' });
      await agent.login({ identifier: id, password: appPassword.trim() });
      const profile = agent.session;
      if (!profile) throw new Error('Login failed');
      const account = await this.prisma.socialAccount.upsert({
        where: { workspaceId_platform_accountId: { workspaceId, platform: 'BLUESKY', accountId: profile.did } },
        update: { accountName: profile.handle, accessToken: this.encryptToken(appPassword), refreshToken: this.encryptToken(id), isActive: true },
        create: { workspaceId, platform: 'BLUESKY', accountId: profile.did, accountName: profile.handle, accessToken: this.encryptToken(appPassword), refreshToken: this.encryptToken(id), isActive: true },
      });
      this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'BLUESKY' });
      return { success: true, connectedAccounts: [account], message: `Connected @${profile.handle} on Bluesky` };
    } catch (err: any) {
      if (err instanceof BadRequestException) throw err;
      const msg = String(err?.message || '');
      if (/identifier or password|AuthenticationRequired|Invalid identifier/i.test(msg)) {
        throw new BadRequestException('Bluesky rejected that handle or App Password. Use your handle (name.bsky.social, no @) and an App Password from Bluesky Settings, not your main password.');
      }
      throw new BadRequestException('Bluesky login failed: ' + (msg || 'Invalid credentials'));
    }
  }

  async publishToBluesky(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new Error('Post or account not found');
    try {
      const appPassword = this.decryptToken(post.socialAccount.accessToken);
      const identifier = this.decryptToken(post.socialAccount.refreshToken!);
      const agent = new BskyAgent({ service: 'https://bsky.social' });
      await agent.login({ identifier, password: appPassword });
      const rt = new RichText({ text: post.content });
      await rt.detectFacets(agent);
      const postData: any = { text: rt.text, facets: rt.facets, createdAt: new Date().toISOString() };
      if (post.mediaUrls && post.mediaUrls.length > 0) {
        const images = [];
        for (const imageUrl of post.mediaUrls.slice(0, 4)) {
          try {
            const imgRes = await axios.get(imageUrl, { responseType: 'arraybuffer' });
            const buffer = Buffer.from(imgRes.data);
            const mimeType = imageUrl.match(/\.png$/i) ? 'image/png' : 'image/jpeg';
            const { data: blob } = await agent.uploadBlob(buffer, { encoding: mimeType });
            images.push({ image: blob.blob, alt: post.content.slice(0, 100) });
          } catch (imgErr) {
            this.logger.error('Failed to upload image to Bluesky', imgErr);
          }
        }
        if (images.length > 0) {
          postData.embed = { $type: 'app.bsky.embed.images', images };
        }
      }
      const response = await agent.post(postData);
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'PUBLISHED', externalId: response.uri } });
      return { success: true, postId: response.uri };
    } catch (err: any) {
      const errorMessage = err?.message || 'Failed to publish to Bluesky';
      await this.prisma.post.update({ where: { id: postId }, data: { status: 'FAILED', errorMessage } });
      throw new Error(errorMessage);
    }
  }


  getThreadsAuthUrl(workspaceId: string, userId: string, client?: 'app') {
    const appId = this.config.get('THREADS_APP_ID') || this.config.get('META_APP_ID');
    const redirectUri = this.config.get('THREADS_REDIRECT_URI') || 
      this.config.get('META_REDIRECT_URI')?.replace('facebook', 'threads');

    if (!appId) {
      throw new BadRequestException('META_APP_ID is not configured. Please add it to Railway environment variables.');
    }
    if (!redirectUri) {
      throw new BadRequestException('THREADS_REDIRECT_URI is not configured. Please add it to Railway environment variables.');
    }

    const state = signOAuthState('threads', workspaceId, userId, undefined, client);
    const scopes = ['threads_basic', 'threads_content_publish'].join(',');
    return {
      url: `https://threads.net/oauth/authorize?client_id=${appId}&redirect_uri=${encodeURIComponent(redirectUri)}&scope=${scopes}&state=${state}&response_type=code`,
    };
  }

  async handleThreadsCallback(code: string, state: string) {
    const appId = this.config.get('THREADS_APP_ID') || this.config.get('META_APP_ID');
    const appSecret = this.config.get('THREADS_APP_SECRET') || this.config.get('META_APP_SECRET');
    const redirectUri = this.config.get('THREADS_REDIRECT_URI') ||
      this.config.get('META_REDIRECT_URI')?.replace('facebook', 'threads');

    let workspaceId: string;
    let userId: string;
    try {
      const decoded = verifyOAuthState('threads', state);
      workspaceId = decoded.workspaceId;
      userId = decoded.userId;
    } catch {
      throw new BadRequestException('Invalid state parameter');
    }

    // Exchange code for access token
    let accessToken: string;
    let threadUserId: string;
    this.logger.log(`[Threads OAuth] appId=${appId} redirectUri=${redirectUri}`);
    try {
      const tokenRes = await axios.post(
        'https://graph.threads.net/oauth/access_token',
        new URLSearchParams({
          client_id: appId,
          client_secret: appSecret,
          code,
          grant_type: 'authorization_code',
          redirect_uri: redirectUri,
        }).toString(),
        { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
      );
      accessToken = tokenRes.data.access_token;
      threadUserId = String(tokenRes.data.user_id);
      this.logger.log(`[Threads OAuth] Token exchange success — userId from token: ${threadUserId}`);
    } catch (err: any) {
      this.logger.error(`[Threads OAuth] Token exchange FAILED — ${JSON.stringify(err?.response?.data ?? err?.message)}`);
      throw new BadRequestException('Threads token exchange failed: ' + JSON.stringify(err?.response?.data));
    }

    // Verify real user ID directly from Threads API — token user_id can differ
    try {
      const meRes = await axios.get('https://graph.threads.net/v1.0/me', {
        params: { fields: 'id,username', access_token: accessToken },
      });
      const realUserId = String(meRes.data.id);
      this.logger.log(`[Threads OAuth] Real userId from /me: ${realUserId} (token had: ${threadUserId})`);
      threadUserId = realUserId;
    } catch (meErr: any) {
      this.logger.warn(`[Threads OAuth] Could not fetch /me, using token userId: ${threadUserId}`);
    }

    // Get long-lived token
    let longLivedToken: string;
    try {
      const llRes = await axios.get('https://graph.threads.net/access_token', {
        params: {
          grant_type: 'th_exchange_token',
          client_secret: appSecret,
          access_token: accessToken,
        },
      });
      longLivedToken = llRes.data.access_token;
    } catch {
      longLivedToken = accessToken;
    }

    // Get profile info
    let username = 'Threads User';
    try {
      const profileRes = await axios.get(`https://graph.threads.net/v1.0/me`, {
        params: { fields: 'id,username,name', access_token: longLivedToken },
      });
      username = profileRes.data.username || profileRes.data.name || username;
    } catch (err) {
      this.logger.error('Failed to fetch Threads profile', err);
    }

    const account = await this.prisma.socialAccount.upsert({
      where: { workspaceId_platform_accountId: { workspaceId, platform: 'THREADS', accountId: threadUserId } },
      update: { accountName: username, accessToken: this.encryptToken(longLivedToken), isActive: true },
      create: { workspaceId, platform: 'THREADS', accountId: threadUserId, accountName: username, accessToken: this.encryptToken(longLivedToken), isActive: true },
    });

    this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'THREADS' });

    return { success: true, connectedAccounts: [account], message: `Connected @${username} on Threads` };
  }

  async setThreadsTokenManually(workspaceId: string, rawToken: string) {
    // Verify the token works by calling /me on Threads API
    let userId: string;
    let username: string;
    try {
      const meRes = await axios.get('https://graph.threads.net/v1.0/me', {
        params: { fields: 'id,username', access_token: rawToken },
      });
      userId = String(meRes.data.id);
      username = meRes.data.username || 'Threads User';
    } catch (err: any) {
      throw new BadRequestException('Token verification failed: ' + JSON.stringify(err?.response?.data ?? err?.message));
    }

    const account = await this.prisma.socialAccount.upsert({
      where: { workspaceId_platform_accountId: { workspaceId, platform: 'THREADS', accountId: userId } },
      update: { accountName: username, accessToken: this.encryptToken(rawToken), isActive: true },
      create: { workspaceId, platform: 'THREADS', accountId: userId, accountName: username, accessToken: this.encryptToken(rawToken), isActive: true },
    });

    this.posthog.capture(workspaceId, 'social_account_connected', { platform: 'THREADS' });
    this.logger.log(`[Threads] Manual token set for user ${userId} (@${username})`);
    return { success: true, accountId: userId, username };
  }

  async publishToThreads(postId: string) {
    const post = await this.prisma.post.findUnique({
      where: { id: postId },
      include: { socialAccount: true },
    });
    if (!post || !post.socialAccount?.accessToken) throw new BadRequestException('Post or account not found');

    try {
      const accessToken = this.decryptToken(post.socialAccount.accessToken);
      const userId = post.socialAccount.accountId;

      this.logger.log(`[Threads] Publishing post ${postId} for user ${userId}`);

      // Determine media type
      const firstMedia = post.mediaUrls?.[0];
      const isVideo = firstMedia ? this.isVideoUrl(firstMedia) : false;
      const mediaType = firstMedia ? (isVideo ? 'VIDEO' : 'IMAGE') : 'TEXT';

      // Step 1: Create container — send as JSON body (required for video)
      // Threads limit: 500 characters
      const threadsText = post.content.length > 500
        ? post.content.slice(0, 497) + '...'
        : post.content;

      const body: any = {
        media_type: mediaType,
        text: threadsText,
        access_token: accessToken,
      };
      if (isVideo && firstMedia)  body.video_url  = firstMedia;
      if (!isVideo && firstMedia) body.image_url  = firstMedia;

      this.logger.log(`[Threads] Container body: ${JSON.stringify({ ...body, access_token: '***' })}`);

      let containerRes: any;
      try {
        containerRes = await axios.post(
          `https://graph.threads.net/v1.0/${userId}/threads`,
          body,
          { headers: { 'Content-Type': 'application/json' } }
        );
      } catch (containerErr: any) {
        const detail = JSON.stringify(containerErr?.response?.data ?? containerErr?.message);
        this.logger.error(`[Threads] Container creation failed: ${detail}`);
        throw new Error(`Threads container error: ${containerErr?.response?.data?.error?.message || detail}`);
      }

      const creationId = containerRes.data.id;
      this.logger.log(`[Threads] Container created: ${creationId}`);

      // Step 2: For video, poll until FINISHED (max 90s)
      if (isVideo) {
        for (let i = 0; i < 18; i++) {
          await new Promise(r => setTimeout(r, 5000));
          const statusRes = await axios.get(
            `https://graph.threads.net/v1.0/${creationId}`,
            { params: { fields: 'status,error_message', access_token: accessToken } }
          );
          const status = statusRes.data.status;
          this.logger.log(`[Threads] Container ${creationId} status: ${status}`);
          if (status === 'FINISHED') break;
          if (status === 'ERROR' || status === 'EXPIRED') {
            throw new Error(`Threads video processing failed (${status}): ${statusRes.data.error_message || 'unknown'}`);
          }
          if (i === 17) throw new Error('Threads video processing timed out after 90 seconds');
        }
      }

      // Step 3: Publish
      this.logger.log(`[Threads] Publishing container ${creationId}`);
      const publishRes = await axios.post(
        `https://graph.threads.net/v1.0/${userId}/threads_publish`,
        { creation_id: creationId, access_token: accessToken },
        { headers: { 'Content-Type': 'application/json' } }
      );

      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'PUBLISHED', externalId: publishRes.data.id },
      });

      this.logger.log(`[Threads] Published successfully: ${publishRes.data.id}`);
      return { success: true, postId: publishRes.data.id };

    } catch (err: any) {
      const errorMessage = err?.response?.data?.error?.message || err?.message || 'Failed to publish to Threads';
      this.logger.error(`[Threads] Publish failed for post ${postId}: ${errorMessage}`);
      await this.prisma.post.update({
        where: { id: postId },
        data: { status: 'FAILED', errorMessage },
      });
      throw new BadRequestException(errorMessage);
    }
  }

}
