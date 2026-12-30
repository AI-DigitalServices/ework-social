import { CookieSettingsLink } from '@/components/consent/CookieConsent';

const PERMISSIONS: [string, string, string][] = [
  ['Facebook and Instagram', 'public_profile, pages_show_list, pages_read_engagement, pages_read_user_content, pages_manage_posts, pages_manage_engagement, pages_manage_metadata, pages_messaging, business_management, instagram_basic, instagram_content_publish, instagram_manage_messages', 'to list your Pages and Instagram accounts, publish your posts, and show and answer comments and messages.'],
  ['LinkedIn profile', 'openid, profile, email, w_member_social', 'to identify your profile and publish your posts.'],
  ['LinkedIn Company Pages', 'w_organization_social, r_organization_social, rw_organization_admin', 'to list the Pages you manage, and publish to and read activity on them.'],
  ['X (Twitter)', 'tweet.read, tweet.write, users.read, offline.access', 'to identify your account, publish posts and replies, read mentions, and stay connected.'],
  ['TikTok', 'user.info.basic, video.publish, video.upload', 'to identify your account and publish your videos.'],
  ['Threads', 'threads_basic, threads_content_publish', 'to identify your account and publish your posts.'],
  ['YouTube', 'userinfo.profile, userinfo.email, youtube.readonly, youtube.upload', 'to identify your channel and upload your videos.'],
  ['Google Business Profile', 'business.manage', 'to list your locations and publish posts to the ones you choose.'],
  ['Bluesky', 'your handle and an app password', 'to publish your posts. Bluesky lets you create an app password and remove it at any time, so we never need your main password.'],
];

const PROVIDERS: [string, string][] = [
  ['Hosting and storage', 'Vercel (website and app), Railway (application servers), Supabase (database and media files)'],
  ['AI features', 'Anthropic (writing, reply suggestions and the AI Agent), OpenAI and Google Gemini (images and search), Voyage AI (search across your saved brand notes)'],
  ['Payments', 'Paystack, PayPal and Lemon Squeezy, depending on your currency'],
  ['Email', 'Resend'],
  ['Mobile notifications', 'Expo'],
  ['Error monitoring', 'Sentry'],
  ['Analytics', 'Google Analytics and Tag Manager, PostHog, Microsoft Clarity'],
  ['Partner referrals', 'Tolt'],
  ['Sign-in', 'Google, if you choose Google Sign-In'],
];

