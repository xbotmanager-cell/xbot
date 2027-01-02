# XBOT Platform

WhatsApp bot platform: multi-session Baileys bot (1004 commands) + pairing website
(xbot.lupinverse.site) in Swahili, monochrome xmonitor style.

## How it works
- Visitor opens website: account created automatically (no Google/email login),
  remembered in Supabase by device fingerprint + recovery code (survives cookie clear).
- Free trial days (default 3, admin editable), then Pay (Tanzania mobile money only).
- Bundles day/week/month (admin editable). 1 number free, extra numbers premium.
- Referral: invite link, referrer gets free days when invited person pays.
- Every place its own page: `/` home, `/pair`, `/bots`, `/bundles`, `/referral`,
  `/account`, `/admin`, `/receipt`.
- After payment: 3D receipt page (tilt + foil), paid number remembered on the
  account (`paid_number`, run `sql/002_paid_number.sql` on existing DB) and
  prefilled next time; account also recoverable by that number.
- Buttons mode OFF by default (Baileys 7.3.0 nativeFlow): owner turns it on
  with `.buttons on`. When ON, `.menu` sends XBOT image + INFO BOT caption,
  then a list to choose a category menu, with Ping/Alive below, and every
  command reply carries relevant buttons. Tapping a button/list row runs
  that command. When OFF, replies are plain clean text/media.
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
- Live games (super 3D modern, live HTML card INSIDE the chat bubble —
  GenAIHtmlCardPrimitive via botForwardedMessage > richResponseMessage,
  `src/livecard.js`, own implementation on stock Baileys, no website):
  `.ttt` `.chess` `.connect4` `.2048` `.snake` `.memory` send a playable
  card in chat (WhatsApp Android renders it; iOS/Web do not). `.ttt` also
  plays with number buttons/text in chat as fallback. `.livegames` lists them.
  Live rendering unproven until a real phone test.
- GameX store (`src/gamex.js`, games.lupinverse.site, signed interlock, no
  key/env): `.games [search|psp|mods]` fetches 50, lists big titles first
  (GTA, Mortal Kombat, Spider-Man, God Hand, God of War), then PSP & mods,
  then the rest of the catalog; DLS/PUBG/CODM/eFootball are excluded from
  the list. Tap a list row to buy (`.buygame <id>`, numbered fallback when
  buttons are off); `.game`, `.gamelink` (super admin/empowered only),
  `.empower` / `.unempower` / `.empowered`.
- Anti + auto automation (`src/automation.js`, toggles per group/session in
  Supabase, run `sql/006_automation.sql` to seed defaults): antilink,
  antisticker/image/video/audio/voice-note/document/GIF/contact/location/
  poll/group-status/view-once/forward/bad-word/caps/long-text/spam/flood/
  tag/mention/group-mention/join, antibug ON by default (invisible-char,
  crash-text, executable bug files, mass-mention payloads: delete + kick
  sender when bot is group admin). Violations delete + warn, repeat warnings
  auto-kick at `.warnlimit`; bot owner (connected number) sets `.modaction
  warn|delete|kick`. Auto: read/typing/recording/react/view-status/
  react-status/bio/presence/reply, welcome/goodbye custom text, promote/
  demote notify, anti-call, anti-private, scheduled messages, reminders,
  daily settings auto-backup, analytics. Mass admin: `.kickall confirm`,
  `.kickcountry <code> confirm` (admins/owner/bot protected). Connected user
  can change bot name/image per session (`.setbotname`, `.setbotimage`,
  stored Supabase `session_branding`). 1004 commands incl. RPG (persistent
  profiles), Canvas/photo editing, Islamic, Sticker, Download categories.
- Admin panel on website: users, sessions, payments, bundles, trial, referral, settings, channels.
- Bot replies English, website Swahili. Nothing hardcoded: defaults in
  `src/config.js`, real settings in Supabase `xbot_settings`.

- `.pair <number>` in WhatsApp generates a pairing code directly in chat.
  One free trial per NUMBER ever (`xbot_used_numbers`, run
  `sql/005_used_numbers.sql`): trial days end -> session dies, and the same
  number cannot pair again free -- it must pay (website connect and `.pair`
  both enforce it; paid accounts pair normally).
- `.pay <day|week|month> [phone]` (alias `.buy`) sends a Pay USSD
  prompt to a Tanzania number only, confirms payment, extends days and
  sends a receipt in chat.

## Multi-service (many Render services, one Supabase)
- Run `sql/004_multi_service.sql` once. Deploy the same repo to as many
  Render services as needed; each gets its own env `SERVICE_ID=xbot-1`,
  `xbot-2`, ... (and optional `SERVICE_CAPACITY=50`), same Supabase env.
