// The in-app tutorial. Plain data so it is easy to keep current: each topic has steps, and a step may carry a link.
// Menu names inside Meta, Google and Salesforce change now and then; the steps say what to look for rather than exact clicks.
window.GUIDE = [
  { id: 'start', title: 'Start here', intro: 'Lumen reads your numbers from the places you already use and keeps them on this computer. Every source is optional, and you can add them in any order.',
    steps: [
      ['Try it with demo data', 'The Demo workspace shows exactly how Lumen looks. Make a new workspace (Settings → Workspaces) for your real accounts; one workspace per business or client keeps numbers separate.'],
      ['Add a source', 'Sources → pick a card → Connect & sync. Lumen tests the connection first and tells you in plain words what is wrong if it fails.'],
      ['Keys stay put', 'Tokens and secrets are encrypted with this computer’s keychain. Lumen never shows them again, and the window itself has no internet access. Only the app’s background process talks to Meta, Google, Salesforce and your AI.'],
      ['Overview vs Analytics', 'Overview adds up what you spend (Meta + Google Ads). Analytics shows what happened after the click: GA4, YouTube and Salesforce. They are kept apart on purpose so nothing is counted twice.']
    ] },
  { id: 'meta', title: 'Meta (Facebook + Instagram ads)', intro: 'Lumen needs your ad account ID and a long-lived access token.',
    steps: [
      ['Register as a developer', 'developers.facebook.com → Get started. This is a one-time step for your Facebook login.', 'https://developers.facebook.com/'],
      ['Create an app', 'My Apps → Create app → choose the Business / “Other” type. Leave it in Development mode; that is fine for your own accounts.'],
      ['Create a System User', 'Meta Business Settings → Users → System users → Add. A system user’s token does not expire like a personal one.', 'https://business.facebook.com/settings/system-users'],
      ['Give it your ad account', 'Select the system user → Add assets → Ad accounts → switch on your ad account (view access is enough for reporting).'],
      ['Generate the token', 'Generate new token → pick your app → tick ads_read → Never expires if offered. Copy it straight into Lumen; do not paste it into chats or documents.'],
      ['Find the ad account ID', 'In Ads Manager the URL contains act=1234567890. The number is the ID. Paste just the number.'],
      ['Later, for posting and ad changes', 'Also tick ads_management, pages_manage_posts, pages_read_engagement, instagram_basic, instagram_content_publish and business_management, and assign your Pages and Instagram account to the system user. Reporting works without them.']
    ] },
  { id: 'ads', title: 'Managing ads', intro: 'The Ads tab lists your campaigns, ad sets and ads with results, and lets you change them without opening Meta’s Ads Manager.',
    steps: [
      ['Permission', 'Reporting only needs ads_read. Changing things needs ads_management on the token, and the system user must have Manage campaigns (full control) on the ad account. Business Settings → System users → Add assets → Ad accounts → turn on Manage campaigns, then generate a new token with ads_management ticked. Then Sources → Edit on Meta Ads and paste it.', 'https://business.facebook.com/settings/system-users'],
      ['Reading the table', 'Click the arrow beside a campaign to see its ad sets and ads. The numbers follow the date range at the top. Results counts leads and purchases the way Overview does.'],
      ['Turn on / pause', 'Use the switch. Turning something on shows you how much it can spend per day and asks you to confirm.'],
      ['Budgets', 'Use the ⋯ menu → Edit daily budget. Large jumps ask you to type the new amount. Lumen refuses anything above your daily limit in Settings → Ad safety. Campaigns with a lifetime budget are edited in Ads Manager.'],
      ['New campaign', 'New campaign builds a campaign, one ad set and one ad, all paused. Describe it to the AI to fill the form, then check every field. Pick locations with the search box (cities use the radius). Lead campaigns need your Meta Pixel ID; otherwise use Traffic.'],
      ['Review, then turn on', 'Open the new campaign in Ads Manager if you want to see Meta’s preview, then switch it on in Lumen. Meta may hold it in review for a while before it delivers.'],
      ['Undo and history', 'Every change is logged on the Activity tab with what it was before. Status, name, budget and end-date changes can be undone with one click.'],
      ['Duplicate and archive', 'Duplicate makes a paused copy of a campaign. Archive stops delivery and hides it; restoring is done in Ads Manager.'],
      ['Not included yet', 'Lifetime budgets, bid caps, custom audiences, lead forms, video and carousel ads, catalog sales, and editing targeting on existing ad sets. Use Ads Manager for those.']
    ] },
  { id: 'posting', title: 'Posting to Facebook & Instagram', intro: 'The Calendar tab writes, schedules and publishes posts. It needs a token that is allowed to post, which is a bigger permission than the reporting token.',
    steps: [
      ['What you need', 'A Facebook Page you manage, and for Instagram a professional (Business or Creator) account linked to that Page.'],
      ['Reuse your system user', 'Meta Business Settings → System users → your Lumen user → Add assets: add the Page (Create content / Full control) and the Instagram account.', 'https://business.facebook.com/settings/system-users'],
      ['Generate a posting token', 'Generate new token → your app → tick pages_manage_posts, pages_read_engagement, pages_show_list, instagram_basic and instagram_content_publish (add business_management if asked). In Development mode this works for assets you own without app review.'],
      ['Find the Page ID', 'Open the Page → About → Page transparency, or look in the Page URL. Numbers only.'],
      ['Connect it', 'Sources → Posting → Facebook & Instagram posting → paste the Page ID and token → Connect. Lumen checks the Page and tells you which Instagram account it found.'],
      ['Facebook scheduling', 'If a post is 10 minutes to 30 days away, Lumen hands it to Meta, which publishes it even if Lumen is closed. Anything else is published by Lumen at the time.'],
      ['Instagram scheduling', 'Instagram does not accept scheduled posts through the API, so Lumen publishes them at the time and must be open then. If Lumen was closed for over an hour past the time, it marks the post Missed instead of posting late; open it and choose Post now.'],
      ['Photos', 'Instagram needs a JPEG photo. Lumen converts PNGs for you. For a local photo it stores a hidden copy on your Page so Instagram can fetch it. If that fails, use the public image URL box instead.'],
      ['Safety', 'Nothing posts without you pressing Schedule or Post now (Post now asks to confirm). The AI only drafts captions for you to edit; it never posts. Scheduled posts can be unscheduled any time, which cancels them with Meta.'],
      ['Not included yet', 'Videos, Stories, Reels, carousels and editing posts after they are published.']
    ] },
  { id: 'conversions', title: 'What counts as a conversion', intro: 'Lumen only counts real conversions, and the Conversions page shows exactly what each source counts and anything that looks wrong. It never changes anything in Meta, GA4 or Google Ads.',
    steps: [
      ['Meta', 'Meta reports one lead under several names (website pixel, instant form, the “lead” total). Lumen counts each kind of conversion once. By default it counts what your ad sets are optimized for (for example Leads). Clicks, landing page views, engagement, video views and funnel steps like View Content never count, even when Ads Manager calls them “Results” for a Traffic campaign.'],
      ['Two events for one sign-up', 'If your sign-up fires both Lead and Complete Registration, counting both would count every sign-up twice. Lumen counts one by default and shows the other as “reported but not counted”. Tick it only if it is a different conversion.'],
      ['Google Analytics', 'Lumen counts your key events except ones that fire on ordinary browsing (page_view, session_start, scroll, click…). It warns when a key event fires in more than half of all sessions, which usually means it fires on page load instead of on the confirmation step.'],
      ['Google Ads', 'Google’s Conversions column includes every primary conversion action. Lumen leaves out primary actions that aren’t conversions (page views, engagement, outbound clicks) and warns about lead actions that count every conversion after a click.'],
      ['Change it', 'On the Conversions page, tick what should count and press Save, or Use automatic. Lumen re-syncs that source in the background so past days use the new rule too.']
    ] },
  { id: 'reviews', title: 'Google reviews', intro: 'Your star rating, total reviews, new reviews in the selected dates and the latest reviews for each location, on the Overview.',
    steps: [
      ['Make an API key', 'In Google Cloud Console (any project, the one from Google sign-in works): APIs & Services → Library → turn on “Places API (New)”. Then Credentials → Create credentials → API key. Restrict it to the Places API (New) and leave application restrictions off.', 'https://console.cloud.google.com/apis/library/places.googleapis.com'],
      ['Add your locations', 'Sources → Reputation → Google reviews. Paste the key and list your locations one per line, as a name and city (“Lyte Fiber, Kingsville TX”) or a Place ID. Lumen looks each one up and shows what it found when you press Test.'],
      ['What you get', 'Google shares the rating, the total count and up to five recent reviews per location this way. Lumen saves the count every day, so “new in this window” and trends start filling in from your first sync.'],
      ['Cost', 'Lumen asks a few times a day per location, which normally stays inside Google’s free monthly usage. Check Google Maps Platform pricing for your account.'],
      ['Every review, and replying', 'Google’s Business Profile API returns every review and lets you reply, but Google has to approve access first (a request form in Google Cloud). If you get approved, Lumen can be extended to use it.']
    ] },
  { id: 'report', title: 'Customize the dashboard and export a PDF', intro: 'Make the Overview yours and share it as a report.',
    steps: [
      ['Customize', 'Overview → Customize. Tick the sections you want, move them up and down, put the sidebar on the right, below or hide it, and choose the headline numbers and the Meta and Google Analytics tiles. It is saved for each workspace; Reset to default puts it back.'],
      ['Export PDF', 'Overview, Analytics and Conversions each have Export PDF. Lumen saves what is on screen as a clean, light, landscape report with the dates and page numbers, then opens it. Pick the breakdown tabs you want before exporting.'],
      ['Data health', 'Sources → Data health shows when each source last synced, whether its token still works and when it expires. Lumen keeps sources up to date in the background while it is open (Settings → Syncing).']
    ] },
  { id: 'inbox', title: 'Inbox (Messenger + Instagram DMs)', intro: 'The Inbox tab shows your Page’s Messenger and Instagram conversations and lets the AI draft replies. Nothing is ever sent until you read it and press Approve & send.',
    steps: [
      ['Add messaging permissions', 'It uses the same “Facebook & Instagram posting” source. Meta Business Settings → System users → your Lumen user → make sure the Page has the Messages (or Full control) task, then Generate new token and tick pages_messaging, pages_manage_metadata, pages_read_engagement, pages_show_list, instagram_basic and instagram_manage_messages, plus the posting ones you already use.', 'https://business.facebook.com/settings/system-users'],
      ['Paste the new token', 'Sources → Facebook & Instagram posting → Edit → paste the token → Save. Your posting keeps working with the new token.'],
      ['Let Instagram share messages', 'In the Instagram app: Settings → Messages and story replies → Message controls → Connected tools → turn on Allow access to messages. Without it, Instagram conversations stay empty.'],
      ['Write your reply notes', 'Inbox → Reply notes. The AI only uses these notes and the conversation: plans and prices, service areas, hours, sign-up links, who handles billing and outages, and your tone. When the notes don’t cover a question, it writes a holding reply and flags it for you.'],
      ['Reply', 'Pick a conversation, press Draft with AI (add a note like “offer a callback” if you want), edit the text, then Approve & send. Lumen shows exactly what will go out and to whom before it sends. Drafts are saved as you type.'],
      ['Meta’s reply windows', 'You can reply within 24 hours of their last message. From 24 hours to 7 days, Lumen sends with Meta’s Human Agent tag, which Meta allows because a person approves every reply. After 7 days Meta blocks replies until they message again; Lumen shows this on each conversation.'],
      ['What you’ll see', 'Meta only shares the latest 20 messages of each conversation, and photos, stickers and story replies show as a placeholder (Open in Meta shows them). Lumen checks for new messages every couple of minutes while it is open; the red number on Inbox counts people waiting on a reply.'],
      ['Sending to customers needs App Review', 'While your Meta app is in Development mode, Meta only lets it message the app’s own admins, developers and testers. To reply to customers from Lumen, the app needs App Review for pages_messaging (and instagram_manage_messages for Instagram), Business Verification, and to be switched to Live. Until then, use Copy & open in Meta: Lumen copies your approved reply and opens the conversation in Business Suite, where you paste it (⌘V) and send.', 'https://developers.facebook.com/docs/app-review'],
      ['Sent log', 'Inbox → Sent lists every reply sent or copied from Lumen, including any Meta refused and why.']
    ] },
  { id: 'google', title: 'Google sign-in (Analytics, Ads, YouTube)', intro: 'One Google sign-in powers all three. You create a small private “OAuth client” once; it takes about ten minutes and never costs anything.',
    steps: [
      ['Make a Cloud project', 'console.cloud.google.com → New project (name it Lumen).', 'https://console.cloud.google.com/projectcreate'],
      ['Turn on the APIs', 'APIs & Services → Library. Enable: Google Analytics Data API, Google Ads API, YouTube Data API v3, YouTube Analytics API. If a connector later says an API “has not been used”, this is the step that was missed.', 'https://console.cloud.google.com/apis/library'],
      ['Set up the consent screen', 'APIs & Services → OAuth consent screen (may be called Google Auth Platform). Choose External, fill the app name and your email, and add yourself as a test user.'],
      ['Stop the 7-day expiry', 'While the app is in “Testing”, Google ends your sign-in every 7 days. Click Publish app (Production). You do not need verification for personal use; you will just see a “Google hasn’t verified this app” screen when you sign in. Choose Advanced → Continue.'],
      ['Create the client', 'Credentials → Create credentials → OAuth client ID → application type Desktop app. Copy the client ID and client secret.', 'https://console.cloud.google.com/apis/credentials'],
      ['Sign in from Lumen', 'Sources → Google card → paste the client ID and secret → Save → Sign in with Google. Use the Google account that can see your Analytics property, Ads account and YouTube channel. Your browser opens, you approve, and you return to Lumen.']
    ] },
  { id: 'ga4', title: 'Google Analytics 4', intro: 'Pulls sessions, engaged sessions, key events and revenue by channel and by campaign.',
    steps: [
      ['Finish the Google sign-in first', 'See “Google sign-in” above.'],
      ['Find the property ID', 'analytics.google.com → Admin → Property settings → Property ID. It is a number, not the G-XXXX measurement ID.', 'https://analytics.google.com/'],
      ['Add it', 'Sources → Google Analytics 4 → paste the number → Connect & sync.'],
      ['Matching GA4 to Meta', 'Analytics lines up GA4 campaigns with ad campaigns by name. For a clean match, make your ads’ utm_campaign value the same as the campaign name. Differences are normal (GA4 counts site actions; Meta counts its own attribution window), but big gaps are worth a look.']
    ] },
  { id: 'google-ads', title: 'Google Ads', intro: 'Daily campaign performance, including YouTube video campaigns.',
    steps: [
      ['Finish the Google sign-in first', 'See “Google sign-in” above.'],
      ['Get a developer token', 'In a Google Ads manager account: Tools → API Center → apply for a developer token. Basic access is enough. A token that only has “test account” access cannot read real accounts; it needs Basic access approved.', 'https://ads.google.com/aw/apicenter'],
      ['Find the customer ID', 'The 10-digit number at the top right of Google Ads (123-456-7890).'],
      ['Manager accounts', 'If you sign in through a manager (MCC) account, put the manager’s ID in the Manager ID box too.'],
      ['If it says the version is retired', 'Google Ads versions sunset about once a year. Type a newer one (for example v25) into the API version box.']
    ] },
  { id: 'youtube', title: 'YouTube', intro: 'Your channel’s daily views, watch time, subscribers, likes, comments and top videos. (Paid YouTube ads appear under Google Ads.)',
    steps: [
      ['Finish the Google sign-in first', 'Sign in with the Google account that owns the channel.'],
      ['Add it', 'Sources → YouTube → Connect & sync. There is nothing to type.'],
      ['Brand accounts', 'If the channel belongs to a Brand Account, pick that channel on Google’s account-chooser screen when you sign in.']
    ] },
  { id: 'salesforce', title: 'Salesforce reports', intro: 'Runs the reports you pick and shows their latest results. Dashboards are made of reports, so choose the reports behind the dashboard you care about.',
    steps: [
      ['Create an app for Lumen', 'Setup → App Manager → New External Client App (or Connected App). Turn on OAuth and the scope “Manage user data via APIs (api)”.'],
      ['Allow the client-credentials flow', 'Enable the Client Credentials Flow and choose a “Run As” user. That user needs access to the reports, so an integration user with read access is ideal. Lumen only reads reports.'],
      ['Copy the keys', 'Copy the Consumer Key and Consumer Secret into Lumen.'],
      ['Instance URL', 'Your My Domain address, like https://yourcompany.my.salesforce.com (no trailing path).'],
      ['Report IDs', 'Open a report: the URL looks like …/Report/00O5e000001AbCdEAK/view. Copy the 00O… part. Add several separated by commas.'],
      ['Sharing', 'The Run As user must be able to see each report’s folder. “The requested resource does not exist” usually means it cannot.']
    ] },
  { id: 'ai', title: 'AI without an API key', intro: 'Ask Lumen can use an API key, or the signed-in Claude or Codex app already on your computer, which uses your normal plan instead of API credits.',
    steps: [
      ['Pick a provider', 'Settings → AI → choose Anthropic API key, Claude (signed-in CLI) or ChatGPT (signed-in Codex CLI).'],
      ['ChatGPT (Codex)', 'Easiest: the ChatGPT desktop app includes Codex, and Lumen finds and uses it with the account you’re signed in to there. No Terminal needed. (Or install Codex yourself with npm install -g @openai/codex and run codex once to sign in.)'],
      ['Claude (Claude Code)', 'The copy inside the Claude desktop app is signed in only for the app, so Claude Code needs its own one-time sign-in. Open Terminal, run curl -fsSL https://claude.ai/install.sh | bash, then run claude and sign in with your Claude account. After that Lumen finds it by itself.', 'https://docs.claude.com/en/docs/claude-code/setup'],
      ['Check it', 'Settings → AI → Check install shows where Lumen found it, then Send test confirms it’s signed in. If it lives somewhere unusual, paste its full path in “Where it is”. Plan usage limits still apply, and answers take a few seconds longer than with an API key.'],
      ['Locked down', 'Lumen runs either one in a read-only mode with no file or command access; it only gets the text Lumen sends.'],
      ['What the AI sees', 'Only a summary of the window you are looking at (totals, campaigns, GA4 and YouTube headline numbers). It cannot change anything.']
    ] },
  { id: 'fix', title: 'When something goes wrong', intro: 'Most problems are an expired token, a switched-off API, or an account that lacks access.',
    steps: [
      ['Meta says the token expired (190)', 'Generate a new system-user token, then Sources → Edit on the Meta source and paste it. Your history stays.'],
      ['Meta says deprecated version', 'Lumen pins a current API version. Update Lumen, or type the version into the API version box.'],
      ['Google says an API has not been used', 'Enable that API in your Cloud project (Google sign-in → Turn on the APIs).'],
      ['Google sign-in stopped working after a week', 'The consent screen is still in Testing. Publish it to Production, then sign in again.'],
      ['Numbers look off', 'Check the date range, the time zone of the ad account, and the attribution window in Ads Manager. Meta’s default is 7-day click and 1-day view.']
    ] }
];
