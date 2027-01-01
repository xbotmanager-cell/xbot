# XBOT Platform

WhatsApp bot platform: multi-session Baileys bot (369 commands) + pairing website
(xbot.lupinverse.site) in Swahili, monochrome xmonitor style.

## How it works
- Visitor opens website: account created automatically (no Google/email login),
  remembered in Supabase by device fingerprint + recovery code (survives cookie clear).
- Free trial days (default 3, admin editable), then pay HarakaPay Tanzania only.
- Bundles day/week/month (admin editable). 1 number free, extra numbers premium.
- Referral: invite link, referrer gets free days when invited person pays.
- Every place its own page: `/` home, `/pair`, `/bots`, `/bundles`, `/referral`,
  `/account`, `/admin`, `/receipt`.
- After payment: 3D receipt page (tilt + foil), paid number remembered on the
  account (`paid_number`, run `sql/002_paid_number.sql` on existing DB) and
  prefilled next time; account also recoverable by that number.
- Buttons (Baileys 7.3.0 nativeFlow): `.menu` sends XBOT image + INFO BOT
  caption, then a list to choose a category menu, with Ping/Alive below.
  EVERY command reply carries relevant buttons: Menu/Ping/Alive, category
  menu, repeat (dice/joke/...), Open link + Copy link for links, Copy for
  codes (uuid/password/hash). Tapping a button/list row runs that command.
  Owner: `.mode public|private`, `.buttons on|off`, `.antidelete on|off`
  (antidelete ON by default: deleted message/video/image/audio/document/
  status is resent to the paired/owner number with sender/chat info).
- Menu: XBOT image + INFO BOT tree caption (OWNER MICKNELLA, version, real
  command count, prefix, today, date, uptime, runtime) + categories tree.
  No follow-channel text under the menu. EVERY bot message carries
  forwarded-from-channel context (forwardingScore 999 +
  forwardedNewsletterMessageInfo) = "Forwarded many times" + View channel.
  Preview: `menu-preview.png` (regenerate: `python3 scripts/menu-preview.py`).
- Channels: every deployed bot auto-follows the main channel directly by JID
  (invite resolved once, JID/name stored in Supabase main_channel /
  follow_channels)
  (https://whatsapp.com/channel/0029VbEO2qH8V0trYvsxMw2W) and auto-reacts ❤️
  to its posts. Admin → Channels: add channels, click Follow = all live
  sessions follow + auto-react. Settings: `main_channel`, `follow_channels`,
  `auto_react` in Supabase (defaults in `src/config.js`).
- Media & downloaders (47 commands): `.vv` view-once reveal, `.tt` TikTok,
  `.ig` Instagram, `.fb` Facebook, `.twitter` X, `.yt` / `.ytaudio` / `.yts`
  YouTube, `.play` / `.songdl` / `.spotify` songs, `.videodl` / `.download`
  any link, `.screenshot` website. Converters: `.toaudio` `.tomp3` `.tovoice`
  `.tovideo` `.togif` `.tosticker` `.todocument` `.hd`, voice effects `.bass`
  `.deep` `.nightcore` `.robot` `.squirrel` and more (quote audio).
  Engine: yt-dlp + ffmpeg (`src/downloaders.js`). ffmpeg ships in
  node_modules; yt-dlp standalone binary is fetched once from GitHub
  releases on first download (no Python needed, works on Render).
  Public links only, 50 MB cap (`max_download_mb` setting), clear errors.
- Live games (super 3D modern, playable inside WhatsApp webview):
  `.games` list menu; `.ttt` `.chess` `.connect4` `.2048` `.snake`
  `.memory` `.mines` `.slots` `.roulette` `.blackjack` send an
  Open game button (cta_url webview) to `/games/<game>` hosted by the
  bot server (hub `/games`). `.ttt` also plays with number buttons
  directly in chat. Base URL from `games_base_url` setting or
  `site_domain` (default xbot.lupinverse.site).
- Admin panel on website: users, sessions, payments, bundles, trial, referral, settings, channels.
- Bot replies English, website Swahili. Nothing hardcoded: defaults in
  `src/config.js`, real settings in Supabase `xbot_settings`.

## Setup
1. Run `sql/001_xbot_schema.sql` in bot Supabase project SQL Editor (existing DB: also `sql/002_paid_number.sql`).
2. Env (important only):
```
SUPABASE_URL=https://plauirucfbipbzngeshc.supabase.co
SUPABASE_SERVICE_ROLE_KEY=
HARAKAPAY_API_KEY=
GROQ_API_KEY=
ADMIN_KEY=
PORT=3000
```
3. Build `npm install`, Start `npm start`.