export default function PrivacyPage() {
  const sectionStyle = { color: '#6B8299', fontSize: 15, lineHeight: 1.8 } as const;
  const h2Style = { fontFamily: 'Libre Baskerville, serif', fontSize: 20, fontWeight: 700, color: '#F0F6FF', marginBottom: 12 } as const;
  const wrapStyle = { marginBottom: 36 } as const;
  const linkStyle = { color: '#3B82F6' } as const;

  const stringSections = [
    {
      title: '1. Information We Collect',
      content: `We collect information you provide directly to us when you create an account, including your name, email address, and agency/workspace name. We also collect information about your use of our services, including the social media accounts you connect, the posts and media you create, the contacts you keep in our CRM, and the comments and direct messages that arrive in your Engagement Hub. Payments are handled by our payment providers.`
    },
    {
      title: '2. How We Use Your Information',
      content: `We use the information we collect to provide, maintain, and improve our services; process transactions and send related information; send technical notices and support messages; respond to your comments and questions; and send marketing communications (you may opt out at any time).`
    },
    {
      title: '3. Social Media Integrations',
      content: `When you connect social media accounts (Facebook, Instagram, LinkedIn, etc.) to eWork Social, we access your social media data solely to provide our scheduling and management services. We do not sell your social media data to third parties. Access tokens are stored securely and encrypted. You can revoke access at any time from your Settings page or directly from the social platform.`
    },
    {
      title: '4. Data Storage and Security',
      content: `Your data is stored on secure servers. We use industry-standard encryption to protect your personal information. We retain your data for as long as your account is active or as needed to provide services. You may request deletion of your account and all associated data at any time from Settings → Profile → Danger Zone.`
    },
    {
      title: '5. Data Sharing',
      content: `We do not sell, trade, or rent your personal information to third parties. We share information with the service providers that help us run the platform. They are listed in section 15, with what each one does.`
    },
    {
      title: '6. Cookies',
      content: `We use essential cookies and browser storage to keep you signed in and remember your settings. We also use analytics and marketing tools to understand how our website and app are used and which campaigns or partners bring visitors. These tools are listed in section 15, and we load them only if you accept them in our cookie banner. You can change your choice at any time with the Cookie settings link at the bottom of this page.`
    },
    {
      title: '7. Your Rights',
      content: `You have the right to access, update, or delete your personal information at any time. You may also request a copy of your data or opt out of marketing communications. To exercise these rights, contact us at privacy@eworksocial.com. If you are in the EU, EEA or UK, see also section 16.`
    },
    {
      title: "8. Children's Privacy",
      content: `eWork Social is not directed to children under 18. We do not knowingly collect personal information from children under 18.`
    },
    {
      title: '9. Changes to This Policy',
      content: `We may update this Privacy Policy from time to time. We will notify you of any changes by posting the new policy on this page and updating the "Last updated" date.`
    },
  ];

  return (
    <div style={{ minHeight: '100vh', background: '#080C14', fontFamily: "'Inter', sans-serif", padding: '60px 24px' }}>
      <style>{`@import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Libre+Baskerville:wght@700&display=swap'); * { box-sizing: border-box; } a { color: #3B82F6; }`}</style>
      <div style={{ maxWidth: 760, margin: '0 auto' }}>
        <a href="/" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, textDecoration: 'none', marginBottom: 48 }}>
          <img src="/icon.png" alt="eWork Social" style={{ width: 32, height: 32, borderRadius: 8, objectFit: 'cover' }} />
          <span style={{ fontFamily: 'Libre Baskerville, serif', fontWeight: 700, fontSize: 16, color: '#fff' }}>eWork Social</span>
        </a>

        <h1 style={{ fontFamily: 'Libre Baskerville, serif', fontSize: 36, fontWeight: 700, color: '#F0F6FF', marginBottom: 8 }}>Privacy Policy</h1>
        <p style={{ color: '#4A6080', fontSize: 14, marginBottom: 48 }}>Last updated: 30 December 2026</p>

        {/* Sections 1–9: unchanged from original */}
        {stringSections.map((section, i) => (
          <div key={i} style={wrapStyle}>
            <h2 style={h2Style}>{section.title}</h2>
            <p style={sectionStyle}>{section.content}</p>
          </div>
        ))}

        {/* Section 10: Meta Platform Data — added for Meta App Review compliance */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>10. Meta Platform Data</h2>
          <p style={sectionStyle}>
            eWork Social integrates with Meta&apos;s platforms (Facebook and Instagram) through the Meta Platform API.
            When you connect your Facebook Pages or Instagram Business Accounts, we access data including page posts,
            comments, direct messages, and engagement metrics solely to provide scheduling, publishing, and
            auto-response services. The permissions we ask for are
            listed in section 14. We store the comments and direct messages you receive so that we can show them in your
            Engagement Hub, suggest replies, send the automatic replies you set up, and link conversations to your contacts. Our use of Meta Platform Data
            is governed by the{' '}
            <a href="https://developers.facebook.com/terms/" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Meta Platform Terms
            </a>
            {' '}and we comply with Meta&apos;s Platform Policies. You may revoke eWork Social&apos;s access to your
            Facebook or Instagram account at any time via Facebook Settings &rarr; Security and Login &rarr; Apps and Websites.
          </p>
        </div>

        {/* Section 11: YouTube API Services — required by Google OAuth verification */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>11. YouTube API Services</h2>
          <p style={sectionStyle}>
            eWork Social uses YouTube API Services to enable users to schedule and publish video content to their
            YouTube channels. When you connect your YouTube account, we access the following data solely to provide
            content scheduling and publishing services:
          </p>
          <ul style={{ ...sectionStyle, paddingLeft: 24, marginTop: 12, marginBottom: 12 }}>
            <li style={{ marginBottom: 6 }}>Your YouTube channel identity and basic channel information</li>
            <li style={{ marginBottom: 6 }}>Upload permissions to publish video content on your behalf</li>
            <li style={{ marginBottom: 6 }}>Playlist and video metadata needed to manage scheduled content</li>
          </ul>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            We request only the minimum YouTube API scopes necessary to deliver these features
            (including <strong style={{ color: '#8BA0BC' }}>youtube.upload</strong> and <strong style={{ color: '#8BA0BC' }}>youtube.readonly</strong>).
            We do not store video content on our servers beyond the point of upload to YouTube.
            YouTube user data is used exclusively to provide the scheduling and publishing feature you requested
            and is never used for advertising, sold to third parties, or shared with data brokers or information resellers.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Google user data and AI:</strong> eWork Social uses AI features
            (powered by Anthropic&apos;s Claude) to assist with caption writing and reply suggestions.
            Google user data obtained via YouTube API Services — including your channel data and any
            associated content — is <strong style={{ color: '#C0D0E0' }}>never</strong> used to train, develop,
            or improve any AI or machine learning model, whether personalized or non-personalized.
            Google user data is used solely to provide the specific user-facing features visible in your
            eWork Social dashboard.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Limited Use compliance:</strong> eWork Social&apos;s use and
            transfer of information received from Google APIs to any other app will adhere to the{' '}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
          <p style={sectionStyle}>
            Our use of YouTube API Services is subject to the{' '}
            <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              YouTube Terms of Service
            </a>
            {' '}and{' '}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google&apos;s Privacy Policy
            </a>
            . You may revoke eWork Social&apos;s access to your YouTube account at any time from your eWork Social
            Settings page (Settings → Social Accounts → Disconnect YouTube) or directly via{' '}
            <a href="https://security.google.com/settings/security/permissions" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google Security Settings
            </a>
            .
          </p>
        </div>

        {/* Section 12: Google Business Profile — required by Google OAuth verification (business.manage) */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>12. Google Business Profile</h2>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            eWork Social lets you publish posts to your Google Business Profile locations. When you choose to connect
            Google Business Profile, we ask Google for permission using the{' '}
            <strong style={{ color: '#8BA0BC' }}>https://www.googleapis.com/auth/business.manage</strong> scope. We use it only to:
          </p>
          <ul style={{ ...sectionStyle, paddingLeft: 24, marginTop: 12, marginBottom: 12 }}>
            <li style={{ marginBottom: 6 }}>List the Business Profile accounts and locations you manage, so you can choose which to connect</li>
            <li style={{ marginBottom: 6 }}>Create posts on the locations you selected, immediately or at the time you schedule, when you ask us to</li>
          </ul>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>What we store:</strong> the name and identifier of each location you connect,
            your Google access and refresh tokens (encrypted), and the posts you create in eWork Social. We do not store your
            reviews, insights, photos or customer information from Google Business Profile, and we do not edit your business
            information or reply to reviews.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>How we use it:</strong> only to provide the posting feature you requested.
            Google Business Profile data is never sold, never used for advertising, and{' '}
            <strong style={{ color: '#C0D0E0' }}>never</strong> used to train, develop or improve any AI or machine learning
            model. We share it only with service providers that help us run the platform, under confidentiality obligations.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Your control:</strong> you can disconnect any location at any time from
            Settings → Social Accounts, which immediately deletes our stored tokens for it. You can also remove eWork Social&apos;s
            access from your{' '}
            <a href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google Account permissions
            </a>
            . To request deletion of your data, email privacy@eworksocial.com.
          </p>
          <p style={sectionStyle}>
            eWork Social&apos;s use and transfer of information received from Google APIs adheres to the{' '}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </div>

        {/* Section 13: Google Sign-In */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>13. Google Sign-In</h2>
          <p style={sectionStyle}>
            eWork Social offers Google Sign-In as an optional authentication method. When you sign in with Google,
            we access only your name and email address to create or link your account. This data is used solely for
            authentication and account management. We do not access your Gmail, Google Drive, Google Calendar, or
            any other Google service through the sign-in flow. Google Sign-In data (name and email) is never used
            to train AI or machine learning models and is never sold or shared with third parties for advertising
            purposes. eWork Social&apos;s use of Google Sign-In data adheres to the{' '}
            <a href="https://developers.google.com/terms/api-services-user-data-policy" target="_blank" rel="noopener noreferrer" style={linkStyle}>
              Google API Services User Data Policy
            </a>
            , including the Limited Use requirements.
          </p>
        </div>

        {/* Section 14: permissions per platform — keep in step with the scopes in social.service.ts and twitter-poller.service.ts */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>14. Permissions We Ask For</h2>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            When you connect an account, the platform shows you what we are asking for, and you decide whether to allow it.
          </p>
          <ul style={{ ...sectionStyle, paddingLeft: 24, marginTop: 12, overflowWrap: 'anywhere' }}>
            {PERMISSIONS.map(([name, scopes, why]) => (
              <li key={name} style={{ marginBottom: 10 }}>
                <strong style={{ color: '#C0D0E0' }}>{name}:</strong> {why} <span style={{ color: '#8BA0BC' }}>({scopes})</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Section 15: service providers — update whenever a provider is added or removed */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>15. Our Service Providers</h2>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            These companies process data for us. Which ones apply to you depends on the features you use.
          </p>
          <ul style={{ ...sectionStyle, paddingLeft: 24, marginTop: 12 }}>
            {PROVIDERS.map(([what, who]) => (
              <li key={what} style={{ marginBottom: 10 }}>
                <strong style={{ color: '#C0D0E0' }}>{what}:</strong> {who}
              </li>
            ))}
          </ul>
          <p style={{ ...sectionStyle, marginTop: 12 }}>
            When you use an AI feature, the text needed for that task is sent to the AI provider. This can include your brief,
            your posts, your brand notes, or a message you want a reply to. If you add your own AI key, your request goes to
            that provider under your own account with them. The social platforms you connect also receive the posts and
            replies you send through us.
          </p>
        </div>

        {/* Section 16: EU, EEA and UK — draft for legal review */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>16. If You Are in the EU, EEA or UK</h2>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Who is responsible:</strong> Jben Logistics (RC: 1940369), Lagos, Nigeria,
            decides how your account data is used. For the contacts, comments and messages you manage in eWork Social for
            yourself or your clients, you decide how that data is used and we process it for you.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Why we may use your data:</strong> to provide the service you signed up for
            (our contract with you), to keep it secure and improve it (our legitimate interests), to meet legal duties such as
            tax records, and with your consent where the law requires it. You can withdraw consent at any time.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Where your data goes:</strong> our team is in Nigeria, and some of our providers
            are in the United States and other countries, so your data may be processed outside the EU, EEA and UK. Email us to
            ask about the safeguards that apply to these transfers.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>How long we keep it:</strong> while your account is active. When you delete your
            account, we delete the data linked to it. Limited records may stay in backups for a short time, or where the law
            requires us to keep them.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>Your rights:</strong> you can ask us for a copy of your data, to correct or delete
            it, to limit how we use it, to object to its use, or to send it to you or another provider in a common format. Email
            privacy@eworksocial.com and we will reply within one month. You can also complain to the data protection authority
            where you live.
          </p>
          <p style={{ ...sectionStyle, marginBottom: 12 }}>
            <strong style={{ color: '#C0D0E0' }}>AI and decisions:</strong> AI drafts posts and suggests replies. We do not use it
            to make decisions about you that have legal or similarly serious effects.
          </p>
          <p style={sectionStyle}>
            <strong style={{ color: '#C0D0E0' }}>Business customers:</strong> if you need a data processing agreement (DPA), email
            privacy@eworksocial.com before you add your clients&apos; data.
          </p>
        </div>

        {/* Section 17: Contact Us */}
        <div style={wrapStyle}>
          <h2 style={h2Style}>17. Contact Us</h2>
          <p style={sectionStyle}>
            If you have any questions about this Privacy Policy, please contact us at privacy@eworksocial.com or visit our website at eworksocial.com.
          </p>
        </div>

        <div style={{ borderTop: '1px solid #1A2840', paddingTop: 32, marginTop: 48, textAlign: 'center' }}>
          <p style={{ color: '#2A3A52', fontSize: 13 }}>© 2026 eWork Social · A product of Jben Logistics (RC: 1940369) · Lagos, Nigeria · <a href="/terms">Terms of Service</a> · <CookieSettingsLink style={{ color: '#3B82F6', fontSize: 13, textDecoration: 'underline' }} /> · <a href="/">Home</a></p>
        </div>
      </div>
    </div>
  );
}
