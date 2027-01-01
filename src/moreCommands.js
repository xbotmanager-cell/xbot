// XBOT more commands: RPG, Canvas, Islamic, Sticker, Download + extra
// AI/Group/Fun/Tools/Search. Every name and function is unique — no filler
// numbering, no repeated variants. RPG profiles persist in Supabase
// settings.rpg_profiles; canvas/sticker images are rendered locally (sharp).
import crypto from 'node:crypto';

export function registerMoreCommands(def, h) {
  const {
    reply, usage, fail, box, treeBox, pick, randInt, fetchJson, fetchText, api,
    send, quotedBuffer, setting, saveSetting, userPart, targetsOf, askGroq,
    sendDownload, safeHttpUrl, hostOf,
  } = h;
  const txt = ctx => (ctx.argText || '').trim();
  const enc = encodeURIComponent;
  const need = (ctx, u) => (txt(ctx) ? null : usage(ctx, u));
  const escXml = s => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' }[c]));
  const wrapText = (s, n = 22) => {
    const words = String(s).split(/\s+/); const lines = []; let line = '';
    for (const w of words) { if ((line + ' ' + w).trim().length > n && line) { lines.push(line); line = w; } else line = (line + ' ' + w).trim(); }
    if (line) lines.push(line);
    return lines.slice(0, 6);
  };
  async function svgPng(svg) {
    const sharp = (await import('sharp')).default;
    return sharp(Buffer.from(svg)).png().toBuffer();
  }
  const cardSvg = (title, body, { bg = '#0b1020', fg = '#ffffff', accent = '#9CE800', w = 1080, ht = 1080, emoji = '' } = {}) => {
    const lines = wrapText(body, 24);
    const startY = ht / 2 - lines.length * 42;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${ht}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
<stop offset="0" stop-color="${bg}"/><stop offset="1" stop-color="#1b2a4a"/></linearGradient></defs>
<rect width="${w}" height="${ht}" fill="url(#g)"/>
<rect x="36" y="36" width="${w - 72}" height="${ht - 72}" rx="48" fill="none" stroke="${accent}" stroke-width="6"/>
${emoji ? `<text x="${w / 2}" y="230" font-size="150" text-anchor="middle">${emoji}</text>` : ''}
<text x="${w / 2}" y="${emoji ? 350 : 220}" font-family="sans-serif" font-size="72" font-weight="bold" fill="${accent}" text-anchor="middle">${escXml(title)}</text>
${lines.map((l, i) => `<text x="${w / 2}" y="${startY + 160 + i * 84}" font-family="sans-serif" font-size="58" fill="${fg}" text-anchor="middle">${escXml(l)}</text>`).join('')}
<text x="${w / 2}" y="${ht - 90}" font-family="sans-serif" font-size="40" fill="${accent}" text-anchor="middle">XBOT</text></svg>`;
  };
  const sendCard = async (ctx, title, body, opts) =>
    send(ctx, { image: await svgPng(cardSvg(title, body, opts)), caption: `${title} — XBOT` });

  // ================= AI (distinct tasks) =================
  const AI_TASKS = [
    ['codereview', 'Review code for bugs and improvements', 'codereview <code>', 'Review this code. List bugs, risks and concrete improvements with short examples.'],
    ['debugcode', 'Debug an error or broken code', 'debugcode <code or error>', 'Find the root cause of this bug/error and give the fix step by step.'],
    ['regexgen', 'Generate a regular expression', 'regexgen <what to match>', 'Write a regex for the request, explain each part briefly, give 2 test examples.'],
    ['sqlgen', 'Generate an SQL query', 'sqlgen <request>', 'Write clean SQL for the request (Postgres). Explain in one line.'],
    ['commitmsg', 'Write a git commit message', 'commitmsg <change>', 'Write one conventional-commit message plus an optional body for this change.'],
    ['businessplan', 'Draft a small business plan', 'businessplan <idea>', 'Draft a practical small business plan: customers, offer, costs, pricing, first 30 days. Tanzania context if relevant.'],
    ['marketingplan', 'Draft a marketing plan', 'marketingplan <product>', 'Give a practical 4-week marketing plan with channels, content ideas and budget tips.'],
    ['cvwriter', 'Write/improve a CV summary', 'cvwriter <details>', 'Write a strong professional CV summary and bullet achievements from the details.'],
    ['coverletter', 'Write a cover letter', 'coverletter <job and details>', 'Write a polite, confident cover letter tailored to the job. Under 250 words.'],
    ['interviewprep', 'Interview questions and answers', 'interviewprep <job>', 'Give 8 likely interview questions for this job with short strong sample answers.'],
    ['lessonplan', 'Write a lesson plan', 'lessonplan <topic>', 'Write a clear lesson plan: objectives, intro, activities, assessment, homework.'],
    ['quizgen', 'Generate a quiz with answers', 'quizgen <topic>', 'Generate 10 quiz questions on the topic with an answer key at the end.'],
    ['flashcards', 'Make study flashcards', 'flashcards <topic>', 'Make 12 flashcards as Q:/A: pairs on the topic.'],
    ['debate', 'Debate both sides of a topic', 'debate <topic>', 'Argue FOR and AGAINST the topic fairly, then give a balanced conclusion.'],
    ['proscons', 'Pros and cons list', 'proscons <decision>', 'List clear pros and cons, then a short recommendation.'],
    ['decisionhelp', 'Help decide between options', 'decisionhelp <options>', 'Compare the options with criteria, score them, and recommend one with reasons.'],
    ['businessname', 'Generate business name ideas', 'businessname <type>', 'Generate 15 catchy business names with a one-line meaning each.'],
    ['slogan', 'Generate slogans', 'slogan <brand or product>', 'Generate 10 short memorable slogans.'],
    ['hashtags', 'Generate hashtags for a post', 'hashtags <topic>', 'Generate 25 relevant hashtags grouped by reach.'],
    ['scriptwriter', 'Write a short video script', 'scriptwriter <idea>', 'Write a 30-60s vertical video script: hook, scenes, dialogue, ending call to action.'],
    ['speechwriter', 'Write a speech', 'speechwriter <occasion>', 'Write a warm 2-minute speech for the occasion.'],
    ['apology', 'Write an apology message', 'apology <situation>', 'Write a sincere apology message that takes responsibility without excuses.'],
    ['condolence', 'Write a condolence message', 'condolence <details>', 'Write a respectful condolence message.'],
    ['birthdaywish', 'Write birthday wishes', 'birthdaywish <name>', 'Write 5 warm birthday wishes for this person, varied in tone.'],
    ['weddingwish', 'Write wedding wishes', 'weddingwish <names>', 'Write 5 beautiful wedding wishes for the couple.'],
    ['congratsmsg', 'Write congratulations messages', 'congratsmsg <achievement>', 'Write 5 congratulations messages for this achievement.'],
    ['productdesc', 'Write a product description', 'productdesc <product>', 'Write a selling product description with benefits and a call to action.'],
    ['adcopy', 'Write ad copy', 'adcopy <product>', 'Write 3 short ad copies (headline + body + CTA) for this product.'],
    ['travelplan', 'Plan a trip itinerary', 'travelplan <place and days>', 'Plan a day-by-day itinerary with sights, food and budget tips.'],
    ['mealplan', 'Make a meal plan', 'mealplan <goal>', 'Make a simple 7-day meal plan for the goal with a shopping list.'],
    ['workoutplan', 'Make a workout plan', 'workoutplan <goal>', 'Make a weekly workout plan for the goal, sets/reps, rest days, safety tips.'],
    ['studyplan', 'Make a study timetable', 'studyplan <subject and exam date>', 'Make a realistic study timetable with revision and breaks.'],
    ['translatepro', 'Translate with tone and alternatives', 'translatepro <text>', 'Detect the language, translate to English (or Swahili if English), give a formal and casual version.'],
    ['swahilipro', 'Translate/polish into good Swahili', 'swahilipro <text>', 'Translate or polish into natural, correct Swahili. Return only the Swahili.'],
    ['englishpro', 'Translate/polish into good English', 'englishpro <text>', 'Translate or polish into natural, correct English. Return only the English.'],
    ['storykids', 'Write a children bedtime story', 'storykids <idea>', 'Write a gentle bedtime story for children with a small moral. Under 250 words.'],
    ['rapverse', 'Write a rap verse', 'rapverse <topic>', 'Write a clean 16-bar rap verse with strong rhymes about the topic.'],
    ['loveletter', 'Write a love letter', 'loveletter <details>', 'Write a romantic, tasteful love letter from the details.'],
    ['proposalmsg', 'Write a proposal message', 'proposalmsg <details>', 'Write a heartfelt marriage proposal message/speech.'],
    ['invitationmsg', 'Write an invitation message', 'invitationmsg <event>', 'Write a clear, attractive invitation message with placeholders for date/place.'],
  ];
  for (const [name, desc, usageText, system] of AI_TASKS) {
    def('AI', name, desc, usageText, async ctx => {
      if (!txt(ctx)) return usage(ctx, usageText);
      const out = await askGroq(ctx, system, txt(ctx));
      if (out) return reply(ctx, out.slice(0, 6000));
    });
  }

  // ================= RPG (persistent profiles) =================
  const SHOP = [
    { id: 'sword', name: 'Iron Sword', price: 300, atk: 8 }, { id: 'shield', name: 'Oak Shield', price: 250, def: 6 },
    { id: 'armor', name: 'Leather Armor', price: 500, def: 12 }, { id: 'bow', name: 'Hunter Bow', price: 450, atk: 11 },
    { id: 'potion', name: 'Health Potion', price: 80, heal: 60 }, { id: 'elixir', name: 'Elixir', price: 200, heal: 150 },
    { id: 'gem', name: 'Ruby Gem', price: 1000, atk: 20 }, { id: 'crown', name: 'Golden Crown', price: 5000, def: 25 },
  ];
  const rpgAll = ctx => ({ ...(setting(ctx, 'rpgProfiles', {}) || {}) });
  const rpgMe = (ctx, all) => {
    const key = `${ctx.session?.id || 'local'}:${userPart(ctx.sender)}`;
    all[key] = all[key] || {
      name: key, level: 1, xp: 0, gold: 200, bank: 0, hp: 100, maxHp: 100,
      inventory: [], guild: null, pet: null, lastDaily: 0, lastWork: 0, quest: null, wins: 0, losses: 0,
    };
    return all[key];
  };
  const rpgSave = async (ctx, all) => saveSetting(ctx, 'rpg_profiles', all);
  const gainXp = (p, xp) => {
    p.xp += xp;
    let leveled = false;
    while (p.xp >= p.level * 100) { p.xp -= p.level * 100; p.level++; p.maxHp += 20; p.hp = p.maxHp; leveled = true; }
    return leveled;
  };
  const rpgLine = p => `⭐ Level ${p.level} (${p.xp}/${p.level * 100} XP)\n❤️ HP ${p.hp}/${p.maxHp}\n🪙 Gold ${p.gold} · 🏦 Bank ${p.bank}`;
  def('RPG', 'rpgprofile', 'Show your RPG profile', 'rpgprofile', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all); await rpgSave(ctx, all);
    return reply(ctx, box('⚔️ RPG Profile', [
      `Player: +${userPart(ctx.sender)}`, rpgLine(p),
      `🎒 Items: ${p.inventory.length ? p.inventory.join(', ') : 'none'}`,
      `🛡️ Guild: ${p.guild || 'none'} · 🐾 Pet: ${p.pet || 'none'}`,
      `🏆 Wins ${p.wins} · Losses ${p.losses}`,
    ]));
  });
  def('RPG', 'dailyreward', 'Claim daily RPG gold (24h)', 'dailyreward', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (Date.now() - p.lastDaily < 86400000) return fail(ctx, 'Daily reward already claimed. Come back tomorrow.');
    const gold = randInt(150, 400); p.gold += gold; p.lastDaily = Date.now(); gainXp(p, 20);
    await rpgSave(ctx, all);
    return reply(ctx, `🎁 Daily reward: +${gold} gold, +20 XP.\n${rpgLine(p)}`);
  });
  const rpgEarn = (name, desc, emoji, verb, min, max, xp, cooldownMs = 60000) =>
    def('RPG', name, desc, name, async ctx => {
      const all = rpgAll(ctx); const p = rpgMe(ctx, all);
      const key = `last_${name}`;
      if (Date.now() - (p[key] || 0) < cooldownMs) return fail(ctx, `Rest a little before you ${verb} again.`);
      if (p.hp <= 5) return fail(ctx, 'Your HP is too low. Use .heal first.');
      const gold = randInt(min, max);
      p.gold += gold; p[key] = Date.now();
      const hurt = randInt(0, 8); p.hp = Math.max(1, p.hp - hurt);
      const leveled = gainXp(p, xp);
      await rpgSave(ctx, all);
      return reply(ctx, `${emoji} You ${verb} and earned ${gold} gold, +${xp} XP${hurt ? `, -${hurt} HP` : ''}.${leveled ? `\n🎉 Level up! Level ${p.level}` : ''}\n${rpgLine(p)}`);
    });
  rpgEarn('work', 'Work a job for gold', '💼', 'worked', 50, 180, 15);
  rpgEarn('mine', 'Mine for gold and gems', '⛏️', 'mined', 30, 260, 20);
  rpgEarn('fish', 'Fish and sell your catch', '🎣', 'fished', 20, 160, 12);
  rpgEarn('hunt', 'Hunt wild animals for gold', '🏹', 'hunted', 40, 220, 22);
  rpgEarn('adventure', 'Go on an adventure', '🗺️', 'went on an adventure', 60, 350, 35, 300000);
  rpgEarn('dungeon', 'Enter a dungeon (risky, big reward)', '🏰', 'cleared a dungeon room', 100, 600, 50, 600000);
  def('RPG', 'boss', 'Fight a boss monster', 'boss', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.hp < 30) return fail(ctx, 'You need at least 30 HP to fight a boss. Use .heal.');
    const bossHp = randInt(80, 200);
    const power = p.level * 12 + p.inventory.reduce((s, id) => s + (SHOP.find(i => i.id === id)?.atk || 0), 0) + randInt(0, 60);
    if (power >= bossHp) {
      const gold = randInt(300, 900); p.gold += gold; p.wins++; p.hp = Math.max(1, p.hp - randInt(10, 30));
      const leveled = gainXp(p, 80); await rpgSave(ctx, all);
      return reply(ctx, `🐉 Boss defeated! (power ${power} vs ${bossHp})\n+${gold} gold, +80 XP${leveled ? `\n🎉 Level ${p.level}!` : ''}\n${rpgLine(p)}`);
    }
    p.hp = Math.max(1, p.hp - randInt(25, 50)); p.losses++; await rpgSave(ctx, all);
    return reply(ctx, `🐉 The boss beat you (power ${power} vs ${bossHp}). Heal and train, then try again.\n${rpgLine(p)}`);
  });
  def('RPG', 'heal', 'Heal HP (costs gold or uses a potion)', 'heal', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.hp >= p.maxHp) return reply(ctx, '❤️ Your HP is already full.');
    const potionIdx = p.inventory.findIndex(id => id === 'potion' || id === 'elixir');
    if (potionIdx >= 0) {
      const item = SHOP.find(i => i.id === p.inventory[potionIdx]);
      p.inventory.splice(potionIdx, 1);
      p.hp = Math.min(p.maxHp, p.hp + (item.heal || 50));
    } else {
      const cost = Math.ceil((p.maxHp - p.hp) / 2);
      if (p.gold < cost) return fail(ctx, `Healing costs ${cost} gold. You have ${p.gold}.`);
      p.gold -= cost; p.hp = p.maxHp;
    }
    await rpgSave(ctx, all);
    return reply(ctx, `❤️ Healed.\n${rpgLine(p)}`);
  });
  def('RPG', 'rpgshop', 'RPG shop items and prices', 'rpgshop', ctx =>
    reply(ctx, treeBox('🛒 RPG SHOP', SHOP.map(i => `𖣘 ➤ .buyitem ${i.id} — ${i.name} · ${i.price} gold`))));
  def('RPG', 'buyitem', 'Buy an RPG item', 'buyitem <item>', async ctx => {
    const item = SHOP.find(i => i.id === txt(ctx).toLowerCase());
    if (!item) return usage(ctx, 'buyitem <item>  e.g. buyitem sword  (see .rpgshop)');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.gold < item.price) return fail(ctx, `${item.name} costs ${item.price} gold. You have ${p.gold}.`);
    p.gold -= item.price; p.inventory.push(item.id);
    await rpgSave(ctx, all);
    return reply(ctx, `✅ Bought ${item.name} for ${item.price} gold.\n${rpgLine(p)}`);
  });
  def('RPG', 'sellitem', 'Sell an RPG item for half price', 'sellitem <item>', async ctx => {
    const item = SHOP.find(i => i.id === txt(ctx).toLowerCase());
    if (!item) return usage(ctx, 'sellitem <item>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    const idx = p.inventory.indexOf(item.id);
    if (idx < 0) return fail(ctx, `You do not own ${item.name}.`);
    p.inventory.splice(idx, 1);
    const gold = Math.floor(item.price / 2); p.gold += gold;
    await rpgSave(ctx, all);
    return reply(ctx, `✅ Sold ${item.name} for ${gold} gold.\n${rpgLine(p)}`);
  });
  def('RPG', 'inventory', 'Show your RPG items', 'inventory', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    return reply(ctx, p.inventory.length
      ? treeBox('🎒 INVENTORY', p.inventory.map(id => `𖣘 ➤ ${SHOP.find(i => i.id === id)?.name || id}`))
      : '🎒 Your inventory is empty. Visit .rpgshop');
  });
  def('RPG', 'bank', 'Show RPG bank balance', 'bank', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    return reply(ctx, `🏦 Bank: ${p.bank} gold\n🪙 Wallet: ${p.gold} gold`);
  });
  for (const [name, desc, fn] of [
    ['deposit', 'Deposit gold into the bank', (p, n) => { if (p.gold < n) return 'Not enough wallet gold.'; p.gold -= n; p.bank += n; }],
    ['withdrawgold', 'Withdraw gold from the bank', (p, n) => { if (p.bank < n) return 'Not enough bank gold.'; p.bank -= n; p.gold += n; }],
  ]) {
    def('RPG', name, desc, `${name} <amount>`, async ctx => {
      const n = Number(ctx.args[0]);
      if (!Number.isInteger(n) || n <= 0) return usage(ctx, `${name} <amount>`);
      const all = rpgAll(ctx); const p = rpgMe(ctx, all);
      const err = fn(p, n);
      if (err) return fail(ctx, err);
      await rpgSave(ctx, all);
      return reply(ctx, `✅ Done.\n${rpgLine(p)}`);
    });
  }
  def('RPG', 'transfergold', 'Send gold to another player', 'transfergold @user <amount>', async ctx => {
    const [target] = targetsOf(ctx);
    const n = Number(ctx.args.find(a => /^\d+$/.test(a)));
    if (!target || !Number.isInteger(n) || n <= 0) return usage(ctx, 'transfergold @user <amount>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.gold < n) return fail(ctx, `You have only ${p.gold} gold.`);
    const otherKey = `${ctx.session?.id || 'local'}:${userPart(target)}`;
    all[otherKey] = all[otherKey] || { name: userPart(target), level: 1, xp: 0, gold: 200, bank: 0, hp: 100, maxHp: 100, inventory: [], guild: null, pet: null, lastDaily: 0, wins: 0, losses: 0 };
    p.gold -= n; all[otherKey].gold += n;
    await rpgSave(ctx, all);
    return reply(ctx, `✅ Sent ${n} gold to @${userPart(target)}.`, { mentions: [target] });
  });
  def('RPG', 'rob', 'Try to rob another player (risky)', 'rob @user', async ctx => {
    const [target] = targetsOf(ctx);
    if (!target) return usage(ctx, 'rob @user');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    const other = all[`${ctx.session?.id || 'local'}:${userPart(target)}`];
    if (!other || other.gold < 50) return fail(ctx, 'That player has too little gold to rob.');
    if (Math.random() < 0.45) {
      const stolen = Math.min(other.gold, randInt(30, 200));
      other.gold -= stolen; p.gold += stolen; await rpgSave(ctx, all);
      return reply(ctx, `🥷 You robbed ${stolen} gold from @${userPart(target)}!`, { mentions: [target] });
    }
    const fine = Math.min(p.gold, randInt(20, 120)); p.gold -= fine; await rpgSave(ctx, all);
    return reply(ctx, `🚨 Caught! You paid a ${fine} gold fine.`);
  });
  def('RPG', 'gamblegold', 'Gamble gold (double or lose)', 'gamblegold <amount>', async ctx => {
    const n = Number(ctx.args[0]);
    if (!Number.isInteger(n) || n <= 0) return usage(ctx, 'gamblegold <amount>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.gold < n) return fail(ctx, `You have only ${p.gold} gold.`);
    const win = Math.random() < 0.48;
    p.gold += win ? n : -n;
    await rpgSave(ctx, all);
    return reply(ctx, win ? `🎰 You won ${n} gold!` : `🎰 You lost ${n} gold.`);
  });
  def('RPG', 'quest', 'Get a daily RPG quest', 'quest', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.quest) return reply(ctx, `📜 Current quest: ${p.quest.text}\nReward: ${p.quest.reward} gold. Finish with .claimquest`);
    const quests = [
      'Defeat the boss once (.boss)', 'Work 3 times (.work)', 'Mine for gems (.mine)',
      'Win a duel (.duelrpg @user)', 'Go on an adventure (.adventure)',
    ];
    p.quest = { text: pick(quests), reward: randInt(200, 500), at: Date.now() };
    await rpgSave(ctx, all);
    return reply(ctx, `📜 New quest: ${p.quest.text}\nReward: ${p.quest.reward} gold. Claim with .claimquest when done.`);
  });
  def('RPG', 'claimquest', 'Claim quest reward', 'claimquest', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (!p.quest) return fail(ctx, 'No active quest. Get one with .quest');
    if (Date.now() - p.quest.at < 60000) return fail(ctx, 'Quest not finished yet. Complete it first.');
    const reward = p.quest.reward; p.quest = null; p.gold += reward; gainXp(p, 40);
    await rpgSave(ctx, all);
    return reply(ctx, `✅ Quest complete! +${reward} gold, +40 XP.\n${rpgLine(p)}`);
  });
  def('RPG', 'train', 'Train to gain XP', 'train', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (Date.now() - (p.lastTrain || 0) < 120000) return fail(ctx, 'Rest before training again.');
    p.lastTrain = Date.now();
    const leveled = gainXp(p, 30);
    await rpgSave(ctx, all);
    return reply(ctx, `🏋️ Training done. +30 XP${leveled ? `\n🎉 Level ${p.level}!` : ''}\n${rpgLine(p)}`);
  });
  def('RPG', 'arena', 'Fight in the arena vs a random enemy', 'arena', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.hp < 20) return fail(ctx, 'HP too low for arena. Use .heal.');
    const enemy = pick(['Goblin', 'Orc', 'Dark Knight', 'Wild Boar', 'Bandit']);
    const power = p.level * 10 + randInt(0, 50);
    const enemyPower = randInt(15, 90);
    if (power >= enemyPower) {
      const gold = randInt(80, 300); p.gold += gold; p.wins++; gainXp(p, 35);
      await rpgSave(ctx, all);
      return reply(ctx, `⚔️ You beat the ${enemy}! +${gold} gold, +35 XP.\n${rpgLine(p)}`);
    }
    p.hp = Math.max(1, p.hp - randInt(10, 25)); p.losses++; await rpgSave(ctx, all);
    return reply(ctx, `⚔️ The ${enemy} beat you. Heal and try again.\n${rpgLine(p)}`);
  });
  def('RPG', 'duelrpg', 'Duel another player for gold', 'duelrpg @user', async ctx => {
    const [target] = targetsOf(ctx);
    if (!target) return usage(ctx, 'duelrpg @user');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    const other = all[`${ctx.session?.id || 'local'}:${userPart(target)}`];
    if (!other) return fail(ctx, 'That player has no RPG profile yet.');
    const myPower = p.level * 10 + randInt(0, 60);
    const theirPower = other.level * 10 + randInt(0, 60);
    const stake = Math.min(150, other.gold, p.gold);
    if (myPower >= theirPower) {
      p.gold += stake; other.gold -= stake; p.wins++; other.losses++;
      await rpgSave(ctx, all);
      return reply(ctx, `⚔️ You beat @${userPart(target)} and won ${stake} gold!`, { mentions: [target] });
    }
    p.gold -= stake; other.gold += stake; p.losses++; other.wins++;
    await rpgSave(ctx, all);
    return reply(ctx, `⚔️ @${userPart(target)} beat you. You lost ${stake} gold.`, { mentions: [target] });
  });
  def('RPG', 'leaderboardrpg', 'Top RPG players', 'leaderboardrpg', ctx => {
    const all = rpgAll(ctx);
    const rows = Object.entries(all)
      .sort((a, b) => (b[1].level * 1000 + b[1].gold) - (a[1].level * 1000 + a[1].gold))
      .slice(0, 10)
      .map(([num, p], i) => `𖣘 ➤ ${i + 1}. +${num} — Level ${p.level}, ${p.gold} gold`);
    return reply(ctx, treeBox('🏆 RPG LEADERBOARD', rows.length ? rows : ['𖣘 ➤ No players yet.']));
  });
  def('RPG', 'guildcreate', 'Create an RPG guild', 'guildcreate <name>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'guildcreate <name>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.guild) return fail(ctx, `You are already in guild ${p.guild}. Leave with .guildleave`);
    if (p.gold < 500) return fail(ctx, 'Creating a guild costs 500 gold.');
    p.gold -= 500; p.guild = txt(ctx).slice(0, 30);
    await rpgSave(ctx, all);
    return reply(ctx, `🛡️ Guild "${p.guild}" created! Members join with .guildjoin ${p.guild}`);
  });
  def('RPG', 'guildjoin', 'Join an RPG guild', 'guildjoin <name>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'guildjoin <name>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    const exists = Object.values(all).some(x => x.guild === txt(ctx));
    if (!exists) return fail(ctx, `Guild "${txt(ctx)}" not found.`);
    p.guild = txt(ctx);
    await rpgSave(ctx, all);
    return reply(ctx, `🛡️ Joined guild "${p.guild}".`);
  });
  def('RPG', 'guildleave', 'Leave your RPG guild', 'guildleave', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (!p.guild) return fail(ctx, 'You are not in a guild.');
    const name = p.guild; p.guild = null;
    await rpgSave(ctx, all);
    return reply(ctx, `👋 Left guild "${name}".`);
  });
  def('RPG', 'guildinfo', 'Show your guild members', 'guildinfo', ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (!p.guild) return fail(ctx, 'You are not in a guild. Create one: .guildcreate <name>');
    const members = Object.entries(all).filter(([, x]) => x.guild === p.guild);
    return reply(ctx, treeBox(`🛡️ ${p.guild}`, members.map(([num, x]) => `𖣘 ➤ +${num} — Level ${x.level}`)));
  });
  def('RPG', 'adoptpet', 'Adopt an RPG pet', 'adoptpet <name>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'adoptpet <name>');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (p.gold < 200) return fail(ctx, 'Adopting a pet costs 200 gold.');
    p.gold -= 200; p.pet = txt(ctx).slice(0, 24); p.petLevel = 1;
    await rpgSave(ctx, all);
    return reply(ctx, `🐾 You adopted ${p.pet}! Feed it with .feedpet`);
  });
  def('RPG', 'feedpet', 'Feed your pet to level it up', 'feedpet', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (!p.pet) return fail(ctx, 'No pet yet. Adopt one: .adoptpet <name>');
    if (p.gold < 30) return fail(ctx, 'Pet food costs 30 gold.');
    p.gold -= 30; p.petLevel = (p.petLevel || 1) + 1; gainXp(p, 10);
    await rpgSave(ctx, all);
    return reply(ctx, `🐾 ${p.pet} is now level ${p.petLevel}! +10 XP.`);
  });
  def('RPG', 'mypet', 'Show your pet', 'mypet', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    return reply(ctx, p.pet ? `🐾 Pet: ${p.pet} (level ${p.petLevel || 1})` : 'No pet yet. Adopt one: .adoptpet <name>');
  });

  // ================= Canvas (local image rendering) =================
  const CANVAS_CARDS = [
    ['quoteimage', 'Make a quote image', '💬', 'QUOTE', {}],
    ['birthdaycard', 'Make a birthday card image', '🎂', 'Happy Birthday', { accent: '#ff5fa2' }],
    ['welcomecard', 'Make a welcome card image', '👋', 'Welcome', { accent: '#22d3ee' }],
    ['certificate', 'Make a certificate image', '🏆', 'Certificate', { bg: '#2a2110', accent: '#f5c542' }],
    ['idcard', 'Make an ID card image', '🪪', 'ID CARD', { accent: '#60a5fa' }],
    ['wantedposter', 'Make a wanted poster image', '🤠', 'WANTED', { bg: '#3a2a18', accent: '#e8c98a' }],
    ['newspaper', 'Make a newspaper headline image', '📰', 'BREAKING NEWS', { bg: '#161616', accent: '#ffffff' }],
    ['bannerimage', 'Make a banner image', '🎌', 'BANNER', { accent: '#a78bfa' }],
    ['posterimage', 'Make a poster image', '📌', 'POSTER', { accent: '#fb7185' }],
    ['ticketimage', 'Make a ticket image', '🎟️', 'TICKET', { accent: '#34d399' }],
    ['lovecard', 'Make a love card image', '❤️', 'With Love', { bg: '#2b0f1c', accent: '#ff5fa2' }],
    ['thankyoucard', 'Make a thank-you card image', '🙏', 'Thank You', { accent: '#fbbf24' }],
    ['congratscard', 'Make a congratulations card image', '🎉', 'Congratulations', { accent: '#9CE800' }],
    ['goodmorningcard', 'Make a good-morning card image', '🌅', 'Good Morning', { bg: '#1c1503', accent: '#fbbf24' }],
    ['goodnightcard', 'Make a good-night card image', '🌙', 'Good Night', { bg: '#070b24', accent: '#93c5fd' }],
    ['motivationcard', 'Make a motivation card image', '🔥', 'Stay Strong', { accent: '#f97316' }],
    ['announcementcard', 'Make an announcement image', '📢', 'Announcement', { accent: '#22d3ee' }],
    ['pricecard', 'Make a price tag image', '🏷️', 'SPECIAL PRICE', { accent: '#34d399' }],
    ['profilebanner', 'Make a profile banner image', '✨', 'PROFILE', { accent: '#a78bfa' }],
    ['gameovercard', 'Make a game-over image', '🎮', 'GAME OVER', { bg: '#160707', accent: '#ef4444' }],
  ];
  for (const [name, desc, emoji, title, opts] of CANVAS_CARDS) {
    def('Canvas', name, desc, `${name} <text>`, async ctx => {
      if (!txt(ctx)) return usage(ctx, `${name} <text>`);
      return sendCard(ctx, title, txt(ctx), { ...opts, emoji });
    });
  }
  async function imageOp(ctx, hint, fn) {
    const buf = await quotedBuffer(ctx, ['imageMessage', 'stickerMessage'], hint);
    if (!buf) return;
    try {
      const sharp = (await import('sharp')).default;
      const out = await fn(sharp(buf));
      return send(ctx, { image: out, caption: 'Made with XBOT' });
    } catch { return fail(ctx, 'Could not process that image.'); }
  }
  const IMAGE_OPS = [
    ['blurimage', 'Blur a quoted image', s => s.blur(12).png().toBuffer()],
    ['grayscale', 'Make a quoted image black and white', s => s.grayscale().png().toBuffer()],
    ['sepiaimage', 'Sepia effect on a quoted image', s => s.recomb([[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]).png().toBuffer()],
    ['invertimage', 'Invert colours of a quoted image', s => s.negate().png().toBuffer()],
    ['rotateimage', 'Rotate a quoted image 90 degrees', s => s.rotate(90).png().toBuffer()],
    ['flipimage', 'Flip a quoted image vertically', s => s.flip().png().toBuffer()],
    ['flopimage', 'Mirror a quoted image horizontally', s => s.flop().png().toBuffer()],
    ['sharpenimage', 'Sharpen a quoted image', s => s.sharpen().png().toBuffer()],
    ['brightenimage', 'Brighten a quoted image', s => s.modulate({ brightness: 1.35 }).png().toBuffer()],
    ['darkenimage', 'Darken a quoted image', s => s.modulate({ brightness: 0.65 }).png().toBuffer()],
    ['saturateimage', 'Boost colours of a quoted image', s => s.modulate({ saturation: 1.8 }).png().toBuffer()],
    ['compressimage', 'Compress a quoted image (smaller file)', s => s.resize({ width: 720, withoutEnlargement: true }).jpeg({ quality: 55 }).toBuffer()],
    ['resizeimage', 'Resize a quoted image to 512px', s => s.resize(512, 512, { fit: 'inside' }).png().toBuffer()],
    ['squareimage', 'Crop a quoted image square', s => s.resize(800, 800, { fit: 'cover' }).png().toBuffer()],
    ['circlecrop', 'Circle-crop a quoted image', async s => {
      const meta = await s.metadata();
      const size = Math.min(meta.width || 512, meta.height || 512, 800);
      const mask = Buffer.from(`<svg width="${size}" height="${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}" fill="#fff"/></svg>`);
      return s.resize(size, size, { fit: 'cover' }).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    }],
    ['borderimage', 'Add a lime border to a quoted image', s => s.extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#9CE800' }).png().toBuffer()],
    ['roundcorners', 'Round the corners of a quoted image', async s => {
      const meta = await s.metadata();
      const w = Math.min(meta.width || 800, 1000); const ht = Math.round(w * ((meta.height || 800) / (meta.width || 800)));
      const mask = Buffer.from(`<svg width="${w}" height="${ht}"><rect width="${w}" height="${ht}" rx="80" fill="#fff"/></svg>`);
      return s.resize(w, ht).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
    }],
  ];
  for (const [name, desc, fn] of IMAGE_OPS) {
    def('Canvas', name, desc, `${name} (quote an image)`, ctx =>
      imageOp(ctx, `Quote an image, then send .${name}`, fn));
  }
  def('Canvas', 'watermark', 'Add XBOT watermark text to a quoted image', 'watermark (quote an image)', ctx =>
    imageOp(ctx, 'Quote an image, then send .watermark', async s => {
      const meta = await s.metadata();
      const w = Math.min(meta.width || 800, 1080);
      const overlay = Buffer.from(`<svg width="${w}" height="90"><rect width="${w}" height="90" fill="rgba(0,0,0,0.45)"/><text x="${w / 2}" y="60" font-family="sans-serif" font-size="44" font-weight="bold" fill="#9CE800" text-anchor="middle">XBOT • xbot.lupinverse.site</text></svg>`);
      return s.resize({ width: w }).composite([{ input: overlay, gravity: 'south' }]).png().toBuffer();
    }));
  def('Canvas', 'memeimage', 'Make a meme image with top/bottom text', 'memeimage top | bottom', async ctx => {
    const [top, bottom] = txt(ctx).split('|').map(x => (x || '').trim());
    if (!top) return usage(ctx, 'memeimage top text | bottom text');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080">
<rect width="1080" height="1080" fill="#111827"/>
<text x="540" y="180" font-family="sans-serif" font-size="76" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml(top.toUpperCase().slice(0, 28))}</text>
<text x="540" y="560" font-size="300" text-anchor="middle">😂</text>
<text x="540" y="960" font-family="sans-serif" font-size="76" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml((bottom || '').toUpperCase().slice(0, 28))}</text></svg>`;
    return send(ctx, { image: await svgPng(svg), caption: 'Meme — XBOT' });
  });
  def('Canvas', 'textimage', 'Turn text into a clean image', 'textimage <text>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'textimage <text>');
    return sendCard(ctx, 'XBOT', txt(ctx), {});
  });
  def('Canvas', 'initialsavatar', 'Avatar image from initials', 'initialsavatar <name>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'initialsavatar <name>');
    const initials = txt(ctx).split(/\s+/).slice(0, 2).map(w => w[0].toUpperCase()).join('');
    const hue = [...txt(ctx)].reduce((s, c) => s + c.charCodeAt(0), 0) % 360;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800"><circle cx="400" cy="400" r="390" fill="hsl(${hue},70%,45%)"/><text x="400" y="500" font-family="sans-serif" font-size="300" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml(initials)}</text></svg>`;
    return send(ctx, { image: await svgPng(svg), caption: txt(ctx) });
  });

  // ================= Sticker =================
  async function sendStickerSvg(ctx, svg) {
    const sharp = (await import('sharp')).default;
    const buf = await sharp(Buffer.from(svg)).resize(512, 512).webp().toBuffer();
    return send(ctx, { sticker: buf });
  }
  const stickerTextSvg = (text, { bg = '#111827', fg = '#ffffff', accent = '#9CE800' } = {}) => {
    const lines = wrapText(text, 12);
    const startY = 256 - (lines.length - 1) * 52;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
<rect x="14" y="14" width="484" height="484" rx="90" fill="${bg}" stroke="${accent}" stroke-width="10"/>
${lines.map((l, i) => `<text x="256" y="${startY + i * 104}" font-family="sans-serif" font-size="76" font-weight="bold" fill="${fg}" text-anchor="middle">${escXml(l)}</text>`).join('')}</svg>`;
  };
  const STICKER_TEXTS = [
    ['stickertext', 'Text sticker (dark)', {}],
    ['stickerneon', 'Neon text sticker', { bg: '#050510', fg: '#22d3ee', accent: '#e879f9' }],
    ['stickergold', 'Gold text sticker', { bg: '#241a05', fg: '#f5c542', accent: '#f5c542' }],
    ['stickerlove', 'Love text sticker', { bg: '#2b0f1c', fg: '#ff8fb8', accent: '#ff5fa2' }],
    ['stickerfire', 'Fire text sticker', { bg: '#200a02', fg: '#fdba74', accent: '#f97316' }],
    ['stickerice', 'Ice text sticker', { bg: '#06202e', fg: '#bae6fd', accent: '#38bdf8' }],
    ['stickerlime', 'Lime text sticker', { bg: '#14240a', fg: '#d9f99d', accent: '#9CE800' }],
    ['stickerwhite', 'White text sticker', { bg: '#f8fafc', fg: '#111827', accent: '#111827' }],
  ];
  for (const [name, desc, opts] of STICKER_TEXTS) {
    def('Sticker', name, desc, `${name} <text>`, async ctx => {
      if (!txt(ctx)) return usage(ctx, `${name} <text>`);
      return sendStickerSvg(ctx, stickerTextSvg(txt(ctx).slice(0, 60), opts));
    });
  }
  def('Sticker', 'stickeremoji', 'Big emoji sticker', 'stickeremoji <emoji>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'stickeremoji 😂');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512"><text x="256" y="380" font-size="360" text-anchor="middle">${escXml(txt(ctx).slice(0, 4))}</text></svg>`;
    return sendStickerSvg(ctx, svg);
  });
  const STICKER_OPS = [
    ['stickercircle', 'Circle sticker from a quoted image', async s => {
      const mask = Buffer.from('<svg width="512" height="512"><circle cx="256" cy="256" r="250" fill="#fff"/></svg>');
      return s.resize(512, 512, { fit: 'cover' }).composite([{ input: mask, blend: 'dest-in' }]).webp().toBuffer();
    }],
    ['stickerborder', 'Sticker with lime border from a quoted image', s =>
      s.resize(464, 464, { fit: 'cover' }).extend({ top: 24, bottom: 24, left: 24, right: 24, background: '#9CE800' }).webp().toBuffer()],
    ['stickerround', 'Rounded sticker from a quoted image', async s => {
      const mask = Buffer.from('<svg width="512" height="512"><rect width="512" height="512" rx="110" fill="#fff"/></svg>');
      return s.resize(512, 512, { fit: 'cover' }).composite([{ input: mask, blend: 'dest-in' }]).webp().toBuffer();
    }],
    ['stickerbw', 'Black-and-white sticker from a quoted image', s =>
      s.resize(512, 512, { fit: 'cover' }).grayscale().webp().toBuffer()],
    ['stickerblur', 'Blurred sticker from a quoted image', s =>
      s.resize(512, 512, { fit: 'cover' }).blur(10).webp().toBuffer()],
  ];
  for (const [name, desc, fn] of STICKER_OPS) {
    def('Sticker', name, desc, `${name} (quote an image)`, async ctx => {
      const buf = await quotedBuffer(ctx, ['imageMessage', 'stickerMessage'], `Quote an image, then send .${name}`);
      if (!buf) return;
      try {
        const sharp = (await import('sharp')).default;
        return send(ctx, { sticker: await fn(sharp(buf)) });
      } catch { return fail(ctx, 'Could not make that sticker.'); }
    });
  }
  def('Sticker', 'attp', 'Animated-style glowing text sticker', 'attp <text>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'attp <text>');
    return sendStickerSvg(ctx, stickerTextSvg(txt(ctx).slice(0, 40), { bg: '#0a0a2e', fg: '#ffffff', accent: '#e879f9' }));
  });
  def('Sticker', 'ttp', 'Plain big text sticker', 'ttp <text>', async ctx => {
    if (!txt(ctx)) return usage(ctx, 'ttp <text>');
    const lines = wrapText(txt(ctx), 10);
    const startY = 256 - (lines.length - 1) * 56;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">${lines.map((l, i) => `<text x="256" y="${startY + i * 112}" font-family="sans-serif" font-size="92" font-weight="bold" fill="#111827" stroke="#ffffff" stroke-width="6" text-anchor="middle">${escXml(l)}</text>`).join('')}</svg>`;
    return sendStickerSvg(ctx, svg);
  });

  // ================= Islamic =================
  const ALADHAN = 'https://api.aladhan.com/v1';
  const prayerCity = ctx => txt(ctx) || 'Dar es Salaam';
  def('Islamic', 'prayertimescity', 'Prayer times for a city today', 'prayertimescity <city>', ctx =>
    api(ctx, 'prayer times', async () => {
      const d = await fetchJson(`${ALADHAN}/timingsByCity?city=${enc(prayerCity(ctx))}&country=`);
      const t = d?.data?.timings;
      if (!t) return fail(ctx, `City not found: ${prayerCity(ctx)}`);
      return reply(ctx, box(`🕌 Prayer Times — ${prayerCity(ctx)}`, [
        `Fajr: ${t.Fajr}`, `Sunrise: ${t.Sunrise}`, `Dhuhr: ${t.Dhuhr}`,
        `Asr: ${t.Asr}`, `Maghrib: ${t.Maghrib}`, `Isha: ${t.Isha}`,
        `Hijri: ${d.data.date.hijri.day} ${d.data.date.hijri.month.en} ${d.data.date.hijri.year} AH`,
      ]));
    }));
  def('Islamic', 'nextprayer', 'Next prayer time for a city', 'nextprayer <city>', ctx =>
    api(ctx, 'next prayer', async () => {
      const d = await fetchJson(`${ALADHAN}/timingsByCity?city=${enc(prayerCity(ctx))}&country=`);
      const t = d?.data?.timings;
      if (!t) return fail(ctx, `City not found: ${prayerCity(ctx)}`);
      const now = new Date();
      const mins = now.getHours() * 60 + now.getMinutes();
      const order = ['Fajr', 'Dhuhr', 'Asr', 'Maghrib', 'Isha'];
      const next = order.find(name => {
        const [hh, mm] = t[name].split(':').map(Number);
        return hh * 60 + mm > mins;
      }) || 'Fajr';
      return reply(ctx, `🕌 Next prayer in ${prayerCity(ctx)}: *${next}* at ${t[next]}`);
    }));
  def('Islamic', 'hijridate', 'Today in Hijri calendar', 'hijridate', ctx =>
    api(ctx, 'Hijri date', async () => {
      const d = await fetchJson(`${ALADHAN}/gToH`);
      const h = d?.data?.hijri;
      if (!h) return fail(ctx, 'Could not fetch Hijri date.');
      return reply(ctx, `🌙 Hijri date: ${h.day} ${h.month.en} ${h.year} AH (${h.weekday.en})`);
    }));
  def('Islamic', 'iftartime', 'Iftar (Maghrib) time for a city', 'iftartime <city>', ctx =>
    api(ctx, 'iftar time', async () => {
      const d = await fetchJson(`${ALADHAN}/timingsByCity?city=${enc(prayerCity(ctx))}&country=`);
      const t = d?.data?.timings?.Maghrib;
      return t ? reply(ctx, `🌇 Iftar in ${prayerCity(ctx)}: ${t}`) : fail(ctx, `City not found: ${prayerCity(ctx)}`);
    }));
  def('Islamic', 'suhoortime', 'Suhoor end (Fajr) time for a city', 'suhoortime <city>', ctx =>
    api(ctx, 'suhoor time', async () => {
      const d = await fetchJson(`${ALADHAN}/timingsByCity?city=${enc(prayerCity(ctx))}&country=`);
      const t = d?.data?.timings?.Fajr;
      return t ? reply(ctx, `🌄 Suhoor ends (Fajr) in ${prayerCity(ctx)}: ${t}`) : fail(ctx, `City not found: ${prayerCity(ctx)}`);
    }));
  def('Islamic', 'quranayah', 'Quran ayah by surah:ayah', 'quranayah 2:255', ctx => {
    const m = txt(ctx).match(/^(\d{1,3})[:\s](\d{1,3})$/);
    if (!m) return usage(ctx, 'quranayah 2:255');
    return api(ctx, 'Quran ayah', async () => {
      const d = await fetchJson(`https://api.alquran.cloud/v1/ayah/${m[1]}:${m[2]}/en.asad`);
      const a = d?.data;
      if (!a) return fail(ctx, 'Ayah not found.');
      return reply(ctx, box(`📖 ${a.surah.englishName} ${m[1]}:${m[2]}`, [a.text]));
    });
  });
  def('Islamic', 'ayahofday', 'Random Quran ayah', 'ayahofday', ctx =>
    api(ctx, 'ayah', async () => {
      const num = randInt(1, 6236);
      const d = await fetchJson(`https://api.alquran.cloud/v1/ayah/${num}/en.asad`);
      const a = d?.data;
      if (!a) return fail(ctx, 'Could not fetch an ayah.');
      return reply(ctx, box(`📖 ${a.surah.englishName} ${a.surah.number}:${a.numberInSurah}`, [a.text]));
    }));
  def('Islamic', 'surahlist', 'List Quran surahs (first 30)', 'surahlist', ctx =>
    api(ctx, 'surah list', async () => {
      const d = await fetchJson('https://api.alquran.cloud/v1/surah');
      const rows = (d?.data || []).slice(0, 30).map(s => `𖣘 ➤ ${s.number}. ${s.englishName} (${s.numberOfAyahs} ayahs)`);
      return reply(ctx, treeBox('📖 SURAHS 1-30', rows));
    }));
  const ISLAMIC_EVENTS = [
    ['eidcountdown', 'Days until Eid al-Fitr (approx, 1 Shawwal)', 10, 1],
    ['eidadhacountdown', 'Days until Eid al-Adha (approx, 10 Dhul-Hijjah)', 12, 10],
    ['hajjcountdown', 'Days until Hajj (approx, 8 Dhul-Hijjah)', 12, 8],
    ['mawlidcountdown', 'Days until Mawlid (approx, 12 Rabi al-Awwal)', 3, 12],
    ['muharramcountdown', 'Days until Islamic New Year (1 Muharram)', 1, 1],
    ['ashuracountdown', 'Days until Ashura (10 Muharram)', 1, 10],
  ];
  for (const [name, desc, hMonth, hDay] of ISLAMIC_EVENTS) {
    def('Islamic', name, desc, name, ctx =>
      api(ctx, desc, async () => {
        const now = new Date();
        for (let add = 0; add < 400; add += 10) {
          const d = new Date(now.getTime() + add * 86400000);
          const dd = String(d.getDate()).padStart(2, '0');
          const mm = String(d.getMonth() + 1).padStart(2, '0');
          const res = await fetchJson(`${ALADHAN}/gToH/${dd}-${mm}-${d.getFullYear()}`).catch(() => null);
          const h = res?.data?.hijri;
          if (!h) break;
          const diff = (hMonth - Number(h.month.number)) * 29.5 + (hDay - Number(h.day));
          if (diff >= 0 && diff < 400) {
            return reply(ctx, `🌙 ${desc.split(' (')[0]}: about ${Math.round(diff)} day(s). (Moon sighting may shift by a day.)`);
          }
          if (diff < 0) {
            return reply(ctx, `🌙 ${desc.split(' (')[0]}: about ${Math.round(diff + 354)} day(s). (Moon sighting may shift by a day.)`);
          }
        }
        return fail(ctx, 'Could not calculate the date.');
      }));
  }
  def('Islamic', 'muslimnames', 'Muslim baby name ideas with meanings', 'muslimnames boy|girl', ctx => {
    const boy = /boy|male/i.test(txt(ctx));
    const names = boy
      ? [['Muhammad', 'praised'], ['Ahmed', 'most commendable'], ['Yusuf', 'God increases'], ['Ibrahim', 'father of nations'], ['Omar', 'flourishing'], ['Ali', 'exalted'], ['Hassan', 'handsome'], ['Bilal', 'moisture'], ['Hamza', 'lion'], ['Idris', 'studious']]
      : [['Fatima', 'captivating'], ['Aisha', 'alive'], ['Maryam', 'beloved'], ['Khadija', 'early baby'], ['Zainab', 'fragrant flower'], ['Hafsa', 'young lioness'], ['Amina', 'trustworthy'], ['Safiya', 'pure'], ['Noor', 'light'], ['Layla', 'night']];
    return reply(ctx, treeBox(`👶 ${boy ? 'Boy' : 'Girl'} Names`, names.map(([n, m]) => `𖣘 ➤ ${n} — ${m}`)));
  });
  def('Islamic', 'arabicalphabet', 'Arabic alphabet with names', 'arabicalphabet', ctx =>
    reply(ctx, box('🔤 Arabic Alphabet', [
      'ا Alif · ب Ba · ت Ta · ث Tha · ج Jim · ح Ha · خ Kha',
      'د Dal · ذ Dhal · ر Ra · ز Zay · س Sin · ش Shin · ص Sad',
      'ض Dad · ط Ta · ظ Za · ع Ayn · غ Ghayn · ف Fa · ق Qaf',
      'ك Kaf · ل Lam · م Mim · ن Nun · ه Ha · و Waw · ي Ya',
    ])));
  def('Islamic', 'islamicquiz', 'Islamic knowledge quiz question', 'islamicquiz', ctx => {
    const q = pick([
      ['How many surahs are in the Quran?', '114'], ['Which surah is the longest?', 'Al-Baqarah'],
      ['In which month do Muslims fast?', 'Ramadan'], ['What is the first pillar of Islam?', 'Shahada'],
      ['Which city is the Kaaba in?', 'Makkah'], ['How many rakahs is Fajr fard?', '2'],
      ['Who was the first muezzin?', 'Bilal ibn Rabah'], ['Which surah has no Bismillah at the start?', 'At-Tawbah'],
    ]);
    return reply(ctx, `❓ ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Islamic', 'quranquiz', 'Quran quiz question', 'quranquiz', ctx => {
    const q = pick([
      ['Which surah is called the heart of the Quran?', 'Ya-Sin'], ['Which ayah is Ayat al-Kursi?', '2:255'],
      ['How many juz are in the Quran?', '30'], ['Which surah is named after a woman?', 'Maryam'],
      ['First revealed word of the Quran?', 'Iqra (Read)'], ['Shortest surah?', 'Al-Kawthar'],
    ]);
    return reply(ctx, `❓ ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Islamic', 'halalcheck', 'Check if an ingredient is generally halal/haram', 'halalcheck <ingredient>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'halalcheck <ingredient>');
    const word = txt(ctx).toLowerCase();
    const haram = ['pork', 'bacon', 'ham', 'gelatin', 'alcohol', 'wine', 'beer', 'lard', 'carmine'];
    const doubtful = ['emulsifier', 'mono', 'diglyceride', 'whey', 'rennet', 'vanilla extract'];
    if (haram.some(x => word.includes(x))) return reply(ctx, `🚫 ${txt(ctx)}: generally haram. Check certified halal sources.`);
    if (doubtful.some(x => word.includes(x))) return reply(ctx, `⚠️ ${txt(ctx)}: doubtful (mashbooh) — depends on source. Look for halal certification.`);
    return reply(ctx, `✅ ${txt(ctx)}: generally halal, unless contaminated. When in doubt check certification.`);
  });
  def('Islamic', 'mosquefinder', 'Find mosques near a place (OpenStreetMap)', 'mosquefinder <place>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'mosquefinder <place>');
    return api(ctx, 'mosques', async () => {
      const geo = await fetchJson(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${enc(txt(ctx))}`);
      if (!geo?.[0]) return fail(ctx, `Place not found: ${txt(ctx)}`);
      const { lat, lon } = geo[0];
      const query = `[out:json];node["amenity"="place_of_worship"]["religion"="muslim"](around:5000,${lat},${lon});out 8;`;
      const d = await fetchJson(`https://overpass-api.de/api/interpreter?data=${enc(query)}`);
      const rows = (d?.elements || []).map(e => `𖣘 ➤ ${e.tags?.name || 'Mosque'} — https://maps.google.com/?q=${e.lat},${e.lon}`);
      return reply(ctx, rows.length ? treeBox(`🕌 Mosques near ${txt(ctx)}`, rows) : `No mosques found near ${txt(ctx)} (5 km).`);
    });
  });

  // ================= Download (platform sources via yt-dlp) =================
  const PLATFORMS = [
    ['redditdl', 'Download a Reddit video', ['reddit.com']],
    ['pinterestdl', 'Download a Pinterest video/image post', ['pinterest.', 'pin.it']],
    ['threadsdl', 'Download a Threads video', ['threads.net', 'threads.com']],
    ['snapchatdl', 'Download a Snapchat spotlight video', ['snapchat.com']],
    ['twitchdl', 'Download a Twitch clip/VOD', ['twitch.tv']],
    ['vimeodl', 'Download a Vimeo video', ['vimeo.com']],
    ['dailymotiondl', 'Download a Dailymotion video', ['dailymotion.com', 'dai.ly']],
    ['soundclouddl', 'Download a SoundCloud track as MP3', ['soundcloud.com']],
    ['mixclouddl', 'Download a Mixcloud mix as MP3', ['mixcloud.com']],
    ['bandcampdl', 'Download a Bandcamp track as MP3', ['bandcamp.com']],
    ['streamabledl', 'Download a Streamable video', ['streamable.com']],
    ['imgurdl', 'Download an Imgur video/GIF', ['imgur.com']],
  ];
  for (const [name, desc, hosts] of PLATFORMS) {
    const audio = /soundcloud|mixcloud|bandcamp/.test(name);
    def('Download', name, desc, `${name} <link>`, async ctx => {
      const url = safeHttpUrl(txt(ctx));
      if (!url) return usage(ctx, `${name} <link>`);
      if (!hosts.some(x => hostOf(url).includes(x))) return fail(ctx, `That link is not from the right site for .${name}`);
      return sendDownload(ctx, url, audio ? { audioOnly: true } : {});
    });
  }
  def('Download', 'gdrivedl', 'Google Drive direct-download link', 'gdrivedl <drive link>', ctx => {
    const m = txt(ctx).match(/drive\.google\.com\/(?:file\/d\/|open\?id=)([\w-]+)/);
    if (!m) return usage(ctx, 'gdrivedl <Google Drive file link>');
    return reply(ctx, `⬇️ Direct download:\nhttps://drive.google.com/uc?export=download&id=${m[1]}`);
  });
  def('Download', 'mediafireinfo', 'MediaFire link info (name/size)', 'mediafireinfo <link>', ctx => {
    const url = safeHttpUrl(txt(ctx));
    if (!url || !hostOf(url).includes('mediafire.com')) return usage(ctx, 'mediafireinfo <MediaFire link>');
    return api(ctx, 'MediaFire info', async () => {
      const html = await fetchText(url);
      const name = html.match(/<div class="filename">([^<]+)/)?.[1] || html.match(/og:title" content="([^"]+)/)?.[1];
      const size = html.match(/File size:\s*<span>([^<]+)/)?.[1];
      return reply(ctx, box('📁 MediaFire', [`File: ${name || 'unknown'}`, `Size: ${size || 'unknown'}`, url]));
    });
  });

  // ================= Tools (more utilities) =================
  const tool = (name, desc, usageText, fn) => def('Tools', name, desc, usageText, async ctx => {
    if (!txt(ctx)) return usage(ctx, usageText);
    try { const out = await fn(txt(ctx), ctx); if (out) return reply(ctx, out); }
    catch (e) { return fail(ctx, e.message || 'Could not process that.'); }
  });
  tool('jsonformat', 'Pretty-format JSON', 'jsonformat <json>', t => '```json\n' + JSON.stringify(JSON.parse(t), null, 2).slice(0, 3500) + '\n```');
  tool('jsonvalidate', 'Validate JSON', 'jsonvalidate <json>', t => { JSON.parse(t); return '✅ Valid JSON.'; });
  tool('csv2json', 'Convert CSV to JSON', 'csv2json <csv>', t => {
    const [head, ...rows] = t.split('\n').map(r => r.split(',').map(x => x.trim()));
    const out = rows.filter(r => r.length).map(r => Object.fromEntries(head.map((k, i) => [k, r[i] ?? ''])));
    return '```json\n' + JSON.stringify(out, null, 2).slice(0, 3500) + '\n```';
  });
  tool('slugify', 'Turn text into a URL slug', 'slugify <text>', t =>
    t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''));
  tool('extractemails', 'Extract emails from text', 'extractemails <text>', t => {
    const found = [...new Set(t.match(/[\w.+-]+@[\w-]+\.[\w.]+/g) || [])];
    return found.length ? found.join('\n') : 'No emails found.';
  });
  tool('extractlinks', 'Extract links from text', 'extractlinks <text>', t => {
    const found = [...new Set(t.match(/https?:\/\/[^\s)]+/g) || [])];
    return found.length ? found.join('\n') : 'No links found.';
  });
  tool('extractnumbers', 'Extract numbers from text', 'extractnumbers <text>', t => {
    const found = t.match(/-?\d+(?:\.\d+)?/g) || [];
    return found.length ? `${found.join(', ')}\nSum: ${found.reduce((s, n) => s + Number(n), 0)}` : 'No numbers found.';
  });
  tool('countvowels', 'Count vowels and consonants', 'countvowels <text>', t => {
    const v = (t.match(/[aeiou]/gi) || []).length;
    const c = (t.match(/[bcdfghjklmnpqrstvwxyz]/gi) || []).length;
    return `Vowels: ${v}\nConsonants: ${c}`;
  });
  tool('palindrome', 'Check if text is a palindrome', 'palindrome <text>', t => {
    const clean = t.toLowerCase().replace(/[^a-z0-9]/g, '');
    return clean === [...clean].reverse().join('') ? `✅ "${t}" is a palindrome.` : `❌ "${t}" is not a palindrome.`;
  });
  tool('anagramcheck', 'Check if two words are anagrams', 'anagramcheck word1 word2', (t, ctx) => {
    const [a, b] = ctx.args;
    if (!a || !b) throw new Error('Usage: anagramcheck word1 word2');
    const norm = s => [...s.toLowerCase()].sort().join('');
    return norm(a) === norm(b) ? `✅ ${a} and ${b} are anagrams.` : `❌ ${a} and ${b} are not anagrams.`;
  });
  tool('passwordstrength', 'Check password strength', 'passwordstrength <password>', t => {
    let score = 0;
    if (t.length >= 8) score++; if (t.length >= 12) score++;
    if (/[A-Z]/.test(t) && /[a-z]/.test(t)) score++;
    if (/\d/.test(t)) score++; if (/[^A-Za-z0-9]/.test(t)) score++;
    return `Strength: ${['Very weak', 'Weak', 'Fair', 'Good', 'Strong', 'Excellent'][score]} (${score}/5)`;
  });
  tool('luhncheck', 'Validate a card number (Luhn)', 'luhncheck <number>', t => {
    const digits = t.replace(/\D/g, '');
    if (digits.length < 12) throw new Error('Enter a full card number to validate (it is not stored).');
    let sum = 0;
    [...digits].reverse().forEach((d, i) => {
      let n = Number(d);
      if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
    });
    return sum % 10 === 0 ? '✅ Valid card number format (Luhn).' : '❌ Invalid card number format.';
  });
  tool('phoneformat', 'Format a phone number international', 'phoneformat <number>', t => {
    const d = t.replace(/\D/g, '').replace(/^0/, '255');
    return `+${d}\nWhatsApp: https://wa.me/${d}`;
  });
  tool('datediff', 'Days between two dates', 'datediff YYYY-MM-DD YYYY-MM-DD', (t, ctx) => {
    const [a, b] = ctx.args.map(x => Date.parse(x));
    if (!a || !b) throw new Error('Usage: datediff 2027-01-01 2027-02-01');
    return `${Math.abs(Math.round((b - a) / 86400000))} day(s) between the dates.`;
  });
  tool('adddays', 'Add days to a date', 'adddays YYYY-MM-DD <days>', (t, ctx) => {
    const base = Date.parse(ctx.args[0]); const n = Number(ctx.args[1]);
    if (!base || !Number.isFinite(n)) throw new Error('Usage: adddays 2027-01-01 30');
    return new Date(base + n * 86400000).toISOString().slice(0, 10);
  });
  tool('workdays', 'Working days between two dates', 'workdays YYYY-MM-DD YYYY-MM-DD', (t, ctx) => {
    let [a, b] = ctx.args.map(x => Date.parse(x));
    if (!a || !b) throw new Error('Usage: workdays 2027-01-01 2027-01-31');
    if (a > b) [a, b] = [b, a];
    let count = 0;
    for (let d = a; d <= b; d += 86400000) { const day = new Date(d).getUTCDay(); if (day > 0 && day < 6) count++; }
    return `${count} working day(s) (Mon-Fri).`;
  });
  tool('textstats', 'Reading time and text statistics', 'textstats <text>', t => {
    const words = t.split(/\s+/).filter(Boolean).length;
    const sentences = (t.match(/[.!?]+/g) || []).length;
    return `Words: ${words}\nCharacters: ${t.length}\nSentences: ${sentences}\nReading time: ${Math.max(1, Math.round(words / 200))} min`;
  });
  tool('sortwords', 'Sort words alphabetically', 'sortwords <words>', t =>
    [...new Set(t.split(/[\s,]+/).filter(Boolean))].sort((a, b) => a.localeCompare(b)).join('\n'));
  tool('removelines', 'Remove duplicate lines', 'removelines <text>', t =>
    [...new Set(t.split('\n'))].join('\n'));
  tool('numberlist', 'Number each line of text', 'numberlist <text>', t =>
    t.split('\n').map((l, i) => `${i + 1}. ${l}`).join('\n'));
  tool('bulletlist', 'Turn lines into a bullet list', 'bulletlist <text>', t =>
    t.split('\n').filter(Boolean).map(l => `• ${l}`).join('\n'));
  tool('findreplace', 'Find and replace in text', 'findreplace old|new|text', t => {
    const [oldWord, newWord, ...rest] = t.split('|');
    if (!oldWord || newWord === undefined || !rest.length) throw new Error('Usage: findreplace old|new|your text');
    return rest.join('|').split(oldWord).join(newWord);
  });
  tool('colorinfo', 'Info about a hex colour', 'colorinfo #9CE800', t => {
    const m = t.match(/^#?([0-9a-f]{6})$/i);
    if (!m) throw new Error('Usage: colorinfo #9CE800');
    const [r, g, b] = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16));
    return `#${m[1].toUpperCase()}\nRGB: ${r}, ${g}, ${b}\nCSS: rgb(${r}, ${g}, ${b})`;
  });
  tool('randomcolor', 'Random colour code', 'randomcolor', () => {
    const hex = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `#${hex}`;
  });
  tool('coinvalues', 'Coin combinations for an amount (TZS)', 'coinvalues <amount>', t => {
    let n = Number(t);
    if (!Number.isFinite(n) || n <= 0) throw new Error('Usage: coinvalues 5750');
    const denoms = [10000, 5000, 2000, 1000, 500, 200, 100, 50];
    const parts = [];
    for (const d of denoms) { const c = Math.floor(n / d); if (c) { parts.push(`${c} × ${d.toLocaleString()}`); n -= c * d; } }
    return parts.join('\n') || '0';
  });
  tool('unitprice', 'Price per unit calculator', 'unitprice <total price> <quantity>', (t, ctx) => {
    const [price, qty] = ctx.args.map(Number);
    if (!price || !qty) throw new Error('Usage: unitprice 5000 4');
    return `Per unit: ${(price / qty).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  });
  tool('splitbill', 'Split a bill between people', 'splitbill <total> <people>', (t, ctx) => {
    const [total, people] = ctx.args.map(Number);
    if (!total || !people) throw new Error('Usage: splitbill 60000 4');
    return `Each person pays: ${(total / people).toLocaleString('en-US', { maximumFractionDigits: 2 })}`;
  });
  tool('speedconvert', 'Convert speed with time/distance', 'speedconvert <km> <hours>', (t, ctx) => {
    const [km, hrs] = ctx.args.map(Number);
    if (!km || !hrs) throw new Error('Usage: speedconvert 120 2');
    return `Speed: ${(km / hrs).toFixed(1)} km/h (${(km / hrs / 3.6).toFixed(1)} m/s)`;
  });
  tool('fuelusage', 'Fuel consumption calculator', 'fuelusage <km> <litres>', (t, ctx) => {
    const [km, litres] = ctx.args.map(Number);
    if (!km || !litres) throw new Error('Usage: fuelusage 400 32');
    return `Consumption: ${(litres / km * 100).toFixed(1)} L/100km\nEconomy: ${(km / litres).toFixed(1)} km/L`;
  });

  // ================= Games / Fun (more) =================
  const gameState = new Map();
  const gKey = ctx => `${ctx.jid}:${userPart(ctx.sender)}`;
  def('Games', 'wordscramble', 'Unscramble the word game', 'wordscramble [answer]', async ctx => {
    const key = gKey(ctx);
    const current = gameState.get(key);
    if (current && txt(ctx)) {
      if (txt(ctx).toLowerCase() === current) { gameState.delete(key); return reply(ctx, `🎉 Correct! The word was *${current}*.`); }
      return reply(ctx, '❌ Not yet. Try again, or send .wordscramble for a new word.');
    }
    const word = pick(['whatsapp', 'tanzania', 'football', 'computer', 'elephant', 'mountain', 'rainbow', 'library', 'journey', 'diamond']);
    const scrambled = [...word].sort(() => Math.random() - 0.5).join('');
    gameState.set(key, word);
    return reply(ctx, `🔤 Unscramble: *${scrambled.toUpperCase()}*\nAnswer with .wordscramble <word>`);
  });
  def('Games', 'higherlower', 'Higher or lower number game', 'higherlower [guess]', async ctx => {
    const key = `hl:${gKey(ctx)}`;
    let target = gameState.get(key);
    if (!target || !txt(ctx)) {
      target = randInt(1, 100);
      gameState.set(key, target);
      return reply(ctx, '🎲 I picked a number 1-100. Guess: .higherlower <number>');
    }
    const guess = Number(txt(ctx));
    if (!Number.isInteger(guess)) return usage(ctx, 'higherlower <number>');
    if (guess === target) { gameState.delete(key); return reply(ctx, `🎉 Correct! It was ${target}.`); }
    return reply(ctx, guess < target ? '⬆️ Higher!' : '⬇️ Lower!');
  });
  def('Games', 'emojiquiz', 'Guess the movie/phrase from emojis', 'emojiquiz', ctx => {
    const q = pick([
      ['🦁👑', 'The Lion King'], ['🕷️👨', 'Spider-Man'], ['🚢🧊💔', 'Titanic'],
      ['🧙‍♂️💍', 'The Lord of the Rings'], ['🦇👨', 'Batman'], ['🐠🔍', 'Finding Nemo'],
      ['❄️👸', 'Frozen'], ['🚀🌕', 'Apollo / moon landing'],
    ]);
    return reply(ctx, `🎬 Guess: ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Games', 'flagquiz', 'Guess the country from its flag emoji', 'flagquiz', ctx => {
    const q = pick([['🇹🇿', 'Tanzania'], ['🇰🇪', 'Kenya'], ['🇺🇬', 'Uganda'], ['🇷🇼', 'Rwanda'], ['🇳🇬', 'Nigeria'], ['🇿🇦', 'South Africa'], ['🇬🇭', 'Ghana'], ['🇪🇹', 'Ethiopia']]);
    return reply(ctx, `🏳️ Which country? ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Games', 'animalquiz', 'Animal facts quiz', 'animalquiz', ctx => {
    const q = pick([
      ['Which animal is the largest land mammal?', 'African elephant'],
      ['How many hearts does an octopus have?', '3'],
      ['Which bird cannot fly but swims?', 'Penguin'],
      ['Fastest land animal?', 'Cheetah'],
      ['Which animal sleeps standing up?', 'Horse'],
    ]);
    return reply(ctx, `🐾 ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Games', 'oddoneout', 'Find the odd one out', 'oddoneout', ctx => {
    const q = pick([
      ['Apple, Banana, Carrot, Mango', 'Carrot (vegetable)'],
      ['Dog, Cat, Eagle, Lion', 'Eagle (bird)'],
      ['Red, Blue, Green, Table', 'Table (not a colour)'],
      ['2, 4, 6, 9', '9 (odd number)'],
    ]);
    return reply(ctx, `🧩 Odd one out: ${q[0]}\n\nAnswer: ||${q[1]}||`);
  });
  def('Games', 'memorytest', 'Remember the sequence game', 'memorytest [answer]', async ctx => {
    const key = `mem:${gKey(ctx)}`;
    const current = gameState.get(key);
    if (current && txt(ctx)) {
      const ok = txt(ctx).replace(/\s/g, '') === current;
      gameState.delete(key);
      return reply(ctx, ok ? '🎉 Perfect memory!' : `❌ It was ${current}.`);
    }
    const seq = Array.from({ length: 6 }, () => randInt(0, 9)).join('');
    gameState.set(key, seq);
    return reply(ctx, `🧠 Remember this: *${seq}*\nThen answer: .memorytest <numbers>`);
  });
  def('Games', 'typingtest', 'Typing speed test sentence', 'typingtest', ctx =>
    reply(ctx, `⌨️ Type this as fast as you can:\n\n"${pick([
      'The quick brown fox jumps over the lazy dog',
      'XBOT makes WhatsApp groups easy to manage',
      'Practice makes perfect every single day',
    ])}"`));
  def('Fun', 'wouldyoupick', 'Pick between two random choices', 'wouldyoupick', ctx => {
    const pairs = [['Tea', 'Coffee'], ['Beach', 'Mountains'], ['Day', 'Night'], ['Rice', 'Ugali'], ['Football', 'Basketball'], ['City', 'Village']];
    const [a, b] = pick(pairs);
    return reply(ctx, `🤔 Would you pick:\n1. ${a}\n2. ${b}`);
  });
  def('Fun', 'thisorthat', 'This or that game', 'thisorthat', ctx => {
    const pairs = [['🍕 Pizza', '🍔 Burger'], ['🎬 Movie', '🎵 Music'], ['☀️ Summer', '❄️ Winter'], ['📱 Phone', '💻 Laptop']];
    const [a, b] = pick(pairs);
    return reply(ctx, `${a}  OR  ${b} ?`);
  });
  def('Fun', 'randomfact2', 'Random science fact', 'randomfact2', ctx =>
    reply(ctx, `🔬 ${pick([
      'Honey never spoils — 3000-year-old honey is still edible.',
      'Octopuses have three hearts.',
      'Bananas are berries, but strawberries are not.',
      'Hot water can freeze faster than cold water (Mpemba effect).',
      'There are more possible chess games than atoms in the observable universe.',
    ])}`));
  def('Fun', 'dadjoke', 'Random dad joke', 'dadjoke', ctx =>
    api(ctx, 'dad joke', async () => {
      const d = await fetchJson('https://icanhazdadjoke.com/', { headers: { Accept: 'application/json' } });
      return reply(ctx, `😂 ${d.joke}`);
    }));
  def('Fun', 'advice2', 'Random life advice', 'advice2', ctx =>
    api(ctx, 'advice', async () => {
      const d = await fetchJson('https://api.adviceslip.com/advice');
      return reply(ctx, `💡 ${d.slip.advice}`);
    }));
  def('Fun', 'catfact', 'Random cat fact', 'catfact', ctx =>
    api(ctx, 'cat fact', async () => {
      const d = await fetchJson('https://catfact.ninja/fact');
      return reply(ctx, `🐱 ${d.fact}`);
    }));
  def('Fun', 'dogfact', 'Random dog fact', 'dogfact', ctx =>
    api(ctx, 'dog fact', async () => {
      const d = await fetchJson('https://dogapi.dog/api/v2/facts');
      return reply(ctx, `🐶 ${d.data[0].attributes.body}`);
    }));

  // ================= Search (more sources) =================
  def('Search & Info', 'lyrics', 'Song lyrics search', 'lyrics <artist> - <title>', ctx => {
    const [artist, title] = txt(ctx).split('-').map(s => (s || '').trim());
    if (!artist || !title) return usage(ctx, 'lyrics Eminem - Lose Yourself');
    return api(ctx, 'lyrics', async () => {
      let lyrics = null;
      try {
        const d = await fetchJson(`https://api.lyrics.ovh/v1/${enc(artist)}/${enc(title)}`);
        lyrics = d.lyrics || null;
      } catch { /* fall through to LRCLIB */ }
      if (!lyrics) {
        const hits = await fetchJson(`https://lrclib.net/api/search?track_name=${enc(title)}&artist_name=${enc(artist)}`);
        lyrics = (hits || []).find(x => x.plainLyrics)?.plainLyrics || null;
      }
      if (!lyrics) return fail(ctx, 'Lyrics not found.');
      return reply(ctx, `🎵 ${artist} — ${title}\n\n${lyrics.slice(0, 3500)}`);
    });
  });
  def('Search & Info', 'movieinfo', 'Movie info from Wikipedia/OMDb-style search', 'movieinfo <title>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'movieinfo <title>');
    return api(ctx, 'movie info', async () => {
      const d = await fetchJson(`https://en.wikipedia.org/api/rest_v1/page/summary/${enc(txt(ctx).replace(/\s/g, '_'))}`);
      if (!d.extract) return fail(ctx, `Not found: ${txt(ctx)}`);
      return reply(ctx, box(`🎬 ${d.title}`, [d.extract.slice(0, 900)]));
    });
  });
  def('Search & Info', 'stackoverflow', 'Search Stack Overflow questions', 'stackoverflow <query>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'stackoverflow <query>');
    return api(ctx, 'Stack Overflow', async () => {
      const d = await fetchJson(`https://api.stackexchange.com/2.3/search/advanced?order=desc&sort=relevance&site=stackoverflow&q=${enc(txt(ctx))}`);
      const rows = (d.items || []).slice(0, 5).map(i => `𖣘 ➤ ${i.title}\n     ${i.link}`);
      return reply(ctx, rows.length ? treeBox('💻 STACK OVERFLOW', rows) : 'No results found.');
    });
  });
  def('Search & Info', 'redditsearch', 'Search Reddit posts', 'redditsearch <query>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'redditsearch <query>');
    return api(ctx, 'Reddit search', async () => {
      const d = await fetchJson(`https://www.reddit.com/search.json?limit=5&q=${enc(txt(ctx))}`);
      const rows = (d?.data?.children || []).map(c => `𖣘 ➤ ${c.data.title}\n     https://reddit.com${c.data.permalink}`);
      return reply(ctx, rows.length ? treeBox('🔎 REDDIT', rows) : 'No results found.');
    });
  });
  def('Search & Info', 'dockerhub', 'Docker Hub image info', 'dockerhub <image>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'dockerhub <image>  e.g. dockerhub nginx');
    const name = txt(ctx).includes('/') ? txt(ctx) : `library/${txt(ctx)}`;
    return api(ctx, 'Docker Hub', async () => {
      const d = await fetchJson(`https://hub.docker.com/v2/repositories/${name}/`);
      return reply(ctx, box(`🐳 ${d.name}`, [
        `Pulls: ${(d.pull_count || 0).toLocaleString()}`, `Stars: ${d.star_count || 0}`,
        d.description || '',
      ]));
    });
  });
  def('Search & Info', 'openlibrary', 'Search books on Open Library', 'openlibrary <title>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'openlibrary <title>');
    return api(ctx, 'Open Library', async () => {
      const d = await fetchJson(`https://openlibrary.org/search.json?limit=5&q=${enc(txt(ctx))}`);
      const rows = (d.docs || []).map(b => `𖣘 ➤ ${b.title} — ${(b.author_name || ['Unknown'])[0]} (${b.first_publish_year || '—'})`);
      return reply(ctx, rows.length ? treeBox('📚 BOOKS', rows) : 'No books found.');
    });
  });
  def('Search & Info', 'university', 'Search universities by name/country', 'university <name>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'university <name>');
    return api(ctx, 'universities', async () => {
      const d = await fetchJson(`http://universities.hipolabs.com/search?name=${enc(txt(ctx))}`);
      const rows = (d || []).slice(0, 8).map(u => `𖣘 ➤ ${u.name} (${u.country})\n     ${(u.web_pages || [])[0] || ''}`);
      return reply(ctx, rows.length ? treeBox('🎓 UNIVERSITIES', rows) : 'No universities found.');
    });
  });
  def('Search & Info', 'holidays', 'Public holidays for a country/year', 'holidays TZ 2027', ctx => {
    const code = (ctx.args[0] || 'TZ').toUpperCase();
    const year = Number(ctx.args[1]) || new Date().getFullYear();
    return api(ctx, 'holidays', async () => {
      const d = await fetchJson(`https://date.nager.at/api/v3/PublicHolidays/${year}/${code}`);
      const rows = (d || []).slice(0, 15).map(hday => `𖣘 ➤ ${hday.date} — ${hday.localName}`);
      return reply(ctx, rows.length ? treeBox(`🎉 HOLIDAYS ${code} ${year}`, rows) : `No holiday data for ${code}.`);
    });
  });
  def('Search & Info', 'issnow', 'Where is the ISS right now', 'issnow', ctx =>
    api(ctx, 'ISS position', async () => {
      const d = await fetchJson('http://api.open-notify.org/iss-now.json');
      const { latitude, longitude } = d.iss_position;
      return reply(ctx, `🛰️ ISS now: ${latitude}, ${longitude}\nhttps://maps.google.com/?q=${latitude},${longitude}`);
    }));
  def('Search & Info', 'randomuser', 'Generate a random fake profile', 'randomuser', ctx =>
    api(ctx, 'random user', async () => {
      const d = await fetchJson('https://randomuser.me/api/');
      const u = d.results[0];
      return reply(ctx, box('👤 Random Profile', [
        `Name: ${u.name.first} ${u.name.last}`, `Country: ${u.location.country}`,
        `City: ${u.location.city}`, `Age: ${u.dob.age}`,
      ]));
    }));

  // ================= Group (more admin/info) =================
  def('Group', 'membercount', 'Count group members and admins', 'membercount', async ctx => {
    if (!String(ctx.jid).endsWith('@g.us')) return fail(ctx, 'This command works in a group only.');
    try {
      const meta = await ctx.sock.groupMetadata(ctx.jid);
      const admins = meta.participants.filter(p => p.admin).length;
      return reply(ctx, box('👥 Members', [
        `Total: ${meta.participants.length}`, `Admins: ${admins}`,
        `Members: ${meta.participants.length - admins}`,
      ]));
    } catch { return fail(ctx, 'Could not load group info.'); }
  });
  def('Group', 'groupcreated', 'When this group was created', 'groupcreated', async ctx => {
    if (!String(ctx.jid).endsWith('@g.us')) return fail(ctx, 'This command works in a group only.');
    try {
      const meta = await ctx.sock.groupMetadata(ctx.jid);
      const date = meta.creation ? new Date(meta.creation * 1000).toLocaleDateString('en-GB') : 'unknown';
      return reply(ctx, `📅 Group created: ${date}\nOwner: ${meta.owner ? '+' + userPart(meta.owner) : 'unknown'}`);
    } catch { return fail(ctx, 'Could not load group info.'); }
  });
  def('Group', 'countrycount', 'Members per country code in this group', 'countrycount', async ctx => {
    if (!String(ctx.jid).endsWith('@g.us')) return fail(ctx, 'This command works in a group only.');
    try {
      const meta = await ctx.sock.groupMetadata(ctx.jid);
      const counts = {};
      for (const p of meta.participants) {
        const num = userPart(p.id);
        const code = num.slice(0, num.length > 11 ? 3 : 3);
        counts[code] = (counts[code] || 0) + 1;
      }
      const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 15)
        .map(([code, n]) => `𖣘 ➤ +${code} — ${n} member(s)`);
      return reply(ctx, treeBox('🌍 MEMBERS BY COUNTRY CODE', rows));
    } catch { return fail(ctx, 'Could not load group info.'); }
  });

  // ================= Canvas: photo editing (all kinds) =================
  const photoOp = (name, desc, usageText, fn, needsArg = false) =>
    def('Canvas', name, desc, usageText, async ctx => {
      if (needsArg && !txt(ctx)) return usage(ctx, usageText);
      const buf = await quotedBuffer(ctx, ['imageMessage', 'stickerMessage'], `Quote an image, then send .${name}${needsArg ? ' <value>' : ''}`);
      if (!buf) return;
      try {
        const sharp = (await import('sharp')).default;
        const out = await fn(sharp(buf), ctx, sharp);
        return send(ctx, { image: out, caption: `${desc} — XBOT` });
      } catch (e) { return fail(ctx, e.message || 'Could not edit that image.'); }
    });
  const numArg = (ctx, min, max, defVal) => {
    const n = Number(ctx.args[0]);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : defVal;
  };
  photoOp('enhancephoto', 'Enhance photo (normalize + sharpen)', 'enhancephoto (quote image)', s => s.normalize().sharpen().png().toBuffer());
  photoOp('denoisephoto', 'Reduce photo noise', 'denoisephoto (quote image)', s => s.median(3).png().toBuffer());
  photoOp('vintagephoto', 'Vintage film look', 'vintagephoto (quote image)', s => s.modulate({ saturation: 0.7, brightness: 1.05 }).tint('#d8b98a').png().toBuffer());
  photoOp('warmphoto', 'Warm colour grade', 'warmphoto (quote image)', s => s.tint('#ffb37a').modulate({ saturation: 1.15 }).png().toBuffer());
  photoOp('coldphoto', 'Cold colour grade', 'coldphoto (quote image)', s => s.tint('#8ab8ff').modulate({ saturation: 1.1 }).png().toBuffer());
  photoOp('duotonephoto', 'Duotone photo effect', 'duotonephoto (quote image)', s => s.grayscale().tint('#7dd3fc').png().toBuffer());
  photoOp('thresholdphoto', 'Black/white threshold photo', 'thresholdphoto (quote image)', s => s.grayscale().threshold(140).png().toBuffer());
  photoOp('pixelatephoto', 'Pixelate a photo', 'pixelatephoto (quote image)', async s => {
    const meta = await s.metadata();
    const w = Math.max(8, Math.round((meta.width || 800) / 24));
    return s.resize(w).resize(meta.width || 800, null, { kernel: 'nearest' }).png().toBuffer();
  });
  photoOp('pencilsketch', 'Pencil sketch effect', 'pencilsketch (quote image)', s => s.grayscale().negate().blur(2).png().toBuffer());
  photoOp('cartoonphoto', 'Cartoon/posterize effect', 'cartoonphoto (quote image)', s => s.modulate({ saturation: 1.6 }).threshold(200).png().toBuffer());
  photoOp('oilpaintphoto', 'Oil-paint style effect', 'oilpaintphoto (quote image)', s => s.median(5).modulate({ saturation: 1.4 }).sharpen().png().toBuffer());
  photoOp('glowphoto', 'Soft glow effect', 'glowphoto (quote image)', async (s, ctx, sharp) => {
    const base = await s.png().toBuffer();
    const glow = await sharp(base).blur(18).modulate({ brightness: 1.25 }).png().toBuffer();
    return sharp(base).composite([{ input: glow, blend: 'screen' }]).png().toBuffer();
  });
  photoOp('vignettephoto', 'Vignette dark edges', 'vignettephoto (quote image)', async (s, ctx, sharp) => {
    const meta = await s.metadata();
    const w = Math.min(meta.width || 800, 1080); const ht = Math.round(w * ((meta.height || 800) / (meta.width || 800)));
    const overlay = Buffer.from(`<svg width="${w}" height="${ht}"><defs><radialGradient id="v" cx="50%" cy="50%" r="72%"><stop offset="62%" stop-color="black" stop-opacity="0"/><stop offset="100%" stop-color="black" stop-opacity="0.72"/></radialGradient></defs><rect width="${w}" height="${ht}" fill="url(#v)"/></svg>`);
    return s.resize(w, ht).composite([{ input: overlay }]).png().toBuffer();
  });
  photoOp('mirrorphoto', 'Mirror-half photo effect', 'mirrorphoto (quote image)', async (s, ctx, sharp) => {
    const meta = await s.metadata();
    const w = Math.min(meta.width || 800, 1000); const ht = Math.round(w * ((meta.height || 800) / (meta.width || 800)));
    const half = await sharp(await s.resize(w, ht).png().toBuffer())
      .extract({ left: 0, top: 0, width: Math.floor(w / 2), height: ht }).png().toBuffer();
    const mirrored = await sharp(half).flop().png().toBuffer();
    return sharp({ create: { width: w, height: ht, channels: 4, background: '#000000' } })
      .composite([{ input: half, left: 0, top: 0 }, { input: mirrored, left: Math.floor(w / 2), top: 0 }]).png().toBuffer();
  });
  photoOp('upscalephoto', 'Upscale photo 2x', 'upscalephoto (quote image)', async s => {
    const meta = await s.metadata();
    return s.resize(Math.min((meta.width || 512) * 2, 2048)).sharpen().png().toBuffer();
  });
  photoOp('thumbnailphoto', 'Make a small thumbnail', 'thumbnailphoto (quote image)', s => s.resize(256, 256, { fit: 'cover' }).jpeg({ quality: 80 }).toBuffer());
  photoOp('rotate180', 'Rotate photo 180 degrees', 'rotate180 (quote image)', s => s.rotate(180).png().toBuffer());
  photoOp('rotateleft', 'Rotate photo left (270 degrees)', 'rotateleft (quote image)', s => s.rotate(270).png().toBuffer());
  photoOp('framegold', 'Gold frame around photo', 'framegold (quote image)', s => s.extend({ top: 36, bottom: 36, left: 36, right: 36, background: '#c9a227' }).png().toBuffer());
  photoOp('frameblack', 'Black frame around photo', 'frameblack (quote image)', s => s.extend({ top: 36, bottom: 36, left: 36, right: 36, background: '#000000' }).png().toBuffer());
  photoOp('framewhite', 'White polaroid frame around photo', 'framewhite (quote image)', s => s.extend({ top: 30, bottom: 110, left: 30, right: 30, background: '#ffffff' }).png().toBuffer());
  photoOp('redchannel', 'Red channel only', 'redchannel (quote image)', s => s.extractChannel('red').png().toBuffer());
  photoOp('greenchannel', 'Green channel only', 'greenchannel (quote image)', s => s.extractChannel('green').png().toBuffer());
  photoOp('bluechannel', 'Blue channel only', 'bluechannel (quote image)', s => s.extractChannel('blue').png().toBuffer());
  photoOp('brightness', 'Set photo brightness (0.2-2)', 'brightness <value> (quote image)', (s, ctx) => s.modulate({ brightness: numArg(ctx, 0.2, 2, 1.2) }).png().toBuffer(), true);
  photoOp('contrastphoto', 'Set photo contrast (0.5-2)', 'contrastphoto <value> (quote image)', (s, ctx) => {
    const c = numArg(ctx, 0.5, 2, 1.3);
    return s.linear(c, -(128 * c) + 128).png().toBuffer();
  }, true);
  photoOp('saturationphoto', 'Set photo saturation (0-3)', 'saturationphoto <value> (quote image)', (s, ctx) => s.modulate({ saturation: numArg(ctx, 0, 3, 1.5) }).png().toBuffer(), true);
  photoOp('huephoto', 'Shift photo hue (degrees)', 'huephoto <degrees> (quote image)', (s, ctx) => s.modulate({ hue: numArg(ctx, -180, 180, 40) }).png().toBuffer(), true);
  photoOp('blurlevel', 'Blur photo by level (1-50)', 'blurlevel <level> (quote image)', (s, ctx) => s.blur(numArg(ctx, 1, 50, 8)).png().toBuffer(), true);
  photoOp('rotateangle', 'Rotate photo by angle', 'rotateangle <degrees> (quote image)', (s, ctx) => s.rotate(numArg(ctx, -360, 360, 45), { background: '#00000000' }).png().toBuffer(), true);
  photoOp('resizewidth', 'Resize photo to a width', 'resizewidth <px> (quote image)', (s, ctx) => s.resize(Math.round(numArg(ctx, 64, 2048, 800))).png().toBuffer(), true);
  photoOp('tintphoto', 'Tint photo with a colour', 'tintphoto <#hex> (quote image)', (s, ctx) => {
    const color = txt(ctx).match(/^#?[0-9a-f]{6}$/i)?.[0];
    if (!color) throw new Error('Usage: tintphoto #ff8800 (quote an image)');
    return s.tint(color.startsWith('#') ? color : `#${color}`).png().toBuffer();
  }, true);
  photoOp('textoverlay', 'Add text over a photo', 'textoverlay <text> (quote image)', async (s, ctx) => {
    const meta = await s.metadata();
    const w = Math.min(meta.width || 800, 1080);
    const overlay = Buffer.from(`<svg width="${w}" height="120"><rect width="${w}" height="120" fill="rgba(0,0,0,0.5)"/><text x="${w / 2}" y="80" font-family="sans-serif" font-size="54" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml(txt(ctx).slice(0, 40))}</text></svg>`);
    return s.resize({ width: w }).composite([{ input: overlay, gravity: 'south' }]).png().toBuffer();
  }, true);
  photoOp('emojioverlay', 'Add a big emoji over a photo', 'emojioverlay <emoji> (quote image)', async (s, ctx) => {
    const meta = await s.metadata();
    const w = Math.min(meta.width || 800, 1080);
    const overlay = Buffer.from(`<svg width="300" height="300"><text x="150" y="230" font-size="240" text-anchor="middle">${escXml(txt(ctx).slice(0, 4))}</text></svg>`);
    return s.resize({ width: w }).composite([{ input: overlay, gravity: 'southeast' }]).png().toBuffer();
  }, true);
  photoOp('cropphoto', 'Crop photo centre square/rect', 'cropphoto <width%> (quote image)', async (s, ctx) => {
    const pct = numArg(ctx, 10, 100, 60) / 100;
    const meta = await s.metadata();
    const w = Math.floor((meta.width || 800) * pct); const ht = Math.floor((meta.height || 800) * pct);
    return s.extract({
      left: Math.floor(((meta.width || 800) - w) / 2),
      top: Math.floor(((meta.height || 800) - ht) / 2),
      width: w, height: ht,
    }).png().toBuffer();
  }, true);
  photoOp('opacityphoto', 'Make photo semi-transparent PNG', 'opacityphoto <0.1-1> (quote image)', async (s, ctx, sharp) => {
    const alpha = numArg(ctx, 0.1, 1, 0.6);
    const base = await s.ensureAlpha().png().toBuffer();
    const meta = await sharp(base).metadata();
    const mask = Buffer.from(`<svg width="${meta.width}" height="${meta.height}"><rect width="${meta.width}" height="${meta.height}" fill="white" fill-opacity="${alpha}"/></svg>`);
    return sharp(base).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  }, true);
  photoOp('gammaphoto', 'Gamma-correct a photo', 'gammaphoto <1-3> (quote image)', (s, ctx) => s.gamma(numArg(ctx, 1, 3, 1.6)).png().toBuffer(), true);
  photoOp('normalizephoto', 'Normalize photo contrast', 'normalizephoto (quote image)', s => s.normalize().png().toBuffer());
  photoOp('clahephoto', 'CLAHE contrast enhancement', 'clahephoto (quote image)', s => s.clahe({ width: 3, height: 3 }).png().toBuffer());
  photoOp('shadowphoto', 'Add drop shadow frame', 'shadowphoto (quote image)', async (s, ctx, sharp) => {
    const img = await s.resize({ width: 880 }).png().toBuffer();
    const meta = await sharp(img).metadata();
    return sharp({ create: { width: 1000, height: (meta.height || 800) + 120, channels: 4, background: '#e5e7eb' } })
      .composite([{ input: img, left: 70, top: 50 }]).png().toBuffer();
  });

  // ================= More unique commands =================
  tool('base32encode', 'Encode text to Base32', 'base32encode <text>', t => {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bytes = Buffer.from(t);
    let bits = 0; let value = 0; let out = '';
    for (const b of bytes) {
      value = (value << 8) | b; bits += 8;
      while (bits >= 5) { out += alphabet[(value >>> (bits - 5)) & 31]; bits -= 5; }
    }
    if (bits > 0) out += alphabet[(value << (5 - bits)) & 31];
    return out;
  });
  tool('crc32', 'CRC32 checksum of text', 'crc32 <text>', t => {
    let crc = 0xFFFFFFFF;
    for (const b of Buffer.from(t)) {
      crc ^= b;
      for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
    }
    return ((crc ^ 0xFFFFFFFF) >>> 0).toString(16).padStart(8, '0');
  });
  tool('jwtdecode', 'Decode a JWT payload (no verify)', 'jwtdecode <token>', t => {
    const parts = t.split('.');
    if (parts.length < 2) throw new Error('Not a JWT token.');
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    return JSON.stringify(payload, null, 2).slice(0, 3000);
  });
  tool('wordfrequency', 'Most frequent words in text', 'wordfrequency <text>', t => {
    const counts = {};
    for (const w of t.toLowerCase().match(/[a-z']+/g) || []) counts[w] = (counts[w] || 0) + 1;
    return Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 15)
      .map(([w, n]) => `${w}: ${n}`).join('\n') || 'No words found.';
  });
  tool('reversewords', 'Reverse word order', 'reversewords <text>', t => t.split(/\s+/).reverse().join(' '));
  tool('sentencecase', 'Sentence case text', 'sentencecase <text>', t =>
    t.toLowerCase().replace(/(^\s*\w|[.!?]\s*\w)/g, c => c.toUpperCase()));
  tool('isbncheck', 'Validate an ISBN-13', 'isbncheck <isbn>', t => {
    const d = t.replace(/\D/g, '');
    if (d.length !== 13) throw new Error('Enter a 13-digit ISBN.');
    const sum = [...d].reduce((s, ch, i) => s + Number(ch) * (i % 2 ? 3 : 1), 0);
    return sum % 10 === 0 ? '✅ Valid ISBN-13.' : '❌ Invalid ISBN-13.';
  });
  tool('eancheck', 'Validate an EAN-13 barcode', 'eancheck <barcode>', t => {
    const d = t.replace(/\D/g, '');
    if (d.length !== 13) throw new Error('Enter a 13-digit barcode.');
    const sum = [...d.slice(0, 12)].reduce((s, ch, i) => s + Number(ch) * (i % 2 ? 3 : 1), 0);
    const check = (10 - (sum % 10)) % 10;
    return check === Number(d[12]) ? '✅ Valid EAN-13 barcode.' : '❌ Invalid EAN-13 barcode.';
  });
  def('Tools', 'exchangemoney', 'Convert money between currencies', 'exchangemoney 100 USD TZS', async ctx => {
    const [amount, from, to] = ctx.args;
    if (!Number(amount) || !from || !to) return usage(ctx, 'exchangemoney 100 USD TZS');
    return api(ctx, 'currency conversion', async () => {
      const d = await fetchJson(`https://open.er-api.com/v6/latest/${from.toUpperCase()}`);
      const rate = d.rates?.[to.toUpperCase()];
      if (!rate) return fail(ctx, `Unknown currency: ${to}`);
      return reply(ctx, `💱 ${amount} ${from.toUpperCase()} = ${(Number(amount) * rate).toLocaleString('en-US', { maximumFractionDigits: 2 })} ${to.toUpperCase()}`);
    });
  });
  def('Tools', 'sslcheck', 'Check a website SSL certificate expiry', 'sslcheck <domain>', async ctx => {
    const host = txt(ctx).replace(/^https?:\/\//, '').split('/')[0];
    if (!host) return usage(ctx, 'sslcheck example.com');
    try {
      const tls = await import('node:tls');
      const cert = await new Promise((resolve, reject) => {
        const socket = tls.connect(443, host, { servername: host, timeout: 8000 }, () => {
          const c = socket.getPeerCertificate();
          socket.end();
          resolve(c);
        });
        socket.on('error', reject);
        socket.on('timeout', () => { socket.destroy(); reject(new Error('timeout')); });
      });
      const days = Math.floor((Date.parse(cert.valid_to) - Date.now()) / 86400000);
      return reply(ctx, box(`🔒 SSL — ${host}`, [
        `Issuer: ${cert.issuer?.O || cert.issuer?.CN || '—'}`,
        `Valid from: ${cert.valid_from}`,
        `Expires: ${cert.valid_to} (${days} day(s) left)`,
      ]));
    } catch { return fail(ctx, `Could not read SSL certificate for ${host}.`); }
  });
  const FUN_GENS = [
    ['petname', 'Random pet name ideas', ['Simba', 'Zuri', 'Kito', 'Nala', 'Chui', 'Tembo', 'Paka', 'Mbwa', 'Rafiki', 'Jabari']],
    ['bandname', 'Random band name', ['The Midnight Simbas', 'Electric Baobab', 'Dar City Rebels', 'Neon Safari', 'The Kilimanjaro Club']],
    ['heroname', 'Random superhero name', ['Captain Kilimanjaro', 'The Night Falcon', 'Mama Lightning', 'Shadow of Dar', 'Doctor Baobab']],
    ['villainname', 'Random villain name', ['Lord Blackout', 'The Silent Hyena', 'Doctor Mirage', 'Queen of Shadows', 'The Iron Jackal']],
    ['movietitle', 'Random movie title idea', ['The Last Train to Mwanza', 'Shadows Over Zanzibar', 'One Night in Dar', 'The Baobab Secret', 'Speed of the Savanna']],
    ['tonguetwister', 'Random tongue twister', ['She sells seashells by the seashore', 'Red lorry, yellow lorry', 'Peter Piper picked a peck of pickled peppers', 'Unique New York, unique New York']],
    ['showerthought', 'Random shower thought', ['Your future self is watching you right now through memories.', 'A book is a device to ignite imagination.', 'Nobody is too busy; it is about priorities.', 'The word "bed" looks like a bed.']],
    ['pun', 'Random pun', ['I used to be a banker, but I lost interest.', 'Time flies like an arrow; fruit flies like a banana.', 'The math book looked sad because it had too many problems.', 'I am reading a book about anti-gravity. It is impossible to put down.']],
    ['luckynumber', 'Your lucky number today', null],
    ['luckycolor', 'Your lucky colour today', ['Lime green', 'Royal blue', 'Sunset orange', 'Gold', 'Purple', 'Turquoise', 'Crimson']],
    ['birthstone', 'Birthstone by month', null],
    ['chinesezodiac', 'Chinese zodiac by birth year', null],
    ['dreammeaning', 'Common dream meanings', null],
    ['personalitytest', 'Quick personality type', ['The Leader — bold and decisive', 'The Helper — kind and loyal', 'The Thinker — curious and calm', 'The Creator — imaginative and free', 'The Explorer — brave and restless']],
  ];
  for (const [name, desc, items] of FUN_GENS) {
    def('Fun', name, desc, name === 'birthstone' || name === 'chinesezodiac' || name === 'dreammeaning' ? `${name} <value>` : name, ctx => {
      if (name === 'luckynumber') return reply(ctx, `🍀 Your lucky number today: ${randInt(1, 99)}`);
      if (name === 'birthstone') {
        const stones = ['Garnet', 'Amethyst', 'Aquamarine', 'Diamond', 'Emerald', 'Pearl', 'Ruby', 'Peridot', 'Sapphire', 'Opal', 'Topaz', 'Turquoise'];
        const month = Number(ctx.args[0]);
        if (!month || month < 1 || month > 12) return usage(ctx, 'birthstone <month 1-12>');
        return reply(ctx, `💎 Birthstone for month ${month}: ${stones[month - 1]}`);
      }
      if (name === 'chinesezodiac') {
        const year = Number(ctx.args[0]);
        if (!year) return usage(ctx, 'chinesezodiac <birth year>');
        const animals = ['Rat', 'Ox', 'Tiger', 'Rabbit', 'Dragon', 'Snake', 'Horse', 'Goat', 'Monkey', 'Rooster', 'Dog', 'Pig'];
        return reply(ctx, `🐉 Chinese zodiac for ${year}: ${animals[(year - 4) % 12]}`);
      }
      if (name === 'dreammeaning') {
        if (!txt(ctx)) return usage(ctx, 'dreammeaning <thing>  e.g. dreammeaning water');
        const meanings = {
          water: 'emotions and renewal', flying: 'freedom and ambition', teeth: 'anxiety about appearance',
          snake: 'hidden fear or healing', money: 'self-worth and security', school: 'feeling tested in life',
          wedding: 'commitment and new beginnings', death: 'an ending making room for change',
        };
        const hit = Object.entries(meanings).find(([k]) => txt(ctx).toLowerCase().includes(k));
        return reply(ctx, hit ? `🌙 Dreaming of ${hit[0]} often means ${hit[1]}.` : `🌙 Dreams about "${txt(ctx)}" usually reflect what is on your mind lately.`);
      }
      return reply(ctx, `✨ ${pick(items)}`);
    });
  }
  def('Search & Info', 'githubrepo', 'GitHub repository info', 'githubrepo owner/repo', ctx => {
    if (!/^[\w.-]+\/[\w.-]+$/.test(txt(ctx))) return usage(ctx, 'githubrepo owner/repo');
    return api(ctx, 'GitHub repo', async () => {
      const d = await fetchJson(`https://api.github.com/repos/${txt(ctx)}`);
      return reply(ctx, box(`🐙 ${d.full_name}`, [
        d.description || '', `⭐ Stars: ${d.stargazers_count}`, `🍴 Forks: ${d.forks_count}`,
        `Language: ${d.language || '—'}`, d.html_url,
      ]));
    });
  });
  def('Search & Info', 'cratesio', 'Rust crate info from crates.io', 'cratesio <crate>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'cratesio <crate>');
    return api(ctx, 'crates.io', async () => {
      const d = await fetchJson(`https://crates.io/api/v1/crates/${enc(txt(ctx))}`);
      const c = d.crate;
      return reply(ctx, box(`🦀 ${c.name}`, [c.description || '', `Version: ${c.max_version}`, `Downloads: ${(c.downloads || 0).toLocaleString()}`]));
    });
  });
  def('Search & Info', 'rubygems', 'Ruby gem info', 'rubygems <gem>', ctx => {
    if (!txt(ctx)) return usage(ctx, 'rubygems <gem>');
    return api(ctx, 'RubyGems', async () => {
      const d = await fetchJson(`https://rubygems.org/api/v1/gems/${enc(txt(ctx))}.json`);
      return reply(ctx, box(`💎 ${d.name}`, [d.info || '', `Version: ${d.version}`, `Downloads: ${(d.downloads || 0).toLocaleString()}`]));
    });
  });
  def('Islamic', 'salahrakats', 'Rakats for each prayer', 'salahrakats', ctx =>
    reply(ctx, treeBox('🕌 RAKATS (FARD)', [
      '𖣘 ➤ Fajr — 2', '𖣘 ➤ Dhuhr — 4', '𖣘 ➤ Asr — 4',
      '𖣘 ➤ Maghrib — 3', '𖣘 ➤ Isha — 4', '𖣘 ➤ Jumuah — 2 (Friday)',
    ])));
  def('Islamic', 'wuduguide', 'How to make wudu step by step', 'wuduguide', ctx =>
    reply(ctx, box('💧 Wudu Steps', [
      '1. Intention (niyyah) and Bismillah', '2. Wash hands 3 times', '3. Rinse mouth 3 times',
      '4. Rinse nose 3 times', '5. Wash face 3 times', '6. Wash arms to elbows 3 times',
      '7. Wipe head and ears once', '8. Wash feet to ankles 3 times',
    ])));
  def('Islamic', 'inheritancecalc', 'Basic Islamic inheritance shares', 'inheritancecalc <amount>', ctx => {
    const amount = Number(ctx.args[0]);
    if (!amount || amount <= 0) return usage(ctx, 'inheritancecalc <estate amount>');
    const fmt = n => Math.round(n).toLocaleString('en-US');
    return reply(ctx, box('⚖️ Inheritance Shares (guide)', [
      `Estate: ${fmt(amount)}`,
      `Wife (with children) 1/8: ${fmt(amount / 8)}`,
      `Husband (with children) 1/4: ${fmt(amount / 4)}`,
      `Mother 1/6: ${fmt(amount / 6)}`,
      `Father 1/6: ${fmt(amount / 6)}`,
      `One daughter 1/2: ${fmt(amount / 2)}`,
      'Consult a scholar for exact division.',
    ]));
  });
  def('RPG', 'classchoose', 'Choose your RPG class', 'classchoose warrior|mage|archer|healer', async ctx => {
    const cls = txt(ctx).toLowerCase();
    if (!['warrior', 'mage', 'archer', 'healer'].includes(cls)) return usage(ctx, 'classchoose warrior|mage|archer|healer');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all); p.class = cls;
    await rpgSave(ctx, all);
    return reply(ctx, `⚔️ Class chosen: ${cls}. May your journey be legendary!`);
  });
  def('RPG', 'craft', 'Craft an item from gold + materials', 'craft sword|shield|potion', async ctx => {
    const item = SHOP.find(i => i.id === txt(ctx).toLowerCase());
    if (!item) return usage(ctx, 'craft sword|shield|potion');
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    const cost = Math.floor(item.price * 0.6);
    if (p.gold < cost) return fail(ctx, `Crafting ${item.name} needs ${cost} gold in materials.`);
    if (Math.random() < 0.2) { p.gold -= cost; await rpgSave(ctx, all); return reply(ctx, `🔨 Crafting failed! Materials lost (${cost} gold).`); }
    p.gold -= cost; p.inventory.push(item.id); gainXp(p, 25);
    await rpgSave(ctx, all);
    return reply(ctx, `🔨 Crafted ${item.name} for ${cost} gold! +25 XP`);
  });
  def('RPG', 'treasurehunt', 'Hunt for buried treasure', 'treasurehunt', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (Date.now() - (p.lastTreasure || 0) < 3600000) return fail(ctx, 'Treasure hunt is once per hour.');
    p.lastTreasure = Date.now();
    if (Math.random() < 0.5) {
      const gold = randInt(200, 1000); p.gold += gold; gainXp(p, 45);
      await rpgSave(ctx, all);
      return reply(ctx, `💰 Treasure found! +${gold} gold, +45 XP.\n${rpgLine(p)}`);
    }
    await rpgSave(ctx, all);
    return reply(ctx, '🗺️ You dug everywhere... no treasure this time.');
  });


  def('Tools', 'timeago', 'How long ago a date was', 'timeago YYYY-MM-DD', ctx => {
    const t = Date.parse(txt(ctx));
    if (!t) return usage(ctx, 'timeago 2026-01-01');
    const days = Math.floor((Date.now() - t) / 86400000);
    return reply(ctx, days >= 0 ? `${days} day(s) ago.` : `In ${-days} day(s).`);
  });
  def('Islamic', 'duaoftheday', 'Dua of the day', 'duaoftheday', ctx =>
    reply(ctx, `🤲 ${pick([
      'Allahumma inni as-aluka ilman nafi-an, wa rizqan tayyiban, wa amalan mutaqabbalan. (O Allah, I ask You for beneficial knowledge, good provision and accepted deeds.)',
      'Rabbana atina fid-dunya hasanah, wa fil-akhirati hasanah, wa qina adhaban-nar. (Our Lord, give us good in this world and good in the Hereafter.)',
      'Hasbunallahu wa ni-mal wakeel. (Allah is sufficient for us, and He is the best Disposer of affairs.)',
      'Allahumma a-inni ala dhikrika wa shukrika wa husni ibadatik. (O Allah, help me remember You, thank You and worship You excellently.)',
    ])}`));
  def('Islamic', 'hadithoftheday', 'Hadith of the day', 'hadithoftheday', ctx =>
    reply(ctx, `📜 ${pick([
      '"The best among you are those who learn the Quran and teach it." (Bukhari)',
      '"Make things easy and do not make them difficult." (Bukhari)',
      '"The most beloved deeds to Allah are those done most consistently, even if small." (Bukhari)',
      '"Whoever believes in Allah and the Last Day, let him speak good or remain silent." (Bukhari)',
    ])}`));
  def('RPG', 'sellall', 'Sell all RPG items', 'sellall', async ctx => {
    const all = rpgAll(ctx); const p = rpgMe(ctx, all);
    if (!p.inventory.length) return fail(ctx, 'Inventory is empty.');
    const gold = p.inventory.reduce((s, id) => s + Math.floor((SHOP.find(i => i.id === id)?.price || 0) / 2), 0);
    p.inventory = []; p.gold += gold;
    await rpgSave(ctx, all);
    return reply(ctx, `✅ Sold everything for ${gold} gold.\n${rpgLine(p)}`);
  });
  def('Sticker', 'stickerquote', 'Quote sticker with author', 'stickerquote text | author', async ctx => {
    const [quote, author] = txt(ctx).split('|').map(s => (s || '').trim());
    if (!quote) return usage(ctx, 'stickerquote Stay strong | Micknella');
    const lines = wrapText(quote, 14);
    const startY = 220 - (lines.length - 1) * 44;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512">
<rect x="14" y="14" width="484" height="484" rx="70" fill="#0b1020" stroke="#9CE800" stroke-width="8"/>
<text x="256" y="120" font-size="90" text-anchor="middle">💬</text>
${lines.map((l, i) => `<text x="256" y="${startY + 80 + i * 88}" font-family="sans-serif" font-size="56" font-weight="bold" fill="#ffffff" text-anchor="middle">${escXml(l)}</text>`).join('')}
<text x="256" y="450" font-family="sans-serif" font-size="40" fill="#9CE800" text-anchor="middle">— ${escXml(author || 'XBOT')}</text></svg>`;
    return sendStickerSvg(ctx, svg);
  });
  def('Download', 'audiomackdl', 'Download an Audiomack track as MP3', 'audiomackdl <link>', async ctx => {
    const url = safeHttpUrl(txt(ctx));
    if (!url || !hostOf(url).includes('audiomack.com')) return usage(ctx, 'audiomackdl <Audiomack link>');
    return sendDownload(ctx, url, { audioOnly: true });
  });
  def('Games', 'charades', 'Charades prompt generator', 'charades', ctx =>
    reply(ctx, `🎭 Act this out (no talking): *${pick(['brushing teeth', 'riding a bicycle', 'fishing', 'playing football', 'cooking ugali', 'dancing', 'swimming', 'driving a bus'])}*`));
  def('Group', 'groupage', 'Age of this group in days', 'groupage', async ctx => {
    if (!String(ctx.jid).endsWith('@g.us')) return fail(ctx, 'This command works in a group only.');
    try {
      const meta = await ctx.sock.groupMetadata(ctx.jid);
      if (!meta.creation) return fail(ctx, 'Group creation date unavailable.');
      const days = Math.floor((Date.now() / 1000 - meta.creation) / 86400);
      return reply(ctx, `📅 This group is ${days} day(s) old.`);
    } catch { return fail(ctx, 'Could not load group info.'); }
  });

}