- Each service heartbeats into `xbot_services` every 15s. A session is
  leased to exactly one service (`xbot_sessions.service_id` +
  `lease_expires_at`, conditional-update claim, so no session ever runs on
  two services). New pairing is assigned to the least-loaded alive
  service; pairing code/QR is stored on the session row so the website
  works whichever service it hits. If a service dies, its leases expire
  (~45s) and another service takes its sessions over automatically.
- Admin overview shows every service (alive/dead, sessions, capacity);
  `GET /api/admin/services` too. Settings sync to all services every 15s;
  Admin channel Follow reaches every service's live sessions.
- Until `sql/004` runs, a service logs a warning and runs single-service
  exactly as before.

## Setup
1. Run `sql/001_xbot_schema.sql` in bot Supabase project SQL Editor (existing DB: also `sql/002_paid_number.sql`, `sql/003_processed_messages.sql`, `sql/004_multi_service.sql`, `sql/005_used_numbers.sql`, `sql/006_automation.sql`, `sql/007_smart_features.sql`).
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

## Smart commands (1054 total)
- AI: `.imagine` (Pollinations image), `.voiceai` (quote voice -> Groq Whisper
  -> AI -> voice reply), `.translatevoice <lang>`, `.memorychat`, `.aimemory show|forget`
- Media/tools: `.savestatus [number]`, `.ocr`, `.removebg`, `.stickerpack`,
  `.makepdf`, `.qrmenu`, `.convertfile <format>`
- Sound sticker: `.soundsticker` (quote a video, or image caption quoting
  audio) — native `audioStickerMessage` (field 134) via Baileys 7.3
  `{ sticker, sound }`, animated 512x512 WebP + Ogg Opus + EXIF sound-sha256
- Video notes (round PTV, quote a video): `.videonote` (this chat),
  `.videonoteto <number|group link|channel link>`, `.videonoteperson <number>`,
  `.videonotegroup <link>`, `.videonotechannel [link]`,
  `.sendvideonote person|group|channel <target>` (target sends owner-only)
- Group: `.checklink`, `.pollmaker <template> <question>`, `.groupstats`,
  `.bugmenu` (anti-bug protection menu only)
- View-once: `.vv` reveal in this chat, `.vv2` reveal to owner DM only
  (owner), owner reacting with any emoji to a view-once sends it to owner
  DM, `.autovv on|off` auto-reveal in same chat, `.autovv2 on|off`
  auto-reveal anywhere to owner DM (per-session, default OFF)
- Shop/birthdays: `.shop` (bundles, buy with `.pay`), `.rpgshop` (RPG items),
  `.addbirthday <name> <DD/MM>`, `.birthdays`, `.delbirthday`
- Search/sports: `.livescore [team]` (ESPN), `.moviesearch`, `.lyrics` (lyrics.ovh + LRCLIB)
- Channel: `.channelschedule 18:30 <text>` (owner), `.channelposts`, `.cancelchannelpost <id>`

## NSFW 18+ (adult only, DM only, OFF by default)

`.nsfwmenu` / `.nsfw` show the NSFW menu only after age confirmation:
`.nsfw on` (= I am 18+, stored per session+user in Supabase
`session_settings[sessionId].nsfw_confirmed_users`), `.nsfw off` removes it.
Never works in groups. Commands: `.nsfwwaifu`, `.nsfwneko`, `.nsfwtrap`,
`.nsfwblowjob` (waifu.pics NSFW anime images), `.nsfwvideo [search]`
(links only from Pornhub's public webmasters search API, curated search
links if down; minor/illegal/non-consensual searches refused and results
filtered), `.nsfwsticker [type]` (image converted to a WebP sticker) and
`.nsfwpack [type]` / `.nsfwstickerpack` (pack of 5 stickers). Total
commands: 1072.

## Xmirror (WhatsApp Mirror)

`.wa-mirror on` (owner) generates a password/key + private link
`xbot.lupinverse.site/wa-mirror/<number>/` (username = number) and kills
every command/auto feature except `.wa-mirror off`. Chats are mirrored to
Supabase encrypted (PBKDF2 -> AES-256-GCM; key from the generated password,
never stored). The Xmirror website decrypts in the browser: contact names,
profile pictures, search, typing, blue ticks, reactions, real media via
Cloudinary links. Paid unlocks (per session, expiry in Supabase):
viewing packs 7 days each — full numbers TZS 5,000 · video 10,000 ·
audio/sticker/image 15,000 · all media+numbers 30,000 · groups+call
logs 20,000 · everything to view 50,000 — plus **send messages from the
browser TZS 50,000 FOREVER** (one payment, never expires; composer in
each chat, locked composer opens the pack). Owner number is free. Locked data is separate encrypted secret rows the API withholds
until paid; groups show name+picture only and call logs (audio/video,
minutes used) stay locked until then. Clicking a locked item opens its
pack; payment is a USSD prompt (gateway name never shown). Run
`sql/009_xmirror.sql` + `sql/010_xmirror_unlocks.sql` once; code works
before them via encrypted settings fallback.
