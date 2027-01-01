// XBOT extra commands — 240 commands in 10 categories (24 each):
// Sports, Anime, Text Effects, Logo, Education, Religion, Health,
// Finance, Science, Geography. No aliases. Registered via registerExtraCommands.
// Cached promise for the world-countries dataset (see Geography); module-level
// so re-registering commands reuses it. Cleared on failure so a retry refetches.
let countriesCache = null;
export function registerExtraCommands(def, h) {
  const { reply, usage, fail, box, pick, randInt, fmtNum, fetchJson, api, sendImage, hashCode } = h;
  const txt = ctx => (ctx.argText || '').trim();
  const argsOf = ctx => (ctx.args && ctx.args.length ? ctx.args : txt(ctx).split(/\s+/).filter(Boolean));
  const nums = (ctx, n) => {
    const a = argsOf(ctx).slice(0, n).map(Number);
    return a.length >= n && a.every(Number.isFinite) ? a : null;
  };
  const f = (n, d = 2) => fmtNum(Number(Number(n).toFixed(d)));
  const enc = encodeURIComponent;
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const gcd = (a, b) => (b ? gcd(b, a % b) : Math.abs(a));
  const isMale = s => /^(m|male|man|boy)$/i.test(s || '');
  const isFemale = s => /^(f|female|woman|girl)$/i.test(s || '');
  const sexOf = ctx => { const a = argsOf(ctx)[0]; return isMale(a) ? 'male' : isFemale(a) ? 'female' : null; };
  const parseDate = s => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? d : null;
  };
  const fmtDate = d => d.toISOString().slice(0, 10);
  const addDays = (d, n) => new Date(d.getTime() + n * 86400000);
  const apiReply = (ctx, label, url, format) => api(ctx, label, async () => {
    const out = format(await fetchJson(url));
    if (!out) return fail(ctx, `No results found for ${label}.`);
    return reply(ctx, out);
  });
  const needText = (ctx, u) => (txt(ctx) ? null : usage(ctx, u));

  // ================= SPORTS =================
  const TSDB = 'https://www.thesportsdb.com/api/v1/json/3';
  def('Sports', 'teaminfo', 'Football team info (league, stadium, country)', 'teaminfo <team>', ctx => {
    if (needText(ctx, 'teaminfo <team>  e.g. teaminfo Arsenal')) return;
    return apiReply(ctx, 'team info', `${TSDB}/searchteams.php?t=${enc(txt(ctx))}`, d => {
      const t = d?.teams?.[0]; if (!t) return null;
      return box(`⚽ ${t.strTeam}`, [
        `League: ${t.strLeague || '—'}`, `Country: ${t.strCountry || '—'}`,
        `Stadium: ${t.strStadium || '—'}`, `Founded: ${t.intFormedYear || '—'}`,
        ...(t.strDescriptionEN ? ['', String(t.strDescriptionEN).slice(0, 400) + '…'] : []),
      ]);
    });
  });
  def('Sports', 'nextmatch', 'Next scheduled match for a team', 'nextmatch <team>', ctx => {
    if (needText(ctx, 'nextmatch <team>  e.g. nextmatch Arsenal')) return;
    return api(ctx, 'next match', async () => {
      const team = (await fetchJson(`${TSDB}/searchteams.php?t=${enc(txt(ctx))}`))?.teams?.[0];
      if (!team?.idTeam) return fail(ctx, `Team not found: ${txt(ctx)}`);
      const ev = (await fetchJson(`${TSDB}/eventsnext.php?id=${team.idTeam}`))?.events?.[0];
      if (!ev) return fail(ctx, `No upcoming match listed for ${team.strTeam}.`);
      return reply(ctx, box('📅 Next Match', [
        ev.strEvent || `${ev.strHomeTeam} vs ${ev.strAwayTeam}`,
        `Date: ${ev.dateEvent || '—'}${ev.strTime ? ` ${ev.strTime} UTC` : ''}`,
        `League: ${ev.strLeague || '—'}`, `Venue: ${ev.strVenue || '—'}`,
      ]));
    });
  });
  def('Sports', 'playerinfo', 'Football player info (team, position, nationality)', 'playerinfo <player>', ctx => {
    if (needText(ctx, 'playerinfo <player>  e.g. playerinfo Bukayo Saka')) return;
    return apiReply(ctx, 'player info', `${TSDB}/searchplayers.php?p=${enc(txt(ctx))}`, d => {
      const p = d?.player?.[0]; if (!p) return null;
      return box(`👟 ${p.strPlayer}`, [
        `Team: ${p.strTeam || '—'}`, `Position: ${p.strPosition || '—'}`,
        `Nationality: ${p.strNationality || '—'}`, `Born: ${p.dateBorn || '—'}`,
        ...(p.strDescriptionEN ? ['', String(p.strDescriptionEN).slice(0, 350) + '…'] : []),
      ]);
    });
  });
  def('Sports', 'leaguetable', 'League table (premier, laliga, seriea, bundesliga, ligue1 or league id)', 'leaguetable <league>', ctx => {
    const leagues = { premier: 4328, epl: 4328, laliga: 4335, seriea: 4332, bundesliga: 4331, ligue1: 4334, championship: 4329, eredivisie: 4337 };
    const key = txt(ctx).toLowerCase().replace(/[\s_-]/g, '');
    const id = leagues[key] || (/^\d+$/.test(key) ? key : null);
    if (!id) return usage(ctx, 'leaguetable <premier|laliga|seriea|bundesliga|ligue1|championship|eredivisie>');
    const now = new Date(), y = now.getUTCFullYear();
    const season = now.getUTCMonth() >= 6 ? `${y}-${y + 1}` : `${y - 1}-${y}`;
    return apiReply(ctx, 'league table', `${TSDB}/lookuptable.php?l=${id}&s=${season}`, d => {
      const rows = d?.table; if (!rows?.length) return null;
      return box(`🏆 League Table ${season}`, rows.slice(0, 20).map(r =>
        `${r.intRank}. ${r.strTeam} — ${r.intPoints} pts (P${r.intPlayed} W${r.intWin} D${r.intDraw} L${r.intLoss}, GD ${r.intGoalDifference})`));
    });
  });
  def('Sports', 'f1standings', 'Formula 1 driver championship standings', 'f1standings', ctx =>
    apiReply(ctx, 'F1 standings', 'https://api.jolpi.ca/ergast/f1/current/driverstandings.json', d => {
      const list = d?.MRData?.StandingsTable?.StandingsLists?.[0]?.DriverStandings;
      if (!list?.length) return null;
      return box('🏎️ F1 Driver Standings', list.slice(0, 15).map(s =>
        `${s.position}. ${s.Driver?.givenName} ${s.Driver?.familyName} (${s.Constructors?.[0]?.name || '—'}) — ${s.points} pts, ${s.wins} wins`));
    }));
  def('Sports', 'f1next', 'Next Formula 1 race (date, circuit, place)', 'f1next', ctx =>
    apiReply(ctx, 'next F1 race', 'https://api.jolpi.ca/ergast/f1/current/next.json', d => {
      const r = d?.MRData?.RaceTable?.Races?.[0]; if (!r) return null;
      return box('🏎️ Next F1 Race', [
        r.raceName, `Round: ${r.round}`, `Date: ${r.date}${r.time ? ` ${r.time.replace('Z', ' UTC')}` : ''}`,
        `Circuit: ${r.Circuit?.circuitName || '—'}`,
        `Place: ${r.Circuit?.Location?.locality || ''}, ${r.Circuit?.Location?.country || ''}`,
      ]);
    }));
  def('Sports', 'headtohead', 'Recent meetings between two teams', 'headtohead <team1> vs <team2>', ctx => {
    const parts = txt(ctx).split(/\s+vs\.?\s+/i).map(s => s.trim()).filter(Boolean);
    if (parts.length !== 2) return usage(ctx, 'headtohead <team1> vs <team2>  e.g. headtohead Arsenal vs Chelsea');
    const q = `${parts[0].replace(/\s+/g, '_')}_vs_${parts[1].replace(/\s+/g, '_')}`;
    return apiReply(ctx, 'head to head', `${TSDB}/searchevents.php?e=${enc(q)}`, d => {
      const evs = d?.event; if (!evs?.length) return null;
      return box(`⚔️ ${parts[0]} vs ${parts[1]}`, evs.slice(-6).map(e =>
        `${e.dateEvent || ''} ${e.strHomeTeam} ${e.intHomeScore ?? '-'}–${e.intAwayScore ?? '-'} ${e.strAwayTeam}`));
    });
  });
  const SPORT_QUIZ = [
    ['How many players does a football team field at once?', '11'],
    ['In which country was the first FIFA World Cup held in 1930?', 'Uruguay'],
    ['How long is a standard football match, excluding extra time?', '90 minutes'],
    ['Which country has won the most FIFA World Cups?', 'Brazil (5)'],
    ['How many rings are on the Olympic flag?', '5'],
    ['In tennis, what is a score of zero called?', 'Love'],
    ['How many points is a touchdown worth in American football?', '6'],
    ['Which sport uses a shuttlecock?', 'Badminton'],
    ['How many holes are played in a standard round of golf?', '18'],
    ['What distance is a marathon, roughly?', '42.2 km'],
    ['In basketball, how many points is a free throw worth?', '1'],
    ['Which boxer was known as "The Greatest"?', 'Muhammad Ali'],
  ];
  def('Sports', 'sportquiz', 'A sports quiz question', 'sportquiz', ctx => {
    const [q, a] = pick(SPORT_QUIZ);
    return reply(ctx, `🏅 *Sports Quiz*\n\n${q}\n\nThink first…\nAnswer: ||${a}||`);
  });
  def('Sports', 'formation', 'Explain a football formation like 4-3-3', 'formation <x-x-x>', ctx => {
    const parts = txt(ctx).split('-').map(Number);
    if (parts.length < 3 || parts.length > 5 || parts.some(n => !Number.isInteger(n) || n < 1 || n > 6) || parts.reduce((s, n) => s + n, 0) !== 10)
      return usage(ctx, 'formation <x-x-x>  e.g. formation 4-3-3 (lines must total 10 outfield players)');
    const notes = { '4-3-3': 'Attacking: two wingers support one striker, midfield triangle controls possession.',
      '4-4-2': 'Classic balanced shape: two banks of four, two strikers up front.',
      '3-5-2': 'Three centre-backs, wing-backs give width, two strikers.',
      '4-2-3-1': 'Double pivot protects defence, three creators behind one striker.',
      '5-3-2': 'Defensive: five at the back, counter-attack through two strikers.',
      '4-1-4-1': 'Single holding midfielder screens the defence, compact midfield four.' };
    const labels = parts.map((n, i) => i === 0 ? `${n} defenders` : i === parts.length - 1 ? `${n} forwards` : `${n} midfielders`);
    return reply(ctx, box(`⚽ Formation ${parts.join('-')}`, [
      `Shape: GK + ${labels.join(' + ')}`,
      notes[parts.join('-')] || 'Custom shape: balance comes from how the lines shift when attacking and defending.',
    ]));
  });
  def('Sports', 'offsiderule', 'Explain the football offside rule simply', 'offsiderule', ctx => reply(ctx, box('🚩 Offside Rule', [
    'A player is offside if, when a team-mate plays the ball, they are in the opponents\' half and nearer the goal line than both the ball and the second-last opponent (usually the last defender plus goalkeeper).',
    'Being in an offside position is only an offence when they play the ball or interfere with play/an opponent.',
    'No offside from a goal kick, throw-in or corner kick.',
    'Hands and arms do not count when judging position.',
  ])));
  def('Sports', 'pace', 'Running pace and speed from distance and time', 'pace <km> <minutes|mm:ss>', ctx => {
    const a = argsOf(ctx); const km = Number(a[0]);
    let mins = Number(a[1]);
    if (/^\d+:\d{1,2}$/.test(a[1] || '')) { const [m, s] = a[1].split(':').map(Number); mins = m + s / 60; }
    if (!(km > 0) || !(mins > 0)) return usage(ctx, 'pace <km> <minutes|mm:ss>  e.g. pace 10 50:00');
    const pace = mins / km, pm = Math.floor(pace), ps = Math.round((pace - pm) * 60);
    return reply(ctx, box('🏃 Pace', [`Distance: ${f(km)} km in ${f(mins)} min`,
      `Pace: ${pm}:${String(ps).padStart(2, '0')} min/km`, `Speed: ${f(km / (mins / 60))} km/h`]));
  });
  def('Sports', 'caloriesrun', 'Estimate calories burned running', 'caloriesrun <weight kg> <km>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] <= 0 || n[1] <= 0) return usage(ctx, 'caloriesrun <weight kg> <km>  e.g. caloriesrun 70 10');
    return reply(ctx, `🔥 Running ${f(n[1])} km at ${f(n[0])} kg burns about *${f(n[0] * n[1] * 1.036, 0)} kcal* (estimate, ~1.04 kcal/kg/km).`);
  });
  def('Sports', 'onerepmax', 'Estimate one-rep max from weight and reps (Epley)', 'onerepmax <weight kg> <reps>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] <= 0 || n[1] < 1 || n[1] > 30) return usage(ctx, 'onerepmax <weight kg> <reps>  e.g. onerepmax 80 8');
    const orm = n[1] === 1 ? n[0] : n[0] * (1 + n[1] / 30);
    return reply(ctx, box('🏋️ One-Rep Max', [`Lifted: ${f(n[0])} kg × ${f(n[1], 0)} reps`,
      `Estimated 1RM: ${f(orm, 1)} kg`, `80% training weight: ${f(orm * 0.8, 1)} kg`, `60% training weight: ${f(orm * 0.6, 1)} kg`]));
  });
  def('Sports', 'heartratezones', 'Heart-rate training zones from age', 'heartratezones <age>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 5 || n[0] > 100) return usage(ctx, 'heartratezones <age>  e.g. heartratezones 25');
    const max = 220 - n[0];
    const zone = (lo, hi, name) => `${name}: ${Math.round(max * lo)}–${Math.round(max * hi)} bpm`;
    return reply(ctx, box('❤️ Heart-Rate Zones', [`Age ${f(n[0], 0)} → estimated max HR ${max} bpm`,
      zone(0.5, 0.6, 'Zone 1 recovery'), zone(0.6, 0.7, 'Zone 2 endurance'), zone(0.7, 0.8, 'Zone 3 tempo'),
      zone(0.8, 0.9, 'Zone 4 threshold'), zone(0.9, 1, 'Zone 5 maximum'), 'Estimate only — stop if you feel pain or dizziness.']));
  });
  def('Sports', 'vo2max', 'Estimate VO2 max from a 12-minute Cooper run', 'vo2max <metres in 12 min>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 500 || n[0] > 6000) return usage(ctx, 'vo2max <metres run in 12 minutes>  e.g. vo2max 2800');
    const v = (n[0] - 504.9) / 44.73;
    const level = v < 35 ? 'below average' : v < 42 ? 'average' : v < 50 ? 'good' : v < 56 ? 'excellent' : 'elite range';
    return reply(ctx, `🫁 Cooper test ${f(n[0], 0)} m → VO2 max ≈ *${f(v, 1)} ml/kg/min* (${level} for a typical adult; age/sex norms vary).`);
  });
  def('Sports', 'elo', 'New Elo ratings after a match', 'elo <ratingA> <ratingB> <scoreA 1|0.5|0> [K]', ctx => {
    const n = nums(ctx, 3); const k = Number(argsOf(ctx)[3]) || 32;
    if (!n || ![0, 0.5, 1].includes(n[2])) return usage(ctx, 'elo <ratingA> <ratingB> <1 win|0.5 draw|0 loss> [K=32]  e.g. elo 1600 1500 1');
    const ea = 1 / (1 + 10 ** ((n[1] - n[0]) / 400));
    return reply(ctx, box('♟️ Elo Update', [`Expected score A: ${f(ea * 100, 1)}%`,
      `A: ${f(n[0], 0)} → ${f(n[0] + k * (n[2] - ea), 1)}`, `B: ${f(n[1], 0)} → ${f(n[1] + k * ((1 - n[2]) - (1 - ea)), 1)}`]));
  });
  def('Sports', 'penaltyodds', 'Probability of scoring penalties (binomial)', 'penaltyodds <penalties> [success %]', ctx => {
    const n = nums(ctx, 1); const p = clamp((Number(argsOf(ctx)[1]) || 76) / 100, 0.01, 0.99);
    if (!n || n[0] < 1 || n[0] > 20) return usage(ctx, 'penaltyodds <penalties> [success % = 76]  e.g. penaltyodds 5');
    return reply(ctx, box('🎯 Penalty Odds', [`${f(n[0], 0)} penalties at ${f(p * 100, 0)}% each`,
      `Score all: ${f(p ** n[0] * 100, 1)}%`, `Score at least one: ${f((1 - (1 - p) ** n[0]) * 100, 1)}%`,
      `Expected scored: ${f(n[0] * p)}`]));
  });
  def('Sports', 'tournamentpoints', 'Points, max points and points per game from W D L', 'tournamentpoints <wins> <draws> <losses>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v < 0)) return usage(ctx, 'tournamentpoints <wins> <draws> <losses>  e.g. tournamentpoints 10 4 2');
    const played = n[0] + n[1] + n[2]; if (!played) return fail(ctx, 'Played matches cannot be zero.');
    const pts = n[0] * 3 + n[1];
    return reply(ctx, box('🏆 Tournament Points', [`Played ${played}: W${n[0]} D${n[1]} L${n[2]}`,
      `Points: ${pts} of ${played * 3} possible`, `Points per game: ${f(pts / played)}`]));
  });
  def('Sports', 'groupstage', 'Matches in a round-robin group stage', 'groupstage <teams> [legs]', ctx => {
    const n = nums(ctx, 1); const legs = clamp(Number(argsOf(ctx)[1]) || 1, 1, 4);
    if (!n || n[0] < 2 || n[0] > 64) return usage(ctx, 'groupstage <teams> [legs=1]  e.g. groupstage 4');
    const perTeam = (n[0] - 1) * legs;
    return reply(ctx, box('👥 Group Stage', [`Teams: ${f(n[0], 0)}, legs: ${legs}`,
      `Total matches: ${n[0] * (n[0] - 1) / 2 * legs}`, `Matches per team: ${perTeam}`, `Max points per team: ${perTeam * 3}`]));
  });
  def('Sports', 'goalaverage', 'Goal average (goals for ÷ goals against)', 'goalaverage <goals for> <goals against>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v < 0)) return usage(ctx, 'goalaverage <goals for> <goals against>  e.g. goalaverage 40 20');
    if (n[1] === 0) return reply(ctx, `⚽ Goal average: ${n[0]} scored, 0 conceded — average is infinite (perfect defence so far).`);
    return reply(ctx, `⚽ Goal average: ${f(n[0], 0)} ÷ ${f(n[1], 0)} = *${f(n[0] / n[1], 3)}* (goal difference ${n[0] - n[1] >= 0 ? '+' : ''}${f(n[0] - n[1], 0)}).`);
  });
  def('Sports', 'winrate', 'Win percentage from wins and matches', 'winrate <wins> <matches>', ctx => {
    const n = nums(ctx, 2); if (!n || n[1] <= 0 || n[0] < 0 || n[0] > n[1]) return usage(ctx, 'winrate <wins> <matches>  e.g. winrate 18 30');
    return reply(ctx, `📊 Win rate: ${f(n[0], 0)}/${f(n[1], 0)} = *${f(n[0] / n[1] * 100, 1)}%* (${f(n[1] - n[0], 0)} matches not won).`);
  });
  def('Sports', 'battingaverage', 'Cricket batting average (runs ÷ dismissals)', 'battingaverage <runs> <dismissals>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 0 || n[1] < 0) return usage(ctx, 'battingaverage <runs> <times out>  e.g. battingaverage 1250 25');
    if (n[1] === 0) return reply(ctx, `🏏 Batting average: ${f(n[0], 0)} runs and never out — average is not defined yet.`);
    return reply(ctx, `🏏 Batting average: ${f(n[0], 0)} ÷ ${f(n[1], 0)} = *${f(n[0] / n[1])}* runs per dismissal.`);
  });
  def('Sports', 'netrunrate', 'Cricket net run rate', 'netrunrate <runsFor> <oversFor> <runsAgainst> <oversAgainst>', ctx => {
    const n = nums(ctx, 4); if (!n || n.some(v => v < 0)) return usage(ctx, 'netrunrate <runsFor> <oversFor> <runsAgainst> <oversAgainst>  e.g. netrunrate 300 50 250 50');
    const overs = o => Math.floor(o) + Math.round((o - Math.floor(o)) * 10) / 6;
    if (overs(n[1]) <= 0 || overs(n[3]) <= 0 || Math.round((n[1] % 1) * 10) > 5 || Math.round((n[3] % 1) * 10) > 5)
      return fail(ctx, 'Overs use cricket notation: 19.3 means 19 overs and 3 balls (balls digit 0–5).');
    const nrr = n[0] / overs(n[1]) - n[2] / overs(n[3]);
    return reply(ctx, `🏏 Net run rate: ${f(n[0] / overs(n[1]), 3)} − ${f(n[2] / overs(n[3]), 3)} = *${nrr >= 0 ? '+' : ''}${f(nrr, 3)}*`);
  });
  def('Sports', 'wilks', 'Wilks powerlifting score', 'wilks <male|female> <bodyweight kg> <total kg>', ctx => {
    const sex = sexOf(ctx); const n = argsOf(ctx).slice(1).map(Number);
    if (!sex || n.length < 2 || n.some(v => !(v > 0))) return usage(ctx, 'wilks <male|female> <bodyweight kg> <total kg>  e.g. wilks male 83 600');
    const c = sex === 'male'
      ? [-216.0475144, 16.2606339, -0.002388645, -0.00113732, 7.01863e-6, -1.291e-8]
      : [594.31747775582, -27.23842536447, 0.82112226871, -0.00930733913, 4.731582e-5, -9.054e-8];
    const x = n[0], denom = c[0] + c[1] * x + c[2] * x ** 2 + c[3] * x ** 3 + c[4] * x ** 4 + c[5] * x ** 5;
    return reply(ctx, `🏋️ Wilks score (${sex}, ${f(x)} kg, total ${f(n[1])} kg): *${f(500 / denom * n[1], 1)} points*`);
  });

  // ================= ANIME =================
  const REACTIONS = [
    ['hug', 'hugs'], ['kiss', 'kisses'], ['slap', 'slaps'], ['pat', 'pats'],
    ['bonk', 'bonks'], ['wink', 'winks at'], ['blush', 'blushes at'], ['cry', 'cries with'],
    ['dance', 'dances with'], ['wave', 'waves at'], ['highfive', 'high-fives'], ['poke', 'pokes'],
    ['cuddle', 'cuddles'], ['bite', 'bites'], ['glomp', 'glomps'], ['smug', 'looks smug at'],
    ['happy', 'is happy with'], ['cringe', 'cringes at'],
  ];
  for (const [name, verb] of REACTIONS) {
    def('Anime', name, `Anime ${name} reaction image`, `${name} [@user]`, ctx => {
      const senderNum = String(ctx.sender || '').split('@')[0].split(':')[0].replace(/\D/g, '');
      const targetRaw = txt(ctx).replace(/^@/, '');
      const targetNum = /^\d{7,15}$/.test(targetRaw) ? targetRaw : null;
      const who = targetRaw ? `@${targetRaw}` : 'everyone';
      const caption = `💫 @${senderNum || 'someone'} ${verb} ${who}`;
      const mentions = [...(senderNum ? [`${senderNum}@s.whatsapp.net`] : []), ...(targetNum ? [`${targetNum}@s.whatsapp.net`] : [])];
      return api(ctx, `${name} reaction`, async () => {
        const d = await fetchJson(`https://api.waifu.pics/sfw/${name}`);
        if (!d?.url) return fail(ctx, `No ${name} image found right now.`);
        return reply(ctx, caption, { image: { url: d.url }, ...(mentions.length ? { mentions } : {}) });
      });
    });
  }
  const JIKAN = 'https://api.jikan.moe/v4';
  def('Anime', 'animesearch', 'Search anime (score, episodes, synopsis)', 'animesearch <title>', ctx => {
    if (needText(ctx, 'animesearch <title>  e.g. animesearch Naruto')) return;
    return apiReply(ctx, 'anime search', `${JIKAN}/anime?q=${enc(txt(ctx))}&limit=1`, d => {
      const a = d?.data?.[0]; if (!a) return null;
      return box(`🎌 ${a.title}`, [`Score: ${a.score ?? '—'} · Episodes: ${a.episodes ?? '—'} · ${a.status || ''}`,
        `Type: ${a.type || '—'} · Year: ${a.year || '—'}`,
        ...(a.synopsis ? ['', String(a.synopsis).slice(0, 450) + '…'] : []), ...(a.url ? [a.url] : [])]);
    });
  });
  def('Anime', 'mangasearch', 'Search manga (score, chapters, synopsis)', 'mangasearch <title>', ctx => {
    if (needText(ctx, 'mangasearch <title>  e.g. mangasearch One Piece')) return;
    return apiReply(ctx, 'manga search', `${JIKAN}/manga?q=${enc(txt(ctx))}&limit=1`, d => {
      const m = d?.data?.[0]; if (!m) return null;
      return box(`📖 ${m.title}`, [`Score: ${m.score ?? '—'} · Chapters: ${m.chapters ?? '—'} · Volumes: ${m.volumes ?? '—'}`,
        `Status: ${m.status || '—'}`,
        ...(m.synopsis ? ['', String(m.synopsis).slice(0, 450) + '…'] : []), ...(m.url ? [m.url] : [])]);
    });
  });
  def('Anime', 'charactersearch', 'Search an anime character', 'charactersearch <name>', ctx => {
    if (needText(ctx, 'charactersearch <name>  e.g. charactersearch Luffy')) return;
    return apiReply(ctx, 'character search', `${JIKAN}/characters?q=${enc(txt(ctx))}&limit=1`, d => {
      const c = d?.data?.[0]; if (!c) return null;
      return box(`🌸 ${c.name}`, [
        ...(c.nicknames?.length ? [`Nicknames: ${c.nicknames.join(', ')}`] : []),
        `Favourites: ${c.favorites ?? '—'}`,
        ...(c.about ? ['', String(c.about).replace(/\s+/g, ' ').slice(0, 450) + '…'] : []),
        ...(c.url ? [c.url] : [])]);
    });
  });
  def('Anime', 'topanime', 'Top rated anime right now (MyAnimeList)', 'topanime', ctx =>
    apiReply(ctx, 'top anime', `${JIKAN}/top/anime?limit=10`, d => {
      if (!d?.data?.length) return null;
      return box('🏆 Top Anime', d.data.map((a, i) => `${i + 1}. ${a.title} — ⭐ ${a.score ?? '—'}`));
    }));
  def('Anime', 'animeseason', 'Anime airing this season', 'animeseason', ctx =>
    apiReply(ctx, 'season anime', `${JIKAN}/seasons/now?limit=10`, d => {
      if (!d?.data?.length) return null;
      return box('📺 This Season', d.data.map((a, i) => `${i + 1}. ${a.title} — ⭐ ${a.score ?? '—'} (${a.type || 'TV'})`));
    }));
  const ANIME_FACTS = [
    'The word "anime" comes from the English word "animation" and in Japan it means all animation, not only Japanese works.',
    'Sazae-san, first aired in 1969, is the longest-running animated TV series in the world.',
    'Spirited Away (2001) won the Academy Award for Best Animated Feature.',
    'One Piece manga, created by Eiichiro Oda in 1997, is the best-selling manga series of all time.',
    'Astro Boy (1963), by Osamu Tezuka, helped define the look of modern anime.',
    'Your Name (2016) became one of the highest-grossing anime films ever made.',
    'Dragon Ball creator Akira Toriyama first worked as a manga artist on Dr. Slump.',
    'Studio Ghibli was founded in 1985 by Hayao Miyazaki and Isao Takahata.',
    'Naruto ran for 720 episodes across Naruto and Naruto: Shippuden.',
    'The Pokémon anime began in 1997, a year after the first games.',
  ];
  def('Anime', 'animefact', 'A true anime fact', 'animefact', ctx => reply(ctx, `🎌 ${pick(ANIME_FACTS)}`));

  // ================= TEXT EFFECTS =================
  const mapChars = (s, fn) => [...s].map(fn).join('');
  const rangeMap = (upper, lower, digit, exceptions = {}) => ch => {
    if (exceptions[ch]) return exceptions[ch];
    const c = ch.codePointAt(0);
    if (upper && c >= 65 && c <= 90) return String.fromCodePoint(upper + c - 65);
    if (lower && c >= 97 && c <= 122) return String.fromCodePoint(lower + c - 97);
    if (digit && c >= 48 && c <= 57) return String.fromCodePoint(digit + c - 48);
    return ch;
  };
  const tableMap = table => ch => table[ch] ?? table[ch.toLowerCase()] ?? ch;
  const textCmd = (name, desc, fn) => def('Text Effects', name, desc, `${name} <text>`, ctx => {
    if (needText(ctx, `${name} <text>`)) return;
    return reply(ctx, fn(txt(ctx)));
  });
  textCmd('bubbletext', 'Bubble letters text', s => mapChars(s, rangeMap(0x24B6, 0x24D0, null, { 0: '⓪', 1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦', 8: '⑧', 9: '⑨' })));
  textCmd('squaretext', 'Squared letters text', s => mapChars(s.toUpperCase(), rangeMap(0x1F130, null, null)));
  textCmd('zalgo', 'Glitchy zalgo text', s => {
    const marks = ['\u0300', '\u0301', '\u0302', '\u0303', '\u0304', '\u0306', '\u0307', '\u0308', '\u030a', '\u030b', '\u030c', '\u0313', '\u0314', '\u0334', '\u0335', '\u0336', '\u034f', '\u0352', '\u0357', '\u0366', '\u0367', '\u0368', '\u0369', '\u036a'];
    return [...s].map((ch, i) => ch === ' ' ? ch : ch + [0, 1, 2].map(k => marks[hashCode(ch + i + ':' + k) % marks.length]).join('')).join('');
  });
  const MORSE = { a: '.-', b: '-...', c: '-.-.', d: '-..', e: '.', f: '..-.', g: '--.', h: '....', i: '..', j: '.---', k: '-.-', l: '.-..', m: '--', n: '-.', o: '---', p: '.--.', q: '--.-', r: '.-.', s: '...', t: '-', u: '..-', v: '...-', w: '.--', x: '-..-', y: '-.--', z: '--..', 0: '-----', 1: '.----', 2: '..---', 3: '...--', 4: '....-', 5: '.....', 6: '-....', 7: '--...', 8: '---..', 9: '----.', '.': '.-.-.-', ',': '--..--', '?': '..--..', '!': '-.-.--' };
  textCmd('morse', 'Text to Morse code', s => s.toLowerCase().split(/\s+/).map(w => [...w].map(ch => MORSE[ch] || '').filter(Boolean).join(' ')).join(' / '));
  textCmd('unmorse', 'Morse code to text', s => {
    const rev = Object.fromEntries(Object.entries(MORSE).map(([k, v]) => [v, k]));
    return s.split('/').map(w => w.trim().split(/\s+/).map(code => rev[code] || '?').join('')).join(' ').toUpperCase();
  });
  textCmd('leetspeak', 'Leet speak text (a→4, e→3…)', s => mapChars(s, tableMap({ a: '4', b: '8', e: '3', g: '6', i: '1', l: '1', o: '0', s: '5', t: '7', z: '2' })));
  const caesarShift = (s, shift) => mapChars(s, ch => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCharCode(65 + ((c - 65 + shift) % 26 + 26) % 26);
    if (c >= 97 && c <= 122) return String.fromCharCode(97 + ((c - 97 + shift) % 26 + 26) % 26);
    return ch;
  });
  textCmd('rot13', 'ROT13 cipher text', s => caesarShift(s, 13));
  def('Text Effects', 'caesar', 'Caesar cipher with your shift', 'caesar <shift> <text>', ctx => {
    const a = argsOf(ctx); const shift = Number(a[0]);
    if (!Number.isInteger(shift) || a.length < 2) return usage(ctx, 'caesar <shift> <text>  e.g. caesar 3 hello');
    return reply(ctx, caesarShift(a.slice(1).join(' '), shift));
  });
  textCmd('atbash', 'Atbash cipher (a↔z, b↔y…)', s => mapChars(s, ch => {
    const c = ch.codePointAt(0);
    if (c >= 65 && c <= 90) return String.fromCharCode(155 - c);
    if (c >= 97 && c <= 122) return String.fromCharCode(219 - c);
    return ch;
  }));
  textCmd('vaporwave', 'Fullwidth vaporwave text', s => mapChars(s, ch => {
    const c = ch.codePointAt(0);
    if (ch === ' ') return '\u3000';
    return c >= 33 && c <= 126 ? String.fromCodePoint(c + 0xFEE0) : ch;
  }));
  textCmd('smallcaps', 'Small caps text', s => mapChars(s, tableMap({ a: 'ᴀ', b: 'ʙ', c: 'ᴄ', d: 'ᴅ', e: 'ᴇ', f: 'ꜰ', g: 'ɢ', h: 'ʜ', i: 'ɪ', j: 'ᴊ', k: 'ᴋ', l: 'ʟ', m: 'ᴍ', n: 'ɴ', o: 'ᴏ', p: 'ᴘ', q: 'ꞯ', r: 'ʀ', s: 'ꜱ', t: 'ᴛ', u: 'ᴜ', v: 'ᴠ', w: 'ᴡ', y: 'ʏ', z: 'ᴢ' })));
  textCmd('superscript', 'Superscript text', s => mapChars(s, tableMap({ 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', a: 'ᵃ', b: 'ᵇ', c: 'ᶜ', d: 'ᵈ', e: 'ᵉ', f: 'ᶠ', g: 'ᵍ', h: 'ʰ', i: 'ⁱ', j: 'ʲ', k: 'ᵏ', l: 'ˡ', m: 'ᵐ', n: 'ⁿ', o: 'ᵒ', p: 'ᵖ', r: 'ʳ', s: 'ˢ', t: 'ᵗ', u: 'ᵘ', v: 'ᵛ', w: 'ʷ', x: 'ˣ', y: 'ʸ', z: 'ᶻ' })));
  textCmd('subscript', 'Subscript text', s => mapChars(s, tableMap({ 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', a: 'ₐ', e: 'ₑ', h: 'ₕ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', l: 'ₗ', m: 'ₘ', n: 'ₙ', o: 'ₒ', p: 'ₚ', r: 'ᵣ', s: 'ₛ', t: 'ₜ', u: 'ᵤ', v: 'ᵥ', x: 'ₓ' })));
  textCmd('strikethrough', 'Strikethrough text', s => mapChars(s, ch => ch === ' ' ? ch : ch + '\u0336'));
  textCmd('underline', 'Underlined text', s => mapChars(s, ch => ch === ' ' ? ch : ch + '\u0332'));
  textCmd('boldtext', 'Unicode bold text', s => mapChars(s, rangeMap(0x1D400, 0x1D41A, 0x1D7CE)));
  textCmd('italictext', 'Unicode italic text', s => mapChars(s, rangeMap(0x1D434, 0x1D44E, null, { h: 'ℎ' })));
  textCmd('monospace', 'Unicode monospace text', s => mapChars(s, rangeMap(0x1D670, 0x1D68A, 0x1D7F6)));
  textCmd('fraktur', 'Fraktur (gothic) text', s => mapChars(s, rangeMap(0x1D504, 0x1D51E, null, { C: 'ℭ', H: 'ℌ', I: 'ℑ', R: 'ℜ', Z: 'ℨ' })));
  textCmd('doublestruck', 'Double-struck text', s => mapChars(s, rangeMap(0x1D538, 0x1D552, 0x1D7D8, { C: 'ℂ', H: 'ℍ', N: 'ℕ', P: 'ℙ', Q: 'ℚ', R: 'ℝ', Z: 'ℤ' })));
  textCmd('circled', 'Negative circled letters and numbers', s => mapChars(s.toUpperCase(), rangeMap(0x1F150, null, null, { 0: '⓪', 1: '①', 2: '②', 3: '③', 4: '④', 5: '⑤', 6: '⑥', 7: '⑦', 8: '⑧', 9: '⑨' })));
  textCmd('upsidedown', 'Upside-down text', s => [...s].reverse().map(tableMap({
    a: 'ɐ', b: 'q', c: 'ɔ', d: 'p', e: 'ǝ', f: 'ɟ', g: 'ƃ', h: 'ɥ', i: 'ᴉ', j: 'ɾ', k: 'ʞ', l: 'l', m: 'ɯ', n: 'u', o: 'o', p: 'd', q: 'b', r: 'ɹ', s: 's', t: 'ʇ', u: 'n', v: 'ʌ', w: 'ʍ', x: 'x', y: 'ʎ', z: 'z',
    0: '0', 1: 'Ɩ', 2: 'ᄅ', 3: 'Ɛ', 4: 'ㄣ', 5: 'ϛ', 6: '9', 7: 'ㄥ', 8: '8', 9: '6', '?': '¿', '!': '¡', '.': '˙', ',': "'", "'": ',', '(': ')', ')': '(', '[': ']', ']': '[', '{': '}', '}': '{',
  })).join(''));
  textCmd('spacedtext', 'Spaced out text', s => s.split(/\s+/).map(w => [...w].join(' ')).join('   '));
  textCmd('claptext', 'Clap emoji between words', s => s.split(/\s+/).join(' 👏 ') + ' 👏');

  // ================= LOGO =================
  const escXml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const seeded = (i, salt) => { const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453; return x - Math.floor(x); };
  function logoPattern(kind, color) {
    let out = '';
    if (kind === 'stars') for (let i = 0; i < 90; i++)
      out += `<circle cx="${(seeded(i, 1) * 1000).toFixed(0)}" cy="${(seeded(i, 2) * 600).toFixed(0)}" r="${(1 + seeded(i, 3) * 2.4).toFixed(1)}" fill="${color}" opacity="${(0.35 + seeded(i, 4) * 0.65).toFixed(2)}"/>`;
    else if (kind === 'dots') for (let x = 40; x < 1000; x += 64) for (let y = 40; y < 600; y += 64)
      out += `<circle cx="${x}" cy="${y}" r="4" fill="${color}" opacity="0.28"/>`;
    else if (kind === 'diagonal') for (let x = -600; x < 1100; x += 46)
      out += `<line x1="${x}" y1="620" x2="${x + 620}" y2="-20" stroke="${color}" stroke-width="13" opacity="0.20"/>`;
    else if (kind === 'grid') { for (let x = 0; x <= 1000; x += 50) out += `<line x1="${x}" y1="0" x2="${x}" y2="600" stroke="${color}" stroke-width="1.5" opacity="0.30"/>`;
      for (let y = 0; y <= 600; y += 50) out += `<line x1="0" y1="${y}" x2="1000" y2="${y}" stroke="${color}" stroke-width="1.5" opacity="0.30"/>`; }
    else if (kind === 'waves') for (let r = 0; r < 5; r++)
      out += `<path d="M0 ${420 + r * 42} Q 125 ${380 + r * 42} 250 ${420 + r * 42} T 500 ${420 + r * 42} T 750 ${420 + r * 42} T 1000 ${420 + r * 42} L1000 600 L0 600 Z" fill="${color}" opacity="${0.14 + r * 0.09}"/>`;
    else if (kind === 'rays') for (let i = 0; i < 24; i++) { const a = i * Math.PI / 12;
      out += `<line x1="500" y1="300" x2="${(500 + Math.cos(a) * 720).toFixed(0)}" y2="${(300 + Math.sin(a) * 720).toFixed(0)}" stroke="${color}" stroke-width="17" opacity="0.14"/>`; }
    else if (kind === 'grain') for (let r = 0; r < 14; r++)
      out += `<path d="M0 ${30 + r * 42} C 250 ${10 + r * 42}, 750 ${55 + r * 42}, 1000 ${30 + r * 42}" fill="none" stroke="${color}" stroke-width="5" opacity="0.28"/>`;
    else if (kind === 'trees') for (let i = 0; i < 12; i++) { const x = 30 + i * 84, hh = 130 + seeded(i, 7) * 120;
      out += `<polygon points="${x},600 ${x + 34},${600 - hh} ${x + 68},600" fill="${color}" opacity="0.55"/>`; }
    else if (kind === 'dunes') out = `<circle cx="810" cy="130" r="72" fill="${color}" opacity="0.9"/>
      <path d="M0 470 Q 300 380 560 460 T 1000 440 L1000 600 L0 600 Z" fill="${color}" opacity="0.35"/>
      <path d="M0 530 Q 350 450 700 525 T 1000 515 L1000 600 L0 600 Z" fill="${color}" opacity="0.5"/>`;
    else if (kind === 'pixels') for (let i = 0; i < 70; i++)
      out += `<rect x="${(seeded(i, 5) * 960).toFixed(0)}" y="${(seeded(i, 6) * 560).toFixed(0)}" width="22" height="22" fill="${color}" opacity="${(0.25 + seeded(i, 8) * 0.6).toFixed(2)}"/>`;
    else if (kind === 'bricks') { for (let y = 0, row = 0; y < 600; y += 52, row++)
      for (let x = row % 2 ? -70 : 0; x < 1000; x += 140)
        out += `<rect x="${x + 3}" y="${y + 3}" width="134" height="46" fill="none" stroke="${color}" stroke-width="3" opacity="0.30"/>`; }
    return out;
  }
  function logoShape(kind, color) {
    switch (kind) {
      case 'ring': return `<circle cx="500" cy="300" r="238" fill="none" stroke="${color}" stroke-width="13"/><circle cx="500" cy="300" r="208" fill="none" stroke="${color}" stroke-width="3" opacity="0.7"/>`;
      case 'badge': return `<circle cx="500" cy="300" r="245" fill="none" stroke="${color}" stroke-width="26"/><circle cx="500" cy="300" r="205" fill="none" stroke="${color}" stroke-width="4" stroke-dasharray="10 9"/>`;
      case 'shield': return `<path d="M500 55 L790 150 V330 C790 470 665 540 500 575 C335 540 210 470 210 330 V150 Z" fill="none" stroke="${color}" stroke-width="15"/>`;
      case 'crown': return `<polygon points="380,205 425,110 500,185 575,95 620,205" fill="${color}"/><rect x="380" y="205" width="240" height="26" rx="8" fill="${color}"/>`;
      case 'wings': return `<path d="M330 300 C210 220 110 215 40 250 C130 285 150 300 90 330 C190 350 270 345 330 330 Z" fill="${color}" opacity="0.9"/><path d="M670 300 C790 220 890 215 960 250 C870 285 850 300 910 330 C810 350 730 345 670 330 Z" fill="${color}" opacity="0.9"/>`;
      case 'diamond': return `<polygon points="500,80 760,300 500,520 240,300" fill="none" stroke="${color}" stroke-width="12"/><polygon points="500,140 685,300 500,460 315,300" fill="none" stroke="${color}" stroke-width="3" opacity="0.7"/>`;
      case 'thunder': return `<polygon points="545,55 400,330 490,330 435,545 640,250 540,250" fill="${color}" opacity="0.92"/>`;
      case 'moon': return `<path d="M845 85 A95 95 0 1 0 845 275 A120 120 0 1 1 845 85 Z" fill="${color}"/>`;
      case 'flame': return `<path d="M500 60 C545 150 650 205 650 330 A150 145 0 1 1 350 330 C350 240 430 205 455 120 C480 165 500 175 500 60 Z" fill="${color}" opacity="0.40"/>`;
      default: return '';
    }
  }
  // [name, label, bg1, bg2, textStops, accent, pattern, shape, font, transform, layers]
  const LOGOS = [
    ['logoneon', 'Neon glow', '#050510', '#12002e', ['#00f5ff', '#ff2ee6'], '#ff2ee6', 'grid', 'none', 'Arial Black, Arial, sans-serif', '', 'neon'],
    ['logogold', 'Luxury gold', '#14100a', '#2b1f08', ['#fff3b0', '#d4af37', '#8a6420'], '#d4af37', 'dots', 'ring', 'Georgia, serif', '', ''],
    ['logofire', 'Fire', '#1a0500', '#4d0d00', ['#fff59d', '#ff9800', '#e53935'], '#ff7043', 'dots', 'flame', 'Arial Black, Arial, sans-serif', 'skewX(-6)', ''],
    ['logoice', 'Ice', '#02131f', '#0a3a5c', ['#ffffff', '#aee9ff', '#3fa9f5'], '#aee9ff', 'stars', 'none', 'Arial Black, Arial, sans-serif', '', ''],
    ['logogalaxy', 'Galaxy', '#070018', '#2b0057', ['#ffffff', '#c39bff', '#6a5cff'], '#c39bff', 'stars', 'none', 'Arial Black, Arial, sans-serif', '', 'neon'],
    ['logograffiti', 'Graffiti wall', '#20242b', '#3a3f4a', ['#ffe600', '#ff4081'], '#00e5ff', 'bricks', 'none', 'Arial Black, Arial, sans-serif', 'rotate(-4 500 300) skewX(-8)', 'shadow'],
    ['logometal', 'Chrome metal', '#101216', '#343a44', ['#ffffff', '#9fb3c8', '#e8f2fb', '#5b6b7d'], '#c7d6e6', 'diagonal', 'none', 'Arial Black, Arial, sans-serif', '', ''],
    ['logowood', 'Carved wood', '#3d2410', '#6b4423', ['#ffe0b2', '#c98d4b'], '#2d1808', 'grain', 'ring', 'Georgia, serif', '', ''],
    ['logocarbon', 'Carbon fibre', '#0a0a0c', '#1d1d22', ['#ffffff', '#8e9aab'], '#e53935', 'diagonal', 'none', 'Arial Black, Arial, sans-serif', 'skewX(-10)', ''],
    ['logorainbow', 'Rainbow', '#101828', '#1d2b45', ['#ff5252', '#ffb142', '#f9e04b', '#4ade80', '#38bdf8', '#a78bfa'], '#ffffff', 'rays', 'none', 'Arial Black, Arial, sans-serif', '', ''],
    ['logoshadow', 'Long shadow', '#f2b705', '#f28705', ['#ffffff', '#ffffff'], '#7a3b00', 'rays', 'none', 'Arial Black, Arial, sans-serif', '', 'longshadow'],
    ['logo3d', '3D block', '#0d2137', '#14476b', ['#ffffff', '#bfe9ff'], '#ffcf3f', 'dots', 'none', 'Arial Black, Arial, sans-serif', '', 'block3d'],
    ['logocircle', 'Circle ring', '#06281d', '#0b4a34', ['#ffffff', '#a7f3d0'], '#34d399', 'dots', 'ring', 'Arial, sans-serif', '', ''],
    ['logobadge', 'Badge', '#231303', '#4a2c0a', ['#fff7e0', '#f5c86b'], '#f5c86b', 'stars', 'badge', 'Georgia, serif', '', ''],
    ['logoshield', 'Shield', '#0a1230', '#16296b', ['#ffffff', '#bcd3ff'], '#f5c86b', 'diagonal', 'shield', 'Georgia, serif', '', ''],
    ['logocrown', 'Crown royal', '#1c0633', '#3d0a66', ['#ffffff', '#e9d5ff'], '#f5c86b', 'stars', 'crown', 'Georgia, serif', '', ''],
    ['logowings', 'Wings', '#071a2e', '#0e3a5f', ['#ffffff', '#bae6fd'], '#f8fafc', 'stars', 'wings', 'Arial Black, Arial, sans-serif', '', ''],
    ['logodiamond', 'Diamond', '#0b1220', '#1e2a44', ['#ffffff', '#a5f3fc'], '#67e8f9', 'stars', 'diamond', 'Georgia, serif', '', ''],
    ['logothunder', 'Thunder', '#111827', '#1f2937', ['#ffffff', '#fde68a'], '#facc15', 'diagonal', 'thunder', 'Arial Black, Arial, sans-serif', 'skewX(-8)', ''],
    ['logoocean', 'Ocean waves', '#022c3a', '#065a73', ['#ffffff', '#a5f3fc'], '#22d3ee', 'waves', 'none', 'Arial Black, Arial, sans-serif', '', ''],
    ['logoforest', 'Forest', '#062b16', '#0d4d28', ['#ffffff', '#bbf7d0'], '#4ade80', 'trees', 'none', 'Georgia, serif', '', ''],
    ['logodesert', 'Desert sun', '#7c2d12', '#c2622b', ['#fff7e0', '#ffd9a0'], '#fbbf24', 'dunes', 'none', 'Georgia, serif', '', ''],
    ['logonight', 'Night moon', '#030712', '#111c3a', ['#ffffff', '#c7d2fe'], '#fde68a', 'stars', 'moon', 'Georgia, serif', '', ''],
    ['logopixel', 'Pixel game', '#12002b', '#2a0a5e', ['#7CFC00', '#00e5ff'], '#ff2ee6', 'pixels', 'none', 'Courier New, monospace', '', 'shadow'],
  ];
  for (const [name, label, bg1, bg2, stops, accent, pattern, shape, font, transform, layers] of LOGOS) {
    def('Logo', name, `${label} logo image from your text`, `${name} <text>`, async ctx => {
      const text = txt(ctx);
      if (!text || text.length > 30) return usage(ctx, `${name} <text up to 30 characters>  e.g. ${name} XBOT`);
      const display = escXml(text.toUpperCase());
      const size = Math.max(44, Math.min(128, Math.floor(880 / Math.max(4, text.length * 0.72))));
      const stopEls = stops.map((c, i) => `<stop offset="${stops.length === 1 ? 0 : i / (stops.length - 1)}" stop-color="${c}"/>`).join('');
      const textEl = (fill, dx, dy, opacity = 1) =>
        `<text x="${500 + dx}" y="${300 + dy}" text-anchor="middle" dominant-baseline="middle" font-family="${font}" font-size="${size}" font-weight="900" letter-spacing="3" fill="${fill}" opacity="${opacity}">${display}</text>`;
      let layerEls = '';
      if (layers === 'shadow') layerEls = textEl('#000000', 7, 8, 0.55);
      if (layers === 'longshadow') layerEls = Array.from({ length: 16 }, (_, i) => textEl('#7a3b00', i * 3, i * 3, 0.35)).join('');
      if (layers === 'block3d') layerEls = Array.from({ length: 12 }, (_, i) => textEl(i % 2 ? '#0b2c47' : '#ffcf3f', 12 - i, 12 - i, 0.9)).join('');
      const filter = layers === 'neon'
        ? `<filter id="glow" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="9" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>` : '';
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="600" viewBox="0 0 1000 600">
        <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${bg1}"/><stop offset="1" stop-color="${bg2}"/></linearGradient>
        <linearGradient id="fg" x1="0" y1="0" x2="0" y2="1">${stopEls}</linearGradient>${filter}</defs>
        <rect width="1000" height="600" fill="url(#bg)"/>${logoPattern(pattern, accent)}${logoShape(shape, accent)}
        <g ${transform ? `transform="${transform}"` : ''} ${layers === 'neon' ? 'filter="url(#glow)"' : ''}>${layerEls}${textEl('url(#fg)', 0, shape === 'crown' ? 55 : 0)}</g>
        <rect x="18" y="18" width="964" height="564" fill="none" stroke="${accent}" stroke-width="3" opacity="0.55"/></svg>`;
      try {
        const sharp = (await import('sharp')).default;
        const buffer = await sharp(Buffer.from(svg)).png().toBuffer();
        return sendImage(ctx, buffer, `${text} — ${label} logo`);
      } catch { return fail(ctx, 'Logo rendering is not available right now. Try again later.'); }
    });
  }

  // ================= EDUCATION =================
  const ELEMENTS = 'H Hydrogen 1.008|He Helium 4.003|Li Lithium 6.94|Be Beryllium 9.012|B Boron 10.81|C Carbon 12.011|N Nitrogen 14.007|O Oxygen 15.999|F Fluorine 18.998|Ne Neon 20.180|Na Sodium 22.990|Mg Magnesium 24.305|Al Aluminium 26.982|Si Silicon 28.085|P Phosphorus 30.974|S Sulfur 32.06|Cl Chlorine 35.45|Ar Argon 39.948|K Potassium 39.098|Ca Calcium 40.078|Sc Scandium 44.956|Ti Titanium 47.867|V Vanadium 50.942|Cr Chromium 51.996|Mn Manganese 54.938|Fe Iron 55.845|Co Cobalt 58.933|Ni Nickel 58.693|Cu Copper 63.546|Zn Zinc 65.38|Ga Gallium 69.723|Ge Germanium 72.630|As Arsenic 74.922|Se Selenium 78.971|Br Bromine 79.904|Kr Krypton 83.798|Rb Rubidium 85.468|Sr Strontium 87.62|Y Yttrium 88.906|Zr Zirconium 91.224|Nb Niobium 92.906|Mo Molybdenum 95.95|Tc Technetium 98|Ru Ruthenium 101.07|Rh Rhodium 102.91|Pd Palladium 106.42|Ag Silver 107.87|Cd Cadmium 112.41|In Indium 114.82|Sn Tin 118.71|Sb Antimony 121.76|Te Tellurium 127.60|I Iodine 126.90|Xe Xenon 131.29|Cs Caesium 132.91|Ba Barium 137.33|La Lanthanum 138.91|Ce Cerium 140.12|Pr Praseodymium 140.91|Nd Neodymium 144.24|Pm Promethium 145|Sm Samarium 150.36|Eu Europium 151.96|Gd Gadolinium 157.25|Tb Terbium 158.93|Dy Dysprosium 162.50|Ho Holmium 164.93|Er Erbium 167.26|Tm Thulium 168.93|Yb Ytterbium 173.05|Lu Lutetium 174.97|Hf Hafnium 178.49|Ta Tantalum 180.95|W Tungsten 183.84|Re Rhenium 186.21|Os Osmium 190.23|Ir Iridium 192.22|Pt Platinum 195.08|Au Gold 196.97|Hg Mercury 200.59|Tl Thallium 204.38|Pb Lead 207.2|Bi Bismuth 208.98|Po Polonium 209|At Astatine 210|Rn Radon 222|Fr Francium 223|Ra Radium 226|Ac Actinium 227|Th Thorium 232.04|Pa Protactinium 231.04|U Uranium 238.03|Np Neptunium 237|Pu Plutonium 244|Am Americium 243|Cm Curium 247|Bk Berkelium 251|Cf Californium 252|Es Einsteinium 257|Fm Fermium 258|Md Mendelevium 259|No Nobelium 262|Lr Lawrencium 266|Rf Rutherfordium 267|Db Dubnium 268|Sg Seaborgium 269|Bh Bohrium 270|Hs Hassium 277|Mt Meitnerium 278|Ds Darmstadtium 281|Rg Roentgenium 282|Cn Copernicium 285|Nh Nihonium 286|Fl Flerovium 289|Mc Moscovium 290|Lv Livermorium 293|Ts Tennessine 294|Og Oganesson 294'
    .split('|').map((s, i) => { const [symbol, name, mass] = s.split(' '); return { n: i + 1, symbol, name, mass: Number(mass) }; });
  def('Education', 'element', 'Periodic table element by symbol, name or number', 'element <symbol|name|number>', ctx => {
    const q = txt(ctx); if (!q) return usage(ctx, 'element <symbol|name|number>  e.g. element Fe');
    const el = ELEMENTS.find(e => e.symbol.toLowerCase() === q.toLowerCase() || e.name.toLowerCase() === q.toLowerCase() || e.n === Number(q));
    if (!el) return fail(ctx, `Element not found: ${q}. Try a symbol like Fe, a name like Iron, or a number 1–118.`);
    return reply(ctx, box(`⚛️ ${el.name} (${el.symbol})`, [`Atomic number: ${el.n}`, `Symbol: ${el.symbol}`, `Atomic mass: ≈ ${el.mass} u`]));
  });
  const datamuse = (name, desc, param, label) => def('Education', name, desc, `${name} <word>`, ctx => {
    const w = argsOf(ctx)[0]; if (!w) return usage(ctx, `${name} <word>  e.g. ${name} happy`);
    return apiReply(ctx, label, `https://api.datamuse.com/words?${param}=${enc(w)}&max=12`, d => {
      if (!Array.isArray(d) || !d.length) return null;
      return box(`📚 ${label}: ${w}`, [d.map(x => x.word).join(', ')]);
    });
  });
  datamuse('synonyms', 'Synonyms of a word', 'rel_syn', 'Synonyms');
  datamuse('antonyms', 'Antonyms of a word', 'rel_ant', 'Antonyms');
  datamuse('rhymes', 'Words that rhyme with a word', 'rel_rhy', 'Rhymes');
  def('Education', 'multiplicationtable', 'Multiplication table 1–12 for a number', 'multiplicationtable <n>', ctx => {
    const n = nums(ctx, 1); if (!n) return usage(ctx, 'multiplicationtable <n>  e.g. multiplicationtable 7');
    return reply(ctx, box(`✖️ Table of ${f(n[0])}`, Array.from({ length: 12 }, (_, i) => `${f(n[0])} × ${i + 1} = ${f(n[0] * (i + 1))}`)));
  });
  const parseFraction = s => { const m = /^(-?\d+)\/(\d+)$/.exec(s || ''); return m && Number(m[2]) !== 0 ? [Number(m[1]), Number(m[2])] : null; };
  const fracText = (a, b) => { const g = gcd(a, b) || 1; a /= g; b /= g; if (b < 0) { a = -a; b = -b; } return b === 1 ? `${a}` : `${a}/${b}`; };
  def('Education', 'fractionsimplify', 'Simplify a fraction', 'fractionsimplify <a/b>', ctx => {
    const fr = parseFraction(argsOf(ctx)[0]); if (!fr) return usage(ctx, 'fractionsimplify <a/b>  e.g. fractionsimplify 12/18');
    return reply(ctx, `🧮 ${fr[0]}/${fr[1]} = *${fracText(fr[0], fr[1])}* (= ${f(fr[0] / fr[1], 4)})`);
  });
  def('Education', 'fractionadd', 'Add two fractions', 'fractionadd <a/b> <c/d>', ctx => {
    const a = parseFraction(argsOf(ctx)[0]), b = parseFraction(argsOf(ctx)[1]);
    if (!a || !b) return usage(ctx, 'fractionadd <a/b> <c/d>  e.g. fractionadd 1/2 1/3');
    const num = a[0] * b[1] + b[0] * a[1], den = a[1] * b[1];
    return reply(ctx, `🧮 ${a[0]}/${a[1]} + ${b[0]}/${b[1]} = *${fracText(num, den)}* (= ${f(num / den, 4)})`);
  });
  def('Education', 'decimal2fraction', 'Convert a decimal to a fraction', 'decimal2fraction <decimal>', ctx => {
    const s = argsOf(ctx)[0] || '';
    if (!/^-?\d*(\.\d+)?$/.test(s) || s === '' || s === '-') return usage(ctx, 'decimal2fraction <decimal>  e.g. decimal2fraction 0.75');
    const dec = (s.split('.')[1] || '').length, den = 10 ** dec, num = Math.round(Number(s) * den);
    return reply(ctx, `🧮 ${s} = *${fracText(num, den)}*`);
  });
  def('Education', 'percentagechange', 'Percentage increase or decrease', 'percentagechange <old> <new>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] === 0) return usage(ctx, 'percentagechange <old> <new>  e.g. percentagechange 200 250');
    const change = (n[1] - n[0]) / Math.abs(n[0]) * 100;
    return reply(ctx, `📈 ${f(n[0])} → ${f(n[1])}: *${change >= 0 ? '+' : ''}${f(change)}%* (${change >= 0 ? 'increase' : 'decrease'} of ${f(Math.abs(n[1] - n[0]))})`);
  });
  def('Education', 'ratiosimplify', 'Simplify a ratio', 'ratiosimplify <a> <b> [c…]', ctx => {
    const a = argsOf(ctx).map(Number);
    if (a.length < 2 || a.some(v => !Number.isInteger(v) || v <= 0)) return usage(ctx, 'ratiosimplify <a> <b> [c…]  e.g. ratiosimplify 12 18 30');
    const g = a.reduce((x, y) => gcd(x, y));
    return reply(ctx, `🧮 ${a.join(' : ')} = *${a.map(v => v / g).join(' : ')}*`);
  });
  def('Education', 'proportion', 'Solve a proportion a/b = c/x', 'proportion <a> <b> <c>', ctx => {
    const n = nums(ctx, 3); if (!n || n[0] === 0) return usage(ctx, 'proportion <a> <b> <c>  (a/b = c/x)  e.g. proportion 2 5 8');
    return reply(ctx, `🧮 ${f(n[0])}/${f(n[1])} = ${f(n[2])}/x  →  x = *${f(n[1] * n[2] / n[0], 4)}*`);
  });
  def('Education', 'quadraticsolve', 'Solve ax² + bx + c = 0', 'quadraticsolve <a> <b> <c>', ctx => {
    const n = nums(ctx, 3); if (!n || n[0] === 0) return usage(ctx, 'quadraticsolve <a> <b> <c>  e.g. quadraticsolve 1 -5 6');
    const [a, b, c] = n, disc = b * b - 4 * a * c;
    if (disc < 0) return reply(ctx, `🧮 ${f(a)}x² + ${f(b)}x + ${f(c)} = 0\nDiscriminant ${f(disc)} < 0 — no real roots (complex roots ${f(-b / (2 * a))} ± ${f(Math.sqrt(-disc) / (2 * a))}i).`);
    const r1 = (-b + Math.sqrt(disc)) / (2 * a), r2 = (-b - Math.sqrt(disc)) / (2 * a);
    return reply(ctx, box('🧮 Quadratic', [`${f(a)}x² + ${f(b)}x + ${f(c)} = 0`, `Discriminant: ${f(disc)}`,
      disc === 0 ? `One repeated root: x = ${f(r1, 4)}` : `x = ${f(r1, 4)}  or  x = ${f(r2, 4)}`]));
  });
  def('Education', 'slope', 'Slope of a line through two points', 'slope <x1> <y1> <x2> <y2>', ctx => {
    const n = nums(ctx, 4); if (!n) return usage(ctx, 'slope <x1> <y1> <x2> <y2>  e.g. slope 1 2 4 8');
    if (n[2] === n[0]) return reply(ctx, '📐 Vertical line — slope is undefined.');
    const m = (n[3] - n[1]) / (n[2] - n[0]);
    return reply(ctx, `📐 Slope m = (${f(n[3])} − ${f(n[1])}) ÷ (${f(n[2])} − ${f(n[0])}) = *${f(m, 4)}* (${m > 0 ? 'rising' : m < 0 ? 'falling' : 'horizontal'})`);
  });
  def('Education', 'distancepoints', 'Distance between two points', 'distancepoints <x1> <y1> <x2> <y2>', ctx => {
    const n = nums(ctx, 4); if (!n) return usage(ctx, 'distancepoints <x1> <y1> <x2> <y2>  e.g. distancepoints 0 0 3 4');
    return reply(ctx, `📐 Distance = √((${f(n[2])}−${f(n[0])})² + (${f(n[3])}−${f(n[1])})²) = *${f(Math.hypot(n[2] - n[0], n[3] - n[1]), 4)}*`);
  });
  def('Education', 'interiorangle', 'Interior angles of a regular polygon', 'interiorangle <sides>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 3 || n[0] > 1000) return usage(ctx, 'interiorangle <sides>  e.g. interiorangle 6');
    const sum = (n[0] - 2) * 180;
    return reply(ctx, box('📐 Polygon Angles', [`Sides: ${f(n[0], 0)}`, `Sum of interior angles: ${f(sum, 0)}°`,
      `Each angle (regular): ${f(sum / n[0])}°`, `Each exterior angle: ${f(360 / n[0])}°`]));
  });
  def('Education', 'volumesphere', 'Volume and surface area of a sphere', 'volumesphere <radius>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'volumesphere <radius>  e.g. volumesphere 5');
    return reply(ctx, box('🔵 Sphere', [`Radius: ${f(n[0])}`, `Volume: ${f(4 / 3 * Math.PI * n[0] ** 3)} cubic units`,
      `Surface area: ${f(4 * Math.PI * n[0] ** 2)} square units`]));
  });
  def('Education', 'volumecylinder', 'Volume of a cylinder', 'volumecylinder <radius> <height>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v <= 0)) return usage(ctx, 'volumecylinder <radius> <height>  e.g. volumecylinder 3 10');
    return reply(ctx, `🛢️ Cylinder volume = πr²h = π × ${f(n[0])}² × ${f(n[1])} = *${f(Math.PI * n[0] ** 2 * n[1])} cubic units*`);
  });
  def('Education', 'volumecone', 'Volume of a cone', 'volumecone <radius> <height>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v <= 0)) return usage(ctx, 'volumecone <radius> <height>  e.g. volumecone 3 10');
    return reply(ctx, `🔺 Cone volume = ⅓πr²h = ⅓π × ${f(n[0])}² × ${f(n[1])} = *${f(Math.PI * n[0] ** 2 * n[1] / 3)} cubic units*`);
  });
  def('Education', 'heronsformula', 'Area of a triangle from its three sides', 'heronsformula <a> <b> <c>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v <= 0)) return usage(ctx, 'heronsformula <a> <b> <c>  e.g. heronsformula 3 4 5');
    const [a, b, c] = n;
    if (a + b <= c || a + c <= b || b + c <= a) return fail(ctx, 'Those sides cannot form a triangle.');
    const s = (a + b + c) / 2;
    return reply(ctx, box('📐 Triangle (Heron)', [`Sides: ${f(a)}, ${f(b)}, ${f(c)}`, `Semi-perimeter s: ${f(s)}`,
      `Area: ${f(Math.sqrt(s * (s - a) * (s - b) * (s - c)), 4)} square units`]));
  });
  def('Education', 'factors', 'All factors of a number', 'factors <n>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 1 || n[0] > 1e12 || !Number.isInteger(n[0])) return usage(ctx, 'factors <whole number>  e.g. factors 60');
    const lo = [], hi = [];
    for (let i = 1; i * i <= n[0]; i++) if (n[0] % i === 0) { lo.push(i); if (i * i !== n[0]) hi.unshift(n[0] / i); }
    const all = [...lo, ...hi];
    return reply(ctx, `🧮 Factors of ${f(n[0], 0)} (${all.length}): ${all.map(v => fmtNum(v)).join(', ')}`);
  });
  const ROMAN_TABLE = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
  def('Education', 'romanize', 'Number to Roman numerals', 'romanize <1-3999>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 1 || n[0] > 3999 || !Number.isInteger(n[0])) return usage(ctx, 'romanize <1–3999>  e.g. romanize 2026');
    let v = n[0], out = '';
    for (const [num, sym] of ROMAN_TABLE) while (v >= num) { out += sym; v -= num; }
    return reply(ctx, `🏛️ ${f(n[0], 0)} in Roman numerals: *${out}*`);
  });
  def('Education', 'unroman', 'Roman numerals to number', 'unroman <numerals>', ctx => {
    const s = txt(ctx).toUpperCase();
    if (!/^M{0,3}(CM|CD|D?C{0,3})(XC|XL|L?X{0,3})(IX|IV|V?I{0,3})$/.test(s) || !s) return usage(ctx, 'unroman <numerals>  e.g. unroman MMXXVI');
    const vals = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let total = 0;
    for (let i = 0; i < s.length; i++) total += vals[s[i]] < (vals[s[i + 1]] || 0) ? -vals[s[i]] : vals[s[i]];
    return reply(ctx, `🏛️ ${s} = *${fmtNum(total)}*`);
  });
  def('Education', 'numberwords', 'Write a number in English words', 'numberwords <n>', ctx => {
    const n = nums(ctx, 1); if (!n || Math.abs(n[0]) > 999999999999 || !Number.isInteger(n[0])) return usage(ctx, 'numberwords <whole number>  e.g. numberwords 1234');
    const ones = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
    const tens = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
    const under1000 = v => [v >= 100 ? `${ones[Math.floor(v / 100)]} hundred` : '',
      v % 100 >= 20 ? tens[Math.floor(v % 100 / 10)] + (v % 10 ? `-${ones[v % 10]}` : '') : v % 100 ? ones[v % 100] : ''].filter(Boolean).join(' ');
    if (n[0] === 0) return reply(ctx, '🔢 0 = *zero*');
    const scales = [[1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand'], [1, '']];
    let v = Math.abs(n[0]); const parts = [];
    for (const [scale, label] of scales) { const chunk = Math.floor(v / scale); if (chunk) { parts.push(under1000(chunk) + (label ? ` ${label}` : '')); v -= chunk * scale; } }
    return reply(ctx, `🔢 ${fmtNum(n[0])} = *${n[0] < 0 ? 'minus ' : ''}${parts.join(' ')}*`);
  });
  def('Education', 'gpa', 'GPA from letter grades (A=4.0 scale)', 'gpa <grades…>', ctx => {
    const points = { 'A+': 4, A: 4, 'A-': 3.7, 'B+': 3.3, B: 3, 'B-': 2.7, 'C+': 2.3, C: 2, 'C-': 1.7, 'D+': 1.3, D: 1, 'D-': 0.7, F: 0 };
    const grades = argsOf(ctx).map(g => g.toUpperCase());
    if (!grades.length || grades.some(g => !(g in points))) return usage(ctx, 'gpa <grades…>  e.g. gpa A B+ A- C');
    const gpa = grades.reduce((s, g) => s + points[g], 0) / grades.length;
    return reply(ctx, box('🎓 GPA', [`Grades: ${grades.join(', ')}`, `GPA: ${f(gpa)} / 4.00`,
      gpa >= 3.5 ? 'Standing: excellent (dean\'s list range at many schools)' : gpa >= 3 ? 'Standing: good' : gpa >= 2 ? 'Standing: satisfactory' : 'Standing: at risk — seek academic support']));
  });

  // ================= RELIGION =================
  const ALADHAN = 'https://api.aladhan.com/v1';
  def('Religion', 'prayertimes', 'Daily prayer times for a city', 'prayertimes <city>[, country]', ctx => {
    if (needText(ctx, 'prayertimes <city>[, country]  e.g. prayertimes Dar es Salaam, Tanzania')) return;
    const [city, country = 'Tanzania'] = txt(ctx).split(/[,|]/).map(s => s.trim());
    return apiReply(ctx, 'prayer times', `${ALADHAN}/timingsByCity?city=${enc(city)}&country=${enc(country)}&method=2`, d => {
      const t = d?.data?.timings; if (!t) return null;
      const clean = v => String(v || '—').split(' ')[0];
      return box(`🕌 Prayer Times — ${city}`, [
        `Date: ${d.data.date?.readable || ''} · ${d.data.date?.hijri?.day} ${d.data.date?.hijri?.month?.en} ${d.data.date?.hijri?.year} AH`,
        `Fajr: ${clean(t.Fajr)}`, `Sunrise: ${clean(t.Sunrise)}`, `Dhuhr: ${clean(t.Dhuhr)}`,
        `Asr: ${clean(t.Asr)}`, `Maghrib: ${clean(t.Maghrib)}`, `Isha: ${clean(t.Isha)}`,
        'Calculated times — confirm with your local mosque.']);
    });
  });
  def('Religion', 'gregorian2hijri', 'Convert a Gregorian date to Hijri', 'gregorian2hijri <YYYY-MM-DD>', ctx => {
    const d = parseDate(argsOf(ctx)[0]);
    if (!d) return usage(ctx, 'gregorian2hijri <YYYY-MM-DD>  e.g. gregorian2hijri 2027-01-01');
    const q = `${String(d.getUTCDate()).padStart(2, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${d.getUTCFullYear()}`;
    return apiReply(ctx, 'Hijri date', `${ALADHAN}/gToH?date=${q}`, r => {
      const hj = r?.data?.hijri; if (!hj) return null;
      return `🌙 ${fmtDate(d)} = *${hj.day} ${hj.month?.en} ${hj.year} AH* (${hj.weekday?.en || ''})`;
    });
  });
  def('Religion', 'hijri2gregorian', 'Convert a Hijri date to Gregorian', 'hijri2gregorian <DD-MM-YYYY>', ctx => {
    const s = argsOf(ctx)[0] || '';
    if (!/^\d{1,2}-\d{1,2}-\d{3,4}$/.test(s)) return usage(ctx, 'hijri2gregorian <DD-MM-YYYY>  e.g. hijri2gregorian 01-09-1448');
    return apiReply(ctx, 'Gregorian date', `${ALADHAN}/hToG?date=${enc(s)}`, r => {
      const g = r?.data?.gregorian; if (!g) return null;
      return `🌙 ${s} AH = *${g.day} ${g.month?.en} ${g.year}* (${g.weekday?.en || ''})`;
    });
  });
  def('Religion', 'ramadancountdown', 'Estimated days until Ramadan', 'ramadancountdown', ctx => {
    const now = new Date();
    const q = `${String(now.getUTCDate()).padStart(2, '0')}-${String(now.getUTCMonth() + 1).padStart(2, '0')}-${now.getUTCFullYear()}`;
    return apiReply(ctx, 'Ramadan countdown', `${ALADHAN}/gToH?date=${q}`, r => {
      const hj = r?.data?.hijri; if (!hj) return null;
      const month = Number(hj.month?.number), day = Number(hj.day);
      if (month === 9) return `🌙 We are in Ramadan — today is day ${day} of Ramadan ${hj.year} AH. Ramadan Mubarak!`;
      const months = month < 9 ? 9 - month : 12 - month + 9;
      const days = Math.round(months * 29.53 - (day - 1));
      return `🌙 Today: ${day} ${hj.month?.en} ${hj.year} AH.\nRamadan begins in about *${days} days* (estimate — the start is confirmed by moon sighting).`;
    });
  });
  const DUAS = [
    ['Allahumma inni as’aluka ‘ilman nafi‘an, wa rizqan tayyiban, wa ‘amalan mutaqabbalan.', 'O Allah, I ask You for beneficial knowledge, good provision, and accepted deeds.'],
    ['Rabbana atina fid-dunya hasanatan wa fil-akhirati hasanatan wa qina ‘adhaban-nar.', 'Our Lord, give us good in this world and good in the Hereafter, and shield us from the punishment of the Fire. (Qur’an 2:201)'],
    ['Allahumma a‘inni ‘ala dhikrika wa shukrika wa husni ‘ibadatik.', 'O Allah, help me to remember You, thank You, and worship You excellently.'],
    ['Hasbunallahu wa ni‘mal-wakil.', 'Allah is sufficient for us, and He is the best Disposer of affairs. (Qur’an 3:173)'],
    ['La ilaha illa anta, subhanaka, inni kuntu minaz-zalimin.', 'There is no god but You; glory be to You; indeed I was among the wrongdoers. (Qur’an 21:87)'],
    ['Allahumma inni as’aluka al-‘afwa wal-‘afiyah fid-dunya wal-akhirah.', 'O Allah, I ask You for pardon and well-being in this world and the Hereafter.'],
  ];
  def('Religion', 'dua', 'A short dua with its meaning', 'dua', ctx => {
    const [ar, en] = pick(DUAS);
    return reply(ctx, box('🤲 Dua', [ar, '', en]));
  });
  const HADITHS = [
    ['“Actions are but by intentions, and every person shall have only that which he intended.”', 'Sahih al-Bukhari & Muslim'],
    ['“The best among you are those who learn the Qur’an and teach it.”', 'Sahih al-Bukhari'],
    ['“Make things easy and do not make them difficult; give glad tidings and do not repel people.”', 'Sahih al-Bukhari'],
    ['“None of you truly believes until he loves for his brother what he loves for himself.”', 'Sahih al-Bukhari & Muslim'],
    ['“Purity is half of faith, and Alhamdulillah fills the scale.”', 'Sahih Muslim'],
    ['“The most beloved deeds to Allah are those done most consistently, even if small.”', 'Sahih al-Bukhari & Muslim'],
  ];
  def('Religion', 'hadith', 'A short authentic hadith', 'hadith', ctx => {
    const [text, source] = pick(HADITHS);
    return reply(ctx, box('📜 Hadith', [text, '', `— ${source}`]));
  });
  const SURAHS = "Al-Fatihah:7|Al-Baqarah:286|Aal-e-Imran:200|An-Nisa:176|Al-Ma'idah:120|Al-An'am:165|Al-A'raf:206|Al-Anfal:75|At-Tawbah:129|Yunus:109|Hud:123|Yusuf:111|Ar-Ra'd:43|Ibrahim:52|Al-Hijr:99|An-Nahl:128|Al-Isra:111|Al-Kahf:110|Maryam:98|Ta-Ha:135|Al-Anbiya:112|Al-Hajj:78|Al-Mu'minun:118|An-Nur:64|Al-Furqan:77|Ash-Shu'ara:227|An-Naml:93|Al-Qasas:88|Al-Ankabut:69|Ar-Rum:60|Luqman:34|As-Sajdah:30|Al-Ahzab:73|Saba:54|Fatir:45|Ya-Sin:83|As-Saffat:182|Sad:88|Az-Zumar:75|Ghafir:85|Fussilat:54|Ash-Shura:53|Az-Zukhruf:89|Ad-Dukhan:59|Al-Jathiyah:37|Al-Ahqaf:35|Muhammad:38|Al-Fath:29|Al-Hujurat:18|Qaf:45|Adh-Dhariyat:60|At-Tur:49|An-Najm:62|Al-Qamar:55|Ar-Rahman:78|Al-Waqi'ah:96|Al-Hadid:29|Al-Mujadila:22|Al-Hashr:24|Al-Mumtahanah:13|As-Saff:14|Al-Jumu'ah:11|Al-Munafiqun:11|At-Taghabun:18|At-Talaq:12|At-Tahrim:12|Al-Mulk:30|Al-Qalam:52|Al-Haqqah:52|Al-Ma'arij:44|Nuh:28|Al-Jinn:28|Al-Muzzammil:20|Al-Muddaththir:56|Al-Qiyamah:40|Al-Insan:31|Al-Mursalat:50|An-Naba:40|An-Nazi'at:46|Abasa:42|At-Takwir:29|Al-Infitar:19|Al-Mutaffifin:36|Al-Inshiqaq:25|Al-Buruj:22|At-Tariq:17|Al-A'la:19|Al-Ghashiyah:26|Al-Fajr:30|Al-Balad:20|Ash-Shams:15|Al-Layl:21|Ad-Duha:11|Ash-Sharh:8|At-Tin:8|Al-Alaq:19|Al-Qadr:5|Al-Bayyinah:8|Az-Zalzalah:8|Al-Adiyat:11|Al-Qari'ah:11|At-Takathur:8|Al-Asr:3|Al-Humazah:9|Al-Fil:5|Quraysh:4|Al-Ma'un:7|Al-Kawthar:3|Al-Kafirun:6|An-Nasr:3|Al-Masad:5|Al-Ikhlas:4|Al-Falaq:5|An-Nas:6"
    .split('|').map((s, i) => { const [name, ayahs] = s.split(':'); return { n: i + 1, name, ayahs: Number(ayahs) }; });
  def('Religion', 'surahinfo', 'Surah info by number or name', 'surahinfo <number|name>', ctx => {
    const q = txt(ctx).toLowerCase().replace(/^(al-|an-|ar-|as-|ash-|at-|az-|adh-)/, '');
    if (!txt(ctx)) return usage(ctx, 'surahinfo <1–114|name>  e.g. surahinfo 36');
    const s = SURAHS.find(x => x.n === Number(txt(ctx)) || x.name.toLowerCase().replace(/^(al-|an-|ar-|as-|ash-|at-|az-|adh-)/, '') === q);
    if (!s) return fail(ctx, `Surah not found: ${txt(ctx)}`);
    return reply(ctx, box(`📖 Surah ${s.name}`, [`Number: ${s.n} of 114`, `Ayahs: ${s.ayahs}`,
      ...(SURAHS[s.n] ? [`Next surah: ${SURAHS[s.n].name}`] : ['Last surah of the Qur’an'])]));
  });
  const NAMES99 = "Ar-Rahman|Ar-Rahim|Al-Malik|Al-Quddus|As-Salam|Al-Mu'min|Al-Muhaymin|Al-Aziz|Al-Jabbar|Al-Mutakabbir|Al-Khaliq|Al-Bari|Al-Musawwir|Al-Ghaffar|Al-Qahhar|Al-Wahhab|Ar-Razzaq|Al-Fattah|Al-Alim|Al-Qabid|Al-Basit|Al-Khafid|Ar-Rafi|Al-Mu'izz|Al-Mudhill|As-Sami|Al-Basir|Al-Hakam|Al-Adl|Al-Latif|Al-Khabir|Al-Halim|Al-Azim|Al-Ghafoor|Ash-Shakur|Al-Ali|Al-Kabir|Al-Hafiz|Al-Muqit|Al-Hasib|Al-Jalil|Al-Karim|Ar-Raqib|Al-Mujib|Al-Wasi|Al-Hakim|Al-Wadud|Al-Majid|Al-Ba'ith|Ash-Shahid|Al-Haqq|Al-Wakil|Al-Qawiyy|Al-Matin|Al-Waliyy|Al-Hamid|Al-Muhsi|Al-Mubdi|Al-Mu'id|Al-Muhyi|Al-Mumit|Al-Hayy|Al-Qayyum|Al-Wajid|Al-Maajid|Al-Wahid|Al-Ahad|As-Samad|Al-Qadir|Al-Muqtadir|Al-Muqaddim|Al-Mu'akhkhir|Al-Awwal|Al-Akhir|Az-Zahir|Al-Batin|Al-Wali|Al-Muta'ali|Al-Barr|At-Tawwab|Al-Muntaqim|Al-Afuww|Ar-Ra'uf|Malik-ul-Mulk|Dhul-Jalali wal-Ikram|Al-Muqsit|Al-Jami|Al-Ghaniyy|Al-Mughni|Al-Mani|Ad-Darr|An-Nafi|An-Nur|Al-Hadi|Al-Badi|Al-Baqi|Al-Warith|Ar-Rashid|As-Sabur".split('|');
  def('Religion', 'asmaulhusna', 'One of the 99 Names of Allah (by number or random)', 'asmaulhusna [1-99]', ctx => {
    const n = Number(argsOf(ctx)[0]);
    const i = Number.isInteger(n) && n >= 1 && n <= 99 ? n - 1 : randInt(0, 98);
    return reply(ctx, `✨ *${i + 1}. ${NAMES99[i]}*\nOne of the 99 Names of Allah. Use ${ctx.prefix || '.'}asmaulhusna <1–99> for a specific name.`);
  });
  def('Religion', 'zakat', 'Zakat due on wealth (2.5% above nisab)', 'zakat <wealth> [nisab]', ctx => {
    const n = nums(ctx, 1); const nisab = Number(argsOf(ctx)[1]) || 0;
    if (!n || n[0] < 0) return usage(ctx, 'zakat <wealth> [nisab threshold]  e.g. zakat 10000000 5000000');
    if (nisab && n[0] < nisab) return reply(ctx, `🕌 Wealth ${fmtNum(n[0])} is below the nisab (${fmtNum(nisab)}) — no zakat due on this amount.`);
    return reply(ctx, box('🕌 Zakat', [`Wealth: ${fmtNum(n[0])}`, `Rate: 2.5%`, `Zakat due: ${fmtNum(Math.round(n[0] * 0.025))}`,
      'Applies to qualifying wealth held for a lunar year above nisab — confirm details with a scholar.']));
  });
  def('Religion', 'fitrana', 'Zakat al-Fitr total for a household', 'fitrana <people> <amount per person>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 1 || n[1] <= 0) return usage(ctx, 'fitrana <people> <amount per person>  e.g. fitrana 5 5000');
    return reply(ctx, `🕌 Zakat al-Fitr for ${f(n[0], 0)} people at ${fmtNum(n[1])} each = *${fmtNum(n[0] * n[1])}* (use the rate announced by your local mosque).`);
  });
  def('Religion', 'qibladirection', 'Qibla direction from your coordinates', 'qibladirection <lat> <lon>', ctx => {
    const n = nums(ctx, 2);
    if (!n || Math.abs(n[0]) > 90 || Math.abs(n[1]) > 180) return usage(ctx, 'qibladirection <lat> <lon>  e.g. qibladirection -6.79 39.28');
    const rad = d => d * Math.PI / 180;
    const [lat, lon] = n, kLat = rad(21.4225), kLon = rad(39.8262);
    const y = Math.sin(kLon - rad(lon)), x = Math.cos(rad(lat)) * Math.tan(kLat) - Math.sin(rad(lat)) * Math.cos(kLon - rad(lon));
    const bearing = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    const dirs = ['North', 'North-East', 'East', 'South-East', 'South', 'South-West', 'West', 'North-West'];
    return reply(ctx, `🧭 Qibla from (${f(lat, 4)}, ${f(lon, 4)}): *${f(bearing, 1)}° from North* (${dirs[Math.round(bearing / 45) % 8]}).`);
  });
  def('Religion', 'tasbih', 'Tasbih counter text (33 × 3)', 'tasbih [phrase]', ctx => {
    const phrase = txt(ctx);
    if (phrase) {
      const rows = Array.from({ length: 3 }, () => Array(11).fill(phrase).join(' · ')).join('\n');
      return reply(ctx, `📿 *${phrase}* × 33\n\n${rows}`);
    }
    return reply(ctx, box('📿 Tasbih after prayer', ['SubhanAllah × 33', 'Alhamdulillah × 33', 'Allahu Akbar × 33',
      'Then: La ilaha illallahu wahdahu la sharika lah, lahul-mulku wa lahul-hamd, wa huwa ‘ala kulli shay’in qadir.']));
  });
  const easterSunday = year => {
    const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4,
      g = Math.floor((8 * b + 13) / 25), hh = (19 * a + b - d - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - hh - k) % 7,
      m = Math.floor((a + 11 * hh + 19 * l) / 433), month = Math.floor((hh + l - 7 * m + 90) / 25),
      day = (hh + l - 7 * m + 33 * month + 19) % 32;
    return new Date(Date.UTC(year, month - 1, day));
  };
  def('Religion', 'easterdate', 'Easter Sunday date for a year (Western)', 'easterdate [year]', ctx => {
    const y = Number(argsOf(ctx)[0]) || new Date().getUTCFullYear();
    if (y < 1583 || y > 9999) return usage(ctx, 'easterdate [year]  e.g. easterdate 2027');
    return reply(ctx, `✝️ Easter Sunday ${y} (Western calendar): *${fmtDate(easterSunday(y))}*`);
  });
  def('Religion', 'lentcountdown', 'Days until Lent (Ash Wednesday)', 'lentcountdown', ctx => {
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    let ash = addDays(easterSunday(today.getUTCFullYear()), -46);
    if (ash < today) ash = addDays(easterSunday(today.getUTCFullYear() + 1), -46);
    const days = Math.round((ash - today) / 86400000);
    return reply(ctx, `✝️ Ash Wednesday (start of Lent): *${fmtDate(ash)}* — ${days === 0 ? 'today' : `in ${days} day${days === 1 ? '' : 's'}`}. Easter follows 46 days later.`);
  });
  def('Religion', 'christmascountdown', 'Days until Christmas', 'christmascountdown', ctx => {
    const today = new Date(); today.setUTCHours(0, 0, 0, 0);
    let xmas = new Date(Date.UTC(today.getUTCFullYear(), 11, 25));
    if (xmas < today) xmas = new Date(Date.UTC(today.getUTCFullYear() + 1, 11, 25));
    const days = Math.round((xmas - today) / 86400000);
    return reply(ctx, `🎄 Christmas Day ${fmtDate(xmas)} — ${days === 0 ? 'Merry Christmas! 🎉' : `*${days} day${days === 1 ? '' : 's'}* to go.`}`);
  });
  def('Religion', 'tencommandments', 'The Ten Commandments', 'tencommandments', ctx => reply(ctx, box('✝️ Ten Commandments (Exodus 20)', [
    '1. You shall have no other gods before Me.', '2. You shall not make idols.',
    '3. You shall not take the name of the LORD your God in vain.', '4. Remember the Sabbath day, to keep it holy.',
    '5. Honour your father and your mother.', '6. You shall not murder.', '7. You shall not commit adultery.',
    '8. You shall not steal.', '9. You shall not bear false witness against your neighbour.',
    '10. You shall not covet what belongs to your neighbour.'])));
  def('Religion', 'beatitudes', 'The Beatitudes (Matthew 5)', 'beatitudes', ctx => reply(ctx, box('✝️ Beatitudes (Matthew 5:3–10)', [
    'Blessed are the poor in spirit, for theirs is the kingdom of heaven.',
    'Blessed are those who mourn, for they shall be comforted.',
    'Blessed are the meek, for they shall inherit the earth.',
    'Blessed are those who hunger and thirst for righteousness, for they shall be filled.',
    'Blessed are the merciful, for they shall receive mercy.',
    'Blessed are the pure in heart, for they shall see God.',
    'Blessed are the peacemakers, for they shall be called sons of God.',
    'Blessed are those persecuted for righteousness’ sake, for theirs is the kingdom of heaven.'])));
  def('Religion', 'disciples', 'The twelve disciples of Jesus', 'disciples', ctx => reply(ctx, box('✝️ The Twelve Disciples', [
    'Simon Peter', 'Andrew (Peter’s brother)', 'James (son of Zebedee)', 'John (James’s brother)',
    'Philip', 'Bartholomew', 'Thomas', 'Matthew the tax collector',
    'James (son of Alphaeus)', 'Thaddaeus', 'Simon the Zealot', 'Judas Iscariot'])));
  const BIBLE_BOOKS = 'Genesis:50|Exodus:40|Leviticus:27|Numbers:36|Deuteronomy:34|Joshua:24|Judges:21|Ruth:4|1 Samuel:31|2 Samuel:24|1 Kings:22|2 Kings:25|1 Chronicles:29|2 Chronicles:36|Ezra:10|Nehemiah:13|Esther:10|Job:42|Psalms:150|Proverbs:31|Ecclesiastes:12|Song of Solomon:8|Isaiah:66|Jeremiah:52|Lamentations:5|Ezekiel:48|Daniel:12|Hosea:14|Joel:3|Amos:9|Obadiah:1|Jonah:4|Micah:7|Nahum:3|Habakkuk:3|Zephaniah:3|Haggai:2|Zechariah:14|Malachi:4|Matthew:28|Mark:16|Luke:24|John:21|Acts:28|Romans:16|1 Corinthians:16|2 Corinthians:13|Galatians:6|Ephesians:6|Philippians:4|Colossians:4|1 Thessalonians:5|2 Thessalonians:3|1 Timothy:6|2 Timothy:4|Titus:3|Philemon:1|Hebrews:13|James:5|1 Peter:5|2 Peter:3|1 John:5|2 John:1|3 John:1|Jude:1|Revelation:22'
    .split('|').map((s, i) => { const [name, chapters] = s.split(':'); return { n: i + 1, name, chapters: Number(chapters), testament: i < 39 ? 'Old Testament' : 'New Testament' }; });
  def('Religion', 'biblebook', 'Bible book info by name or number', 'biblebook <name|number>', ctx => {
    const q = txt(ctx).toLowerCase().replace(/\s+/g, '');
    if (!q) return usage(ctx, 'biblebook <name|1–66>  e.g. biblebook Psalms');
    const b = BIBLE_BOOKS.find(x => x.n === Number(txt(ctx)) || x.name.toLowerCase().replace(/\s+/g, '') === q || (q === 'psalm' && x.name === 'Psalms'));
    if (!b) return fail(ctx, `Bible book not found: ${txt(ctx)}`);
    return reply(ctx, box(`✝️ ${b.name}`, [`Book ${b.n} of 66 · ${b.testament}`, `Chapters: ${b.chapters}`]));
  });
  const PSALMS = [
    ['“The LORD is my shepherd; I shall not want.”', 'Psalm 23:1'],
    ['“Be still, and know that I am God.”', 'Psalm 46:10'],
    ['“Thy word is a lamp unto my feet, and a light unto my path.”', 'Psalm 119:105'],
    ['“I will lift up mine eyes unto the hills, from whence cometh my help.”', 'Psalm 121:1'],
    ['“Create in me a clean heart, O God; and renew a right spirit within me.”', 'Psalm 51:10'],
    ['“The heavens declare the glory of God; and the firmament sheweth his handywork.”', 'Psalm 19:1'],
  ];
  def('Religion', 'psalm', 'A verse from the Psalms', 'psalm', ctx => {
    const [text, ref] = pick(PSALMS);
    return reply(ctx, `✝️ ${text}\n— ${ref}`);
  });
  const PROVERBS = [
    ['“Trust in the LORD with all thine heart; and lean not unto thine own understanding.”', 'Proverbs 3:5'],
    ['“A soft answer turneth away wrath: but grievous words stir up anger.”', 'Proverbs 15:1'],
    ['“Pride goeth before destruction, and an haughty spirit before a fall.”', 'Proverbs 16:18'],
    ['“A friend loveth at all times, and a brother is born for adversity.”', 'Proverbs 17:17'],
    ['“The fear of the LORD is the beginning of wisdom.”', 'Proverbs 9:10'],
  ];
  def('Religion', 'proverb', 'A Bible proverb', 'proverb', ctx => {
    const [text, ref] = pick(PROVERBS);
    return reply(ctx, `✝️ ${text}\n— ${ref}`);
  });
  const ISLAMIC_FACTS = [
    'The Qur’an has 114 surahs and 6,236 verses (ayahs) in the standard count.',
    'The longest surah is Al-Baqarah with 286 ayahs; the shortest is Al-Kawthar with 3.',
    'Muslims pray five times a day: Fajr, Dhuhr, Asr, Maghrib and Isha.',
    'The Hijri calendar is lunar, so its year is about 354 days — Ramadan moves earlier each Gregorian year.',
    'Zakat, obligatory charity of 2.5% of qualifying wealth, is one of the five pillars of Islam.',
    'The first word revealed of the Qur’an was “Iqra” — Read (Surah Al-Alaq).',
    'Friday (Jumu’ah) congregational prayer replaces Dhuhr prayer for men who attend the mosque.',
    'The Kaaba in Makkah is the direction (qibla) Muslims face in prayer.',
  ];
  def('Religion', 'islamicfact', 'A true Islamic fact', 'islamicfact', ctx => reply(ctx, `🕌 ${pick(ISLAMIC_FACTS)}`));
  const PROPHET_STORIES = [
    ['Prophet Yusuf (Joseph)', 'Betrayed by his brothers and sold into slavery in Egypt, Yusuf stayed patient and honest, interpreted the king’s dream of seven fat and seven lean years, and rose to manage Egypt’s storehouses — then forgave his brothers when they came seeking food.'],
    ['Prophet Musa (Moses)', 'Raised in Pharaoh’s palace, Musa was later called by Allah at Mount Tur, confronted Pharaoh with clear signs, and led the Children of Israel out of Egypt across the parted sea.'],
    ['Prophet Ibrahim (Abraham)', 'Ibrahim rejected idol worship, was saved from the fire his people lit for him, and with his son Ismail raised the foundations of the Kaaba in Makkah.'],
    ['Prophet Yunus (Jonah)', 'Yunus left his people in anger, was swallowed by a great fish, and called out in the darkness: “There is no god but You; glory be to You; I was among the wrongdoers” — and Allah saved him.'],
    ['Prophet Nuh (Noah)', 'Nuh called his people to Allah for centuries; when they refused, he built the Ark by Allah’s command and was saved with the believers from the great flood.'],
  ];
  def('Religion', 'prophetstory', 'A short story of a prophet', 'prophetstory', ctx => {
    const [title, story] = pick(PROPHET_STORIES);
    return reply(ctx, box(`🕌 ${title}`, [story]));
  });
  def('Religion', 'rosaryguide', 'How to pray the Rosary', 'rosaryguide', ctx => reply(ctx, box('📿 Rosary Guide', [
    '1. Make the Sign of the Cross and pray the Apostles’ Creed on the crucifix.',
    '2. Our Father on the first large bead; Hail Mary on each of the next three small beads; Glory Be.',
    '3. Announce the first mystery, pray an Our Father, then ten Hail Marys (one decade), then Glory Be.',
    '4. Repeat for all five mysteries of the day (Joyful, Sorrowful, Glorious or Luminous).',
    '5. Finish with the Hail, Holy Queen and the Sign of the Cross.'])));

  // ================= HEALTH =================
  def('Health', 'waterintake', 'Daily water intake by body weight', 'waterintake <weight kg> [exercise minutes]', ctx => {
    const n = nums(ctx, 1); const ex = Number(argsOf(ctx)[1]) || 0;
    if (!n || n[0] <= 0) return usage(ctx, 'waterintake <weight kg> [exercise minutes]  e.g. waterintake 70 30');
    const ml = n[0] * 35 + ex * 12;
    return reply(ctx, box('💧 Water Intake', [`Weight: ${f(n[0])} kg${ex ? ` + ${ex} min exercise` : ''}`,
      `Aim for about ${f(ml, 0)} ml/day (${f(ml / 1000)} litres, ≈ ${f(ml / 250, 1)} glasses)`,
      'Needs rise with heat, fever and hard exercise.']));
  });
  const bmrOf = (sex, age, kg, cm) => 10 * kg + 6.25 * cm - 5 * age + (sex === 'male' ? 5 : -161);
  def('Health', 'bmr', 'Basal metabolic rate (Mifflin–St Jeor)', 'bmr <male|female> <age> <weight kg> <height cm>', ctx => {
    const sex = sexOf(ctx); const n = argsOf(ctx).slice(1).map(Number);
    if (!sex || n.length < 3 || n.some(v => !(v > 0))) return usage(ctx, 'bmr <male|female> <age> <weight kg> <height cm>  e.g. bmr male 25 70 175');
    return reply(ctx, `🔥 BMR (${sex}, ${n[0]} yrs, ${n[1]} kg, ${n[2]} cm): *${f(bmrOf(sex, n[0], n[1], n[2]), 0)} kcal/day* burned at complete rest.`);
  });
  def('Health', 'tdee', 'Total daily energy expenditure', 'tdee <male|female> <age> <kg> <cm> <activity>', ctx => {
    const sex = sexOf(ctx); const a = argsOf(ctx); const n = a.slice(1, 4).map(Number);
    const factors = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, athlete: 1.9 };
    const factor = factors[(a[4] || '').toLowerCase()];
    if (!sex || n.some(v => !(v > 0)) || !factor) return usage(ctx, 'tdee <male|female> <age> <kg> <cm> <sedentary|light|moderate|active|athlete>');
    const bmr = bmrOf(sex, n[0], n[1], n[2]), tdee = bmr * factor;
    return reply(ctx, box('🔥 Daily Calories (TDEE)', [`BMR: ${f(bmr, 0)} kcal`, `Activity factor: ×${factor}`,
      `Maintenance: ${f(tdee, 0)} kcal/day`, `Lose ~0.5 kg/week: ${f(tdee - 500, 0)} kcal/day`, `Gain ~0.5 kg/week: ${f(tdee + 500, 0)} kcal/day`]));
  });
  def('Health', 'idealweight', 'Ideal body weight range (Devine + BMI range)', 'idealweight <male|female> <height cm>', ctx => {
    const sex = sexOf(ctx); const cm = Number(argsOf(ctx)[1]);
    if (!sex || !(cm > 100)) return usage(ctx, 'idealweight <male|female> <height cm>  e.g. idealweight female 165');
    const inchesOver = cm / 2.54 - 60;
    const devine = (sex === 'male' ? 50 : 45.5) + 2.3 * inchesOver;
    const m = cm / 100;
    return reply(ctx, box('⚖️ Ideal Weight', [`Height: ${f(cm, 0)} cm (${sex})`,
      `Devine formula: ${f(devine, 1)} kg`, `Healthy BMI range (18.5–24.9): ${f(18.5 * m * m, 1)}–${f(24.9 * m * m, 1)} kg`]));
  });
  def('Health', 'bodyfat', 'Body fat % (US Navy method)', 'bodyfat <male|female> <waist cm> <neck cm> <height cm> [hip cm]', ctx => {
    const sex = sexOf(ctx); const n = argsOf(ctx).slice(1).map(Number);
    if (!sex || n.length < 3 || n.some(v => !(v > 0)) || (sex === 'female' && !(n[3] > 0)))
      return usage(ctx, 'bodyfat <male|female> <waist cm> <neck cm> <height cm> [hip cm, women]  e.g. bodyfat male 85 38 175');
    const [waist, neck, height, hip] = n;
    const bf = sex === 'male'
      ? 495 / (1.0324 - 0.19077 * Math.log10(waist - neck) + 0.15456 * Math.log10(height)) - 450
      : 495 / (1.29579 - 0.35004 * Math.log10(waist + hip - neck) + 0.221 * Math.log10(height)) - 450;
    if (!Number.isFinite(bf) || bf < 2 || bf > 70) return fail(ctx, 'Those measurements give an unrealistic result — check waist, neck and height in cm.');
    return reply(ctx, `📏 Estimated body fat (${sex}, Navy method): *${f(bf, 1)}%* — an estimate; tape placement changes the result.`);
  });
  def('Health', 'waisthipratio', 'Waist-to-hip ratio and risk band', 'waisthipratio <male|female> <waist cm> <hip cm>', ctx => {
    const sex = sexOf(ctx); const n = argsOf(ctx).slice(1).map(Number);
    if (!sex || n.length < 2 || n.some(v => !(v > 0))) return usage(ctx, 'waisthipratio <male|female> <waist cm> <hip cm>  e.g. waisthipratio male 85 98');
    const ratio = n[0] / n[1];
    const band = sex === 'male' ? (ratio <= 0.9 ? 'low risk' : ratio <= 0.99 ? 'moderate risk' : 'high risk')
      : (ratio <= 0.8 ? 'low risk' : ratio <= 0.84 ? 'moderate risk' : 'high risk');
    return reply(ctx, `📏 Waist-to-hip ratio: ${f(n[0], 0)} ÷ ${f(n[1], 0)} = *${f(ratio)}* (${band} band for ${sex === 'male' ? 'men' : 'women'}, WHO cut-offs).`);
  });
  def('Health', 'bloodpressure', 'Blood pressure category (AHA)', 'bloodpressure <systolic> <diastolic>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v < 40 || v > 300)) return usage(ctx, 'bloodpressure <systolic> <diastolic>  e.g. bloodpressure 120 80');
    const [s, d] = n;
    const cat = s > 180 || d > 120 ? '🚨 Hypertensive crisis — seek emergency care now'
      : s >= 140 || d >= 90 ? 'Stage 2 hypertension — see a clinician'
      : s >= 130 || d >= 80 ? 'Stage 1 hypertension — see a clinician'
      : s >= 120 ? 'Elevated — lifestyle changes advised'
      : s < 90 || d < 60 ? 'Low blood pressure — if dizzy/faint, seek care'
      : 'Normal ✅';
    return reply(ctx, `🩺 Blood pressure ${f(s, 0)}/${f(d, 0)} mmHg: *${cat}* (AHA categories; one reading is not a diagnosis).`);
  });
  def('Health', 'targetheartrate', 'Target heart rate (Karvonen, uses resting HR)', 'targetheartrate <age> <resting bpm>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 5 || n[0] > 100 || n[1] < 30 || n[1] > 120) return usage(ctx, 'targetheartrate <age> <resting bpm>  e.g. targetheartrate 25 65');
    const max = 220 - n[0], reserve = max - n[1];
    const at = p => Math.round(n[1] + reserve * p);
    return reply(ctx, box('❤️ Target Heart Rate', [`Max HR ≈ ${max} bpm · Resting ${f(n[1], 0)} bpm`,
      `Moderate (50–70%): ${at(0.5)}–${at(0.7)} bpm`, `Vigorous (70–85%): ${at(0.7)}–${at(0.85)} bpm`]));
  });
  def('Health', 'sleepcycle', 'Best bedtimes for a wake-up time (90-min cycles)', 'sleepcycle <wake HH:MM>', ctx => {
    const m = /^(\d{1,2}):(\d{2})$/.exec(argsOf(ctx)[0] || '');
    if (!m || +m[1] > 23 || +m[2] > 59) return usage(ctx, 'sleepcycle <wake time HH:MM>  e.g. sleepcycle 06:00');
    const wake = +m[1] * 60 + +m[2];
    const fmtT = mins => { const v = ((mins % 1440) + 1440) % 1440; return `${String(Math.floor(v / 60)).padStart(2, '0')}:${String(v % 60).padStart(2, '0')}`; };
    return reply(ctx, box('😴 Sleep Cycles', [`Wake at ${fmtT(wake)} — be in bed by:`,
      ...[6, 5, 4].map(c => `${fmtT(wake - c * 90 - 15)}  (${c} cycles, ${f(c * 1.5, 1)} h sleep)`),
      'Includes ~15 min to fall asleep.']));
  });
  def('Health', 'sleephours', 'Recommended sleep by age', 'sleephours <age>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 0 || n[0] > 120) return usage(ctx, 'sleephours <age>  e.g. sleephours 16');
    const a = n[0];
    const rec = a < 1 ? '12–16 hours (including naps)' : a < 3 ? '11–14 hours (including naps)' : a < 6 ? '10–13 hours (including naps)'
      : a < 13 ? '9–12 hours' : a < 18 ? '8–10 hours' : a < 65 ? '7 or more hours' : '7–8 hours';
    return reply(ctx, `😴 Age ${f(a, 0)}: recommended sleep is *${rec}* per day (CDC guidance).`);
  });
  def('Health', 'steps2km', 'Convert steps to distance', 'steps2km <steps> [stride cm]', ctx => {
    const n = nums(ctx, 1); const stride = Number(argsOf(ctx)[1]) || 76.2;
    if (!n || n[0] < 0) return usage(ctx, 'steps2km <steps> [stride cm = 76.2]  e.g. steps2km 10000');
    const km = n[0] * stride / 100000;
    return reply(ctx, `👣 ${fmtNum(n[0])} steps ≈ *${f(km)} km* (stride ${f(stride, 1)} cm) — about ${f(km * 0.621)} miles.`);
  });
  def('Health', 'calorieswalk', 'Calories burned walking', 'calorieswalk <weight kg> <km> [speed km/h]', ctx => {
    const n = nums(ctx, 2); const speed = Number(argsOf(ctx)[2]) || 5;
    if (!n || n.some(v => v <= 0) || speed <= 0) return usage(ctx, 'calorieswalk <weight kg> <km> [speed km/h = 5]  e.g. calorieswalk 70 5');
    const met = speed < 4 ? 2.8 : speed < 5.5 ? 3.5 : speed < 6.5 ? 4.3 : 5.0;
    return reply(ctx, `🚶 Walking ${f(n[1])} km at ${f(speed)} km/h (${f(n[0])} kg) burns about *${f(met * n[0] * n[1] / speed, 0)} kcal* (MET estimate).`);
  });
  def('Health', 'caloriescycle', 'Calories burned cycling', 'caloriescycle <weight kg> <minutes> [speed km/h]', ctx => {
    const n = nums(ctx, 2); const speed = Number(argsOf(ctx)[2]) || 18;
    if (!n || n.some(v => v <= 0) || speed <= 0) return usage(ctx, 'caloriescycle <weight kg> <minutes> [speed km/h = 18]  e.g. caloriescycle 70 45');
    const met = speed < 16 ? 6.8 : speed < 19 ? 8.0 : speed < 22 ? 10.0 : 12.0;
    return reply(ctx, `🚴 Cycling ${f(n[1], 0)} min at ~${f(speed)} km/h (${f(n[0])} kg) burns about *${f(met * n[0] * n[1] / 60, 0)} kcal* (MET estimate).`);
  });
  def('Health', 'proteintake', 'Daily protein target by goal', 'proteintake <weight kg> <goal>', ctx => {
    const kg = Number(argsOf(ctx)[0]); const goal = (argsOf(ctx)[1] || '').toLowerCase();
    const rates = { sedentary: 0.8, active: 1.2, muscle: 1.6, athlete: 2.0 };
    if (!(kg > 0) || !rates[goal]) return usage(ctx, 'proteintake <weight kg> <sedentary|active|muscle|athlete>  e.g. proteintake 70 muscle');
    return reply(ctx, `🥩 Protein target (${goal}, ${rates[goal]} g/kg × ${f(kg)} kg): *${f(kg * rates[goal], 0)} g/day*.`);
  });
  def('Health', 'macrocalc', 'Split calories into protein/carbs/fat grams', 'macrocalc <calories> <maintain|lose|gain>', ctx => {
    const cal = Number(argsOf(ctx)[0]); const goal = (argsOf(ctx)[1] || 'maintain').toLowerCase();
    const splits = { maintain: [30, 40, 30], lose: [35, 35, 30], gain: [25, 50, 25] };
    if (!(cal > 0) || !splits[goal]) return usage(ctx, 'macrocalc <calories> <maintain|lose|gain>  e.g. macrocalc 2200 lose');
    const [p, c, fat] = splits[goal];
    return reply(ctx, box('🍽️ Macros', [`${fmtNum(cal)} kcal · ${goal} split ${p}/${c}/${fat}`,
      `Protein: ${f(cal * p / 100 / 4, 0)} g`, `Carbs: ${f(cal * c / 100 / 4, 0)} g`, `Fat: ${f(cal * fat / 100 / 9, 0)} g`]));
  });
  def('Health', 'duedate', 'Pregnancy due date from last period (LMP)', 'duedate <LMP YYYY-MM-DD>', ctx => {
    const lmp = parseDate(argsOf(ctx)[0]);
    if (!lmp) return usage(ctx, 'duedate <first day of last period YYYY-MM-DD>  e.g. duedate 2026-11-01');
    const due = addDays(lmp, 280), today = new Date(); today.setUTCHours(0, 0, 0, 0);
    const days = Math.floor((today - lmp) / 86400000);
    const lines = [`Estimated due date: ${fmtDate(due)} (LMP + 280 days)`];
    if (days >= 0 && days <= 300) lines.push(`Today: week ${Math.floor(days / 7)} + ${days % 7} days of pregnancy`);
    lines.push('Estimate only — ultrasound dating and your clinician decide.');
    return reply(ctx, box('🤰 Due Date', lines));
  });
  def('Health', 'ovulation', 'Estimated ovulation and fertile window', 'ovulation <LMP YYYY-MM-DD> [cycle days]', ctx => {
    const lmp = parseDate(argsOf(ctx)[0]); const cycle = clamp(Number(argsOf(ctx)[1]) || 28, 20, 45);
    if (!lmp) return usage(ctx, 'ovulation <LMP YYYY-MM-DD> [cycle length = 28]  e.g. ovulation 2026-12-20 28');
    const ov = addDays(lmp, cycle - 14);
    return reply(ctx, box('🌸 Ovulation Estimate', [`Cycle: ${cycle} days from LMP ${fmtDate(lmp)}`,
      `Ovulation ≈ ${fmtDate(ov)}`, `Fertile window ≈ ${fmtDate(addDays(ov, -5))} to ${fmtDate(addDays(ov, 1))}`,
      'Calendar estimate only — not reliable contraception.']));
  });
  def('Health', 'childheight', 'Predict adult height from parents (mid-parental)', 'childheight <boy|girl> <father cm> <mother cm>', ctx => {
    const sex = sexOf(ctx); const n = argsOf(ctx).slice(1).map(Number);
    if (!sex || n.length < 2 || n.some(v => !(v > 100))) return usage(ctx, 'childheight <boy|girl> <father cm> <mother cm>  e.g. childheight boy 178 165');
    const mid = (n[0] + n[1] + (sex === 'male' ? 13 : -13)) / 2;
    return reply(ctx, `📏 Predicted adult height (${sex === 'male' ? 'boy' : 'girl'}): about *${f(mid, 1)} cm*, typically within ±8.5 cm (${f(mid - 8.5, 0)}–${f(mid + 8.5, 0)} cm).`);
  });
  def('Health', 'alcoholunits', 'Alcohol units in a drink (UK units)', 'alcoholunits <volume ml> <abv %>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v <= 0) || n[1] > 100) return usage(ctx, 'alcoholunits <volume ml> <strength %>  e.g. alcoholunits 500 5');
    const units = n[0] * n[1] / 1000;
    return reply(ctx, box('🍺 Alcohol Units', [`${f(n[0], 0)} ml at ${f(n[1])}% ABV`,
      `Units: ${f(units, 1)} (pure alcohol ${f(units * 8, 1)} g)`,
      'UK guidance: no more than 14 units a week, spread over 3+ days.']));
  });
  def('Health', 'caffeinelimit', 'Daily caffeine limit by age and weight', 'caffeinelimit <age> <weight kg>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 0 || n[1] <= 0) return usage(ctx, 'caffeinelimit <age> <weight kg>  e.g. caffeinelimit 25 70');
    const limit = n[0] >= 18 ? 400 : n[0] >= 13 ? 100 : Math.round(2.5 * n[1]);
    return reply(ctx, box('☕ Caffeine Limit', [`Age ${f(n[0], 0)}, ${f(n[1])} kg → about *${limit} mg/day* maximum`,
      '≈ ' + f(limit / 95, 1) + ' cups of brewed coffee (95 mg each)',
      'Pregnancy guidance is lower: 200 mg/day.']));
  });
  def('Health', 'smokingcost', 'Cost of smoking per month and year', 'smokingcost <cigarettes/day> <pack price> [per pack]', ctx => {
    const n = nums(ctx, 2); const perPack = Number(argsOf(ctx)[2]) || 20;
    if (!n || n.some(v => v <= 0) || perPack <= 0) return usage(ctx, 'smokingcost <cigarettes per day> <pack price> [cigarettes per pack = 20]  e.g. smokingcost 10 3000');
    const perDay = n[0] / perPack * n[1];
    return reply(ctx, box('🚭 Smoking Cost', [`${f(n[0], 0)} cigarettes/day, pack of ${perPack} at ${fmtNum(n[1])}`,
      `Per day: ${fmtNum(Math.round(perDay))}`, `Per month: ${fmtNum(Math.round(perDay * 30.44))}`,
      `Per year: ${fmtNum(Math.round(perDay * 365))}`, 'Quitting saves this — and your lungs. 💪']));
  });
  const BLOOD_TYPES = {
    'O-': [['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'], ['O-']],
    'O+': [['O+', 'A+', 'B+', 'AB+'], ['O-', 'O+']],
    'A-': [['A-', 'A+', 'AB-', 'AB+'], ['O-', 'A-']],
    'A+': [['A+', 'AB+'], ['O-', 'O+', 'A-', 'A+']],
    'B-': [['B-', 'B+', 'AB-', 'AB+'], ['O-', 'B-']],
    'B+': [['B+', 'AB+'], ['O-', 'O+', 'B-', 'B+']],
    'AB-': [['AB-', 'AB+'], ['O-', 'A-', 'B-', 'AB-']],
    'AB+': [['AB+'], ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+']],
  };
  def('Health', 'bloodtype', 'Blood type donation compatibility', 'bloodtype <type>', ctx => {
    const t = txt(ctx).toUpperCase().replace(/\s+/g, '');
    if (!BLOOD_TYPES[t]) return usage(ctx, 'bloodtype <O-|O+|A-|A+|B-|B+|AB-|AB+>  e.g. bloodtype O-');
    const [give, receive] = BLOOD_TYPES[t];
    return reply(ctx, box(`🩸 Blood Type ${t}`, [`Can donate red cells to: ${give.join(', ')}`,
      `Can receive red cells from: ${receive.join(', ')}`,
      t === 'O-' ? 'Universal red-cell donor.' : t === 'AB+' ? 'Universal red-cell recipient.' : '']));
  });
  const FIRST_AID = {
    burns: 'Cool the burn under cool (not cold) running water for at least 20 minutes. Remove jewellery/tight items near the burn, cover loosely with cling film or a clean non-fluffy cloth. Do not apply ice, butter or toothpaste. Seek care for large, deep, facial/hand/genital burns or any burn in a baby.',
    choking: 'Ask "Are you choking?" If they cannot speak/breathe: give up to 5 sharp back blows between the shoulder blades, then up to 5 abdominal thrusts (Heimlich). Repeat. Call emergency services if the blockage does not clear. For babies: 5 back blows then 5 chest thrusts.',
    bleeding: 'Press firmly on the wound with a clean cloth and keep pressure on. Raise the injured part above heart level if possible. If blood soaks through, add another cloth on top — do not remove the first. Call emergency services for heavy bleeding.',
    nosebleed: 'Sit down, lean slightly forward, pinch the soft part of the nose for 10–15 minutes without releasing. Breathe through the mouth. Do not blow the nose for a few hours after.',
    sprain: 'Rest the joint, apply ice wrapped in cloth for 15–20 minutes, compress with a bandage, and elevate it. Avoid heat and massage for the first 48 hours. Seek care if you cannot bear weight.',
    fainting: 'Lay the person flat and raise their legs. Loosen tight clothing, ensure fresh air. If they do not recover within a minute, call emergency services and check breathing.',
    cpr: 'Call emergency services. Push hard and fast in the centre of the chest (100–120 compressions/min, about 5–6 cm deep). If trained, give 30 compressions then 2 rescue breaths; otherwise keep compressing until help arrives or an AED is ready.',
  };
  def('Health', 'firstaid', 'Basic first aid steps for a topic', 'firstaid <topic>', ctx => {
    const topic = txt(ctx).toLowerCase().replace(/[\s_-]/g, '');
    if (!FIRST_AID[topic]) return usage(ctx, `firstaid <${Object.keys(FIRST_AID).join('|')}>  e.g. firstaid burns`);
    return reply(ctx, box(`⛑️ First Aid: ${topic}`, [FIRST_AID[topic], '', '⚠️ In an emergency call your local emergency number first.']));
  });
  const VITAMINS = {
    a: ['Vitamin A', 'Vision, immune system, skin', 'Liver, eggs, orange vegetables (carrots, sweet potato), dark leafy greens'],
    b6: ['Vitamin B6', 'Brain development, metabolism, red blood cells', 'Poultry, fish, bananas, potatoes'],
    b12: ['Vitamin B12', 'Nerves, DNA, red blood cells', 'Meat, fish, eggs, dairy (vegans often need a supplement)'],
    c: ['Vitamin C', 'Immune system, collagen, iron absorption', 'Citrus, peppers, guava, leafy greens'],
    d: ['Vitamin D', 'Bones, calcium absorption, immunity', 'Sunlight on skin, oily fish, fortified foods, eggs'],
    e: ['Vitamin E', 'Antioxidant, skin and eye health', 'Nuts, seeds, vegetable oils, leafy greens'],
    k: ['Vitamin K', 'Blood clotting, bone health', 'Leafy greens (sukuma wiki, spinach), vegetable oils'],
    folate: ['Folate (B9)', 'DNA, cell division; vital in early pregnancy', 'Beans, lentils, leafy greens, fortified grains'],
  };
  def('Health', 'vitamininfo', 'What a vitamin does and food sources', 'vitamininfo <A|B6|B12|C|D|E|K|folate>', ctx => {
    const v = VITAMINS[txt(ctx).toLowerCase().replace(/[\s_-]/g, '')];
    if (!v) return usage(ctx, 'vitamininfo <A|B6|B12|C|D|E|K|folate>  e.g. vitamininfo D');
    return reply(ctx, box(`💊 ${v[0]}`, [`Helps with: ${v[1]}`, `Food sources: ${v[2]}`]));
  });

  // ================= FINANCE =================
  def('Finance', 'loancalc', 'Loan monthly payment (EMI) and total interest', 'loancalc <principal> <annual rate %> <months>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v <= 0)) return usage(ctx, 'loancalc <principal> <annual rate %> <months>  e.g. loancalc 5000000 18 24');
    const r = n[1] / 100 / 12;
    const emi = n[0] * r / (1 - (1 + r) ** -n[2]);
    return reply(ctx, box('🏦 Loan', [`Principal: ${fmtNum(n[0])} · ${f(n[1])}%/yr · ${f(n[2], 0)} months`,
      `Monthly payment: ${fmtNum(Math.round(emi))}`, `Total paid: ${fmtNum(Math.round(emi * n[2]))}`,
      `Total interest: ${fmtNum(Math.round(emi * n[2] - n[0]))}`]));
  });
  def('Finance', 'simpleinterest', 'Simple interest', 'simpleinterest <principal> <rate %> <years>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v < 0)) return usage(ctx, 'simpleinterest <principal> <rate %> <years>  e.g. simpleinterest 1000000 10 3');
    const interest = n[0] * n[1] / 100 * n[2];
    return reply(ctx, box('💰 Simple Interest', [`Principal: ${fmtNum(n[0])} at ${f(n[1])}% for ${f(n[2])} years`,
      `Interest: ${fmtNum(Math.round(interest))}`, `Total: ${fmtNum(Math.round(n[0] + interest))}`]));
  });
  def('Finance', 'compoundinterest', 'Compound interest growth', 'compoundinterest <principal> <rate %> <years> [compounds/year]', ctx => {
    const n = nums(ctx, 3); const m = Number(argsOf(ctx)[3]) || 12;
    if (!n || n.some(v => v < 0) || m <= 0) return usage(ctx, 'compoundinterest <principal> <rate %> <years> [compounds/year = 12]');
    const total = n[0] * (1 + n[1] / 100 / m) ** (m * n[2]);
    return reply(ctx, box('📈 Compound Interest', [`Principal: ${fmtNum(n[0])} at ${f(n[1])}% for ${f(n[2])} years (×${m}/yr)`,
      `Final amount: ${fmtNum(Math.round(total))}`, `Interest earned: ${fmtNum(Math.round(total - n[0]))}`]));
  });
  def('Finance', 'savingsgoal', 'Monthly saving needed to reach a goal', 'savingsgoal <target> <years> [annual return %]', ctx => {
    const n = nums(ctx, 2); const rate = Number(argsOf(ctx)[2]) || 0;
    if (!n || n.some(v => v <= 0)) return usage(ctx, 'savingsgoal <target> <years> [annual return %]  e.g. savingsgoal 10000000 3 8');
    const months = Math.round(n[1] * 12), r = rate / 100 / 12;
    const monthly = r === 0 ? n[0] / months : n[0] * r / ((1 + r) ** months - 1);
    return reply(ctx, box('🎯 Savings Goal', [`Target: ${fmtNum(n[0])} in ${f(n[1])} years${rate ? ` at ${f(rate)}% return` : ''}`,
      `Save monthly: ${fmtNum(Math.ceil(monthly))}`, `Total you deposit: ${fmtNum(Math.round(monthly * months))}`]));
  });
  def('Finance', 'retirement', 'Retirement savings projection', 'retirement <age> <retire age> <monthly saving> <return %> [current savings]', ctx => {
    const n = nums(ctx, 4); const current = Number(argsOf(ctx)[4]) || 0;
    if (!n || n[1] <= n[0] || n[2] < 0) return usage(ctx, 'retirement <age> <retire age> <monthly saving> <annual return %> [current savings]');
    const months = (n[1] - n[0]) * 12, r = n[3] / 100 / 12;
    const fv = current * (1 + r) ** months + (r === 0 ? n[2] * months : n[2] * (((1 + r) ** months - 1) / r));
    return reply(ctx, box('🏖️ Retirement Plan', [`Age ${f(n[0], 0)} → ${f(n[1], 0)} (${months} months), saving ${fmtNum(n[2])}/month at ${f(n[3])}%`,
      `Projected pot: ${fmtNum(Math.round(fv))}`,
      `4% rule income: ≈ ${fmtNum(Math.round(fv * 0.04 / 12))}/month`,
      'Projection, not a guarantee — returns vary.']));
  });
  def('Finance', 'inflationadjust', 'What money will be worth after inflation', 'inflationadjust <amount> <years> <inflation %>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v < 0)) return usage(ctx, 'inflationadjust <amount> <years> <inflation %>  e.g. inflationadjust 100000 10 5');
    const factor = (1 + n[2] / 100) ** n[1];
    return reply(ctx, box('📉 Inflation', [`${fmtNum(n[0])} today at ${f(n[2])}% inflation for ${f(n[1])} years`,
      `Same buying power then needs: ${fmtNum(Math.round(n[0] * factor))}`,
      `${fmtNum(n[0])} kept in cash will buy like: ${fmtNum(Math.round(n[0] / factor))} today`]));
  });
  def('Finance', 'vatcalc', 'Add or remove VAT', 'vatcalc <amount> <vat %> <add|remove>', ctx => {
    const n = nums(ctx, 2); const mode = (argsOf(ctx)[2] || 'add').toLowerCase();
    if (!n || n.some(v => v < 0) || !['add', 'remove'].includes(mode)) return usage(ctx, 'vatcalc <amount> <vat %> <add|remove>  e.g. vatcalc 100000 18 add');
    if (mode === 'add') return reply(ctx, box('🧾 VAT', [`Net: ${fmtNum(n[0])}`, `VAT ${f(n[1])}%: ${fmtNum(Math.round(n[0] * n[1] / 100))}`,
      `Gross (incl. VAT): ${fmtNum(Math.round(n[0] * (1 + n[1] / 100)))}`]));
    const net = n[0] / (1 + n[1] / 100);
    return reply(ctx, box('🧾 VAT', [`Gross: ${fmtNum(n[0])}`, `Net: ${fmtNum(Math.round(net))}`, `VAT ${f(n[1])}% inside: ${fmtNum(Math.round(n[0] - net))}`]));
  });
  def('Finance', 'discountcalc', 'Price after a percentage discount', 'discountcalc <price> <discount %>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 0 || n[1] < 0 || n[1] > 100) return usage(ctx, 'discountcalc <price> <discount %>  e.g. discountcalc 50000 20');
    return reply(ctx, `🏷️ ${fmtNum(n[0])} with ${f(n[1])}% off → pay *${fmtNum(Math.round(n[0] * (1 - n[1] / 100)))}* (you save ${fmtNum(Math.round(n[0] * n[1] / 100))}).`);
  });
  def('Finance', 'markupcalc', 'Selling price from cost plus markup', 'markupcalc <cost> <markup %>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v < 0)) return usage(ctx, 'markupcalc <cost> <markup %>  e.g. markupcalc 8000 25');
    const price = n[0] * (1 + n[1] / 100);
    return reply(ctx, box('🏷️ Markup', [`Cost: ${fmtNum(n[0])} + ${f(n[1])}% markup`,
      `Selling price: ${fmtNum(Math.round(price))}`, `Profit per item: ${fmtNum(Math.round(price - n[0]))}`,
      `That is a margin of ${f((price - n[0]) / price * 100, 1)}% on the price.`]));
  });
  def('Finance', 'margincalc', 'Gross margin and markup from revenue and cost', 'margincalc <revenue> <cost>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] <= 0 || n[1] < 0) return usage(ctx, 'margincalc <revenue> <cost>  e.g. margincalc 10000 8000');
    const profit = n[0] - n[1];
    return reply(ctx, box('📊 Margin', [`Revenue: ${fmtNum(n[0])} · Cost: ${fmtNum(n[1])} · Profit: ${fmtNum(profit)}`,
      `Gross margin: ${f(profit / n[0] * 100, 1)}% of revenue`,
      ...(n[1] > 0 ? [`Markup: ${f(profit / n[1] * 100, 1)}% on cost`] : [])]));
  });
  def('Finance', 'breakeven', 'Break-even units for a product', 'breakeven <fixed costs> <price> <variable cost/unit>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v < 0) || n[1] <= n[2]) return usage(ctx, 'breakeven <fixed costs> <selling price> <variable cost per unit>  e.g. breakeven 500000 10000 6000');
    const units = n[0] / (n[1] - n[2]);
    return reply(ctx, box('⚖️ Break-Even', [`Contribution per unit: ${fmtNum(n[1] - n[2])}`,
      `Break-even: ${f(units, 1)} units (sell ${Math.ceil(units)} to profit)`,
      `Revenue at break-even: ${fmtNum(Math.round(units * n[1]))}`]));
  });
  def('Finance', 'roicalc', 'Return on investment', 'roicalc <amount gained> <amount invested> [years]', ctx => {
    const n = nums(ctx, 2); const years = Number(argsOf(ctx)[2]) || 0;
    if (!n || n[1] <= 0) return usage(ctx, 'roicalc <amount gained> <amount invested> [years]  e.g. roicalc 1300000 1000000 2');
    const roi = (n[0] - n[1]) / n[1] * 100;
    return reply(ctx, box('📈 ROI', [`Invested: ${fmtNum(n[1])} → gained: ${fmtNum(n[0])}`,
      `Profit: ${fmtNum(n[0] - n[1])}`, `ROI: ${f(roi, 1)}%`,
      ...(years > 0 && n[0] > 0 ? [`Annualised: ${f(((n[0] / n[1]) ** (1 / years) - 1) * 100, 1)}%/year`] : [])]));
  });
  def('Finance', 'paybackperiod', 'Time for an investment to pay back', 'paybackperiod <initial cost> <annual cash flow>', ctx => {
    const n = nums(ctx, 2); if (!n || n.some(v => v <= 0)) return usage(ctx, 'paybackperiod <initial cost> <annual cash flow>  e.g. paybackperiod 2000000 600000');
    const years = n[0] / n[1];
    return reply(ctx, `⏳ Payback: ${fmtNum(n[0])} ÷ ${fmtNum(n[1])}/year = *${f(years)} years* (${f(years * 12, 1)} months) to recover the cost.`);
  });
  def('Finance', 'depreciation', 'Straight-line depreciation per year', 'depreciation <cost> <salvage value> <years>', ctx => {
    const n = nums(ctx, 3); if (!n || n[2] <= 0 || n[0] < n[1]) return usage(ctx, 'depreciation <cost> <salvage value> <useful years>  e.g. depreciation 2000000 200000 5');
    const yearly = (n[0] - n[1]) / n[2];
    const rows = Array.from({ length: Math.min(Math.floor(n[2]), 10) }, (_, i) => `After year ${i + 1}: book value ${fmtNum(Math.round(n[0] - yearly * (i + 1)))}`);
    return reply(ctx, box('📉 Depreciation', [`Cost ${fmtNum(n[0])}, salvage ${fmtNum(n[1])}, ${f(n[2], 0)} years`,
      `Depreciation: ${fmtNum(Math.round(yearly))}/year`, ...rows]));
  });
  def('Finance', 'hourly2salary', 'Hourly wage to monthly and yearly salary', 'hourly2salary <hourly> [hours/week]', ctx => {
    const n = nums(ctx, 1); const hours = Number(argsOf(ctx)[1]) || 40;
    if (!n || n[0] <= 0 || hours <= 0) return usage(ctx, 'hourly2salary <hourly pay> [hours per week = 40]  e.g. hourly2salary 5000 40');
    const yearly = n[0] * hours * 52;
    return reply(ctx, box('💵 Salary', [`${fmtNum(n[0])}/hour × ${hours} h/week`,
      `Monthly: ≈ ${fmtNum(Math.round(yearly / 12))}`, `Yearly: ${fmtNum(Math.round(yearly))}`]));
  });
  def('Finance', 'overtimepay', 'Weekly pay with overtime', 'overtimepay <hourly> <regular hours> <overtime hours> [multiplier]', ctx => {
    const n = nums(ctx, 3); const mult = Number(argsOf(ctx)[3]) || 1.5;
    if (!n || n.some(v => v < 0)) return usage(ctx, 'overtimepay <hourly> <regular hours> <overtime hours> [multiplier = 1.5]');
    const regular = n[0] * n[1], over = n[0] * mult * n[2];
    return reply(ctx, box('⏰ Overtime Pay', [`Regular: ${f(n[1])} h × ${fmtNum(n[0])} = ${fmtNum(Math.round(regular))}`,
      `Overtime: ${f(n[2])} h × ${fmtNum(Math.round(n[0] * mult))} (×${mult}) = ${fmtNum(Math.round(over))}`,
      `Total week: ${fmtNum(Math.round(regular + over))}`]));
  });
  def('Finance', 'payetax', 'Tanzania PAYE estimate on monthly salary', 'payetax <monthly salary TZS>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 0) return usage(ctx, 'payetax <monthly salary in TZS>  e.g. payetax 1200000');
    const s = n[0];
    const tax = s <= 270000 ? 0 : s <= 520000 ? (s - 270000) * 0.08
      : s <= 760000 ? 20000 + (s - 520000) * 0.20
      : s <= 1000000 ? 68000 + (s - 760000) * 0.25
      : 128000 + (s - 1000000) * 0.30;
    return reply(ctx, box('🧾 PAYE Estimate (TZ)', [`Monthly salary: TZS ${fmtNum(s)}`,
      `PAYE: ≈ TZS ${fmtNum(Math.round(tax))}`, `Take-home before other deductions: ≈ TZS ${fmtNum(Math.round(s - tax))}`,
      'Estimate using standard resident bands — confirm current rates with TRA/your employer.']));
  });
  def('Finance', 'nssfpension', 'NSSF Tanzania contribution split', 'nssfpension <monthly salary TZS>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] < 0) return usage(ctx, 'nssfpension <monthly salary in TZS>  e.g. nssfpension 800000');
    return reply(ctx, box('🏦 NSSF Contribution', [`Salary: TZS ${fmtNum(n[0])}`,
      `Employee 10%: TZS ${fmtNum(Math.round(n[0] * 0.10))}`,
      `Employer 10%: TZS ${fmtNum(Math.round(n[0] * 0.10))}`,
      `Total to NSSF: TZS ${fmtNum(Math.round(n[0] * 0.20))}/month`,
      'Standard private-sector split — confirm with NSSF/your employer.']));
  });
  def('Finance', 'debtpayoff', 'Months to clear a debt at a monthly payment', 'debtpayoff <balance> <annual rate %> <monthly payment>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v <= 0)) return usage(ctx, 'debtpayoff <balance> <annual rate %> <monthly payment>  e.g. debtpayoff 1000000 24 100000');
    let balance = n[0]; const r = n[1] / 100 / 12; let months = 0, interest = 0;
    if (n[2] <= balance * r) return fail(ctx, 'That payment does not even cover the monthly interest — the debt would grow. Increase the payment.');
    while (balance > 0 && months < 1200) { const i = balance * r; interest += i; balance = balance + i - Math.min(n[2], balance + i); months++; }
    return reply(ctx, box('💳 Debt Payoff', [`Balance ${fmtNum(n[0])} at ${f(n[1])}% paying ${fmtNum(n[2])}/month`,
      `Debt-free in: ${months} months (${f(months / 12, 1)} years)`, `Total interest: ${fmtNum(Math.round(interest))}`]));
  });
  def('Finance', 'ruleof72', 'Years for money to double (Rule of 72)', 'ruleof72 <annual return %>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'ruleof72 <annual return %>  e.g. ruleof72 10');
    return reply(ctx, `📈 At ${f(n[0])}% per year, money doubles in about *${f(72 / n[0], 1)} years* (exact: ${f(Math.log(2) / Math.log(1 + n[0] / 100), 1)} years).`);
  });
  def('Finance', 'budget503020', '50/30/20 budget split of income', 'budget503020 <monthly income>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'budget503020 <monthly income>  e.g. budget503020 1000000');
    return reply(ctx, box('🧮 50/30/20 Budget', [`Income: ${fmtNum(n[0])}`,
      `Needs 50% (rent, food, transport): ${fmtNum(Math.round(n[0] * 0.5))}`,
      `Wants 30% (fun, eating out): ${fmtNum(Math.round(n[0] * 0.3))}`,
      `Savings & debt 20%: ${fmtNum(Math.round(n[0] * 0.2))}`]));
  });
  def('Finance', 'tipcalc', 'Tip and bill split', 'tipcalc <bill> <tip %> [people]', ctx => {
    const n = nums(ctx, 2); const people = Math.max(1, Math.floor(Number(argsOf(ctx)[2]) || 1));
    if (!n || n.some(v => v < 0)) return usage(ctx, 'tipcalc <bill> <tip %> [people]  e.g. tipcalc 60000 10 4');
    const tip = n[0] * n[1] / 100, total = n[0] + tip;
    return reply(ctx, box('🍽️ Tip & Split', [`Bill: ${fmtNum(n[0])} · Tip ${f(n[1])}%: ${fmtNum(Math.round(tip))}`,
      `Total: ${fmtNum(Math.round(total))}`, `Per person (${people}): ${fmtNum(Math.ceil(total / people))}`]));
  });
  def('Finance', 'fuelcost', 'Fuel needed and cost for a trip', 'fuelcost <km> <litres/100km> <price per litre>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v <= 0)) return usage(ctx, 'fuelcost <distance km> <consumption L/100km> <fuel price/litre>  e.g. fuelcost 650 8 3200');
    const litres = n[0] * n[1] / 100;
    return reply(ctx, box('⛽ Fuel Cost', [`Trip: ${f(n[0], 0)} km at ${f(n[1])} L/100km`,
      `Fuel needed: ${f(litres, 1)} litres`, `Cost: ${fmtNum(Math.round(litres * n[2]))}`]));
  });
  def('Finance', 'electricitybill', 'Electricity bill from units and tariff', 'electricitybill <units kWh> <price/unit> [fixed charge]', ctx => {
    const n = nums(ctx, 2); const fixed = Number(argsOf(ctx)[2]) || 0;
    if (!n || n.some(v => v < 0)) return usage(ctx, 'electricitybill <units kWh> <price per unit> [fixed charge]  e.g. electricitybill 150 350 5000');
    const energy = n[0] * n[1];
    return reply(ctx, box('💡 Electricity Bill', [`${f(n[0])} kWh × ${fmtNum(n[1])} = ${fmtNum(Math.round(energy))}`,
      ...(fixed ? [`Fixed charge: ${fmtNum(fixed)}`] : []),
      `Total: ${fmtNum(Math.round(energy + fixed))} (before any taxes/levies your provider adds)`]));
  });

  // ================= SCIENCE =================
  def('Science', 'moonphase', 'Moon phase for today or a date', 'moonphase [YYYY-MM-DD]', ctx => {
    const d = argsOf(ctx)[0] ? parseDate(argsOf(ctx)[0]) : new Date();
    if (!d) return usage(ctx, 'moonphase [YYYY-MM-DD]  e.g. moonphase 2027-01-15');
    const synodic = 29.53058867;
    const age = ((d.getTime() - Date.UTC(2000, 0, 6, 18, 14)) / 86400000 % synodic + synodic) % synodic;
    const illum = (1 - Math.cos(2 * Math.PI * age / synodic)) / 2 * 100;
    const names = ['🌑 New Moon', '🌒 Waxing Crescent', '🌓 First Quarter', '🌔 Waxing Gibbous', '🌕 Full Moon', '🌖 Waning Gibbous', '🌗 Last Quarter', '🌘 Waning Crescent'];
    const name = names[Math.floor(((age / synodic) * 8 + 0.5)) % 8];
    return reply(ctx, box('🌙 Moon Phase', [`Date: ${fmtDate(d)}`, `Phase: ${name}`,
      `Moon age: ${f(age, 1)} days`, `Illumination: ${f(illum, 0)}%`]));
  });
  def('Science', 'sunrisetimes', 'Sunrise, sunset and day length for coordinates', 'sunrisetimes <lat> <lon> [YYYY-MM-DD]', ctx => {
    const n = nums(ctx, 2);
    if (!n || Math.abs(n[0]) > 90 || Math.abs(n[1]) > 180) return usage(ctx, 'sunrisetimes <lat> <lon> [YYYY-MM-DD]  e.g. sunrisetimes -6.79 39.28');
    const date = argsOf(ctx)[2] && parseDate(argsOf(ctx)[2]) ? argsOf(ctx)[2] : 'today';
    return apiReply(ctx, 'sunrise times', `https://api.sunrise-sunset.org/json?lat=${n[0]}&lng=${n[1]}&date=${date}&formatted=0`, d => {
      const r = d?.results; if (!r?.sunrise) return null;
      const hm = iso => String(iso).slice(11, 16);
      const len = Number(r.day_length) || 0;
      return box('🌅 Sunrise & Sunset', [`Place: ${f(n[0], 4)}, ${f(n[1], 4)} · ${date}`,
        `Sunrise: ${hm(r.sunrise)} UTC`, `Sunset: ${hm(r.sunset)} UTC`, `Solar noon: ${hm(r.solar_noon)} UTC`,
        `Day length: ${Math.floor(len / 3600)} h ${Math.round(len % 3600 / 60)} min`,
        'Times are UTC — add your timezone offset for local time.']);
    });
  });
  def('Science', 'isslocation', 'Current position of the International Space Station', 'isslocation', ctx =>
    apiReply(ctx, 'ISS location', 'http://api.open-notify.org/iss-now.json', d => {
      const p = d?.iss_position; if (!p) return null;
      return box('🛰️ ISS Now', [`Latitude: ${p.latitude}`, `Longitude: ${p.longitude}`,
        `Map: https://www.google.com/maps?q=${p.latitude},${p.longitude}`,
        'The ISS orbits Earth about every 93 minutes at ~27,600 km/h.']);
    }));
  def('Science', 'peopleinspace', 'How many people are in space right now', 'peopleinspace', ctx =>
    apiReply(ctx, 'people in space', 'http://api.open-notify.org/astros.json', d => {
      if (!Array.isArray(d?.people)) return null;
      return box('👨‍🚀 People in Space', [`Total: ${d.number ?? d.people.length}`,
        ...d.people.slice(0, 15).map(p => `${p.name} — ${p.craft}`)]);
    }));
  def('Science', 'nasapod', 'NASA Astronomy Picture of the Day', 'nasapod [YYYY-MM-DD]', ctx => {
    const date = argsOf(ctx)[0] && parseDate(argsOf(ctx)[0]) ? `&date=${argsOf(ctx)[0]}` : '';
    return api(ctx, 'NASA picture', async () => {
      const d = await fetchJson(`https://api.nasa.gov/planetary/apod?api_key=DEMO_KEY${date}`);
      if (!d?.title) return fail(ctx, 'No NASA picture available right now.');
      const caption = `🔭 ${d.title} (${d.date})\n\n${String(d.explanation || '').slice(0, 700)}`;
      if (d.media_type === 'image' && d.url) return reply(ctx, caption, { image: { url: d.url } });
      return reply(ctx, `${caption}\n\n${d.url || ''}`);
    });
  });
  def('Science', 'asteroidtoday', 'Near-Earth asteroids passing today (NASA)', 'asteroidtoday', ctx => {
    const today = fmtDate(new Date());
    return apiReply(ctx, 'asteroids', `https://api.nasa.gov/neo/rest/v1/feed?start_date=${today}&end_date=${today}&api_key=DEMO_KEY`, d => {
      const list = d?.near_earth_objects?.[today];
      if (!Array.isArray(list)) return null;
      if (!list.length) return `☄️ No tracked near-Earth asteroids listed for ${today}.`;
      const closest = [...list].sort((a, b) =>
        Number(a.close_approach_data?.[0]?.miss_distance?.kilometers || 1e12) - Number(b.close_approach_data?.[0]?.miss_distance?.kilometers || 1e12))[0];
      const miss = Number(closest.close_approach_data?.[0]?.miss_distance?.kilometers);
      return box('☄️ Asteroids Today', [`Date: ${today}`, `Tracked approaches: ${list.length}`,
        `Potentially hazardous: ${list.filter(a => a.is_potentially_hazardous_asteroid).length}`,
        `Closest: ${closest.name} at ${fmtNum(Math.round(miss))} km (${f(miss / 384400, 1)}× the Moon's distance)`]);
    });
  });
  const PLANETS = {
    mercury: ['Mercury', 3.7, 4.25, '88 days', '0', '−173 to 427 °C'],
    venus: ['Venus', 8.87, 10.36, '225 days', '0', '≈464 °C'],
    earth: ['Earth', 9.81, 11.19, '365.25 days', '1 (the Moon)', '≈15 °C average'],
    mars: ['Mars', 3.71, 5.03, '687 days', '2 (Phobos, Deimos)', '≈−63 °C average'],
    jupiter: ['Jupiter', 24.79, 59.5, '11.9 years', '95 recognised', '≈−108 °C'],
    saturn: ['Saturn', 10.44, 35.5, '29.4 years', '146 recognised', '≈−139 °C'],
    uranus: ['Uranus', 8.69, 21.3, '84 years', '28 recognised', '≈−197 °C'],
    neptune: ['Neptune', 11.15, 23.5, '164.8 years', '16 recognised', '≈−201 °C'],
    moon: ['The Moon', 1.62, 2.38, '27.3 days around Earth', '—', '−173 to 127 °C'],
    pluto: ['Pluto (dwarf planet)', 0.62, 1.21, '248 years', '5', '≈−229 °C'],
  };
  def('Science', 'planetinfo', 'Facts about a planet', 'planetinfo <planet>', ctx => {
    const p = PLANETS[txt(ctx).toLowerCase()];
    if (!p) return usage(ctx, 'planetinfo <mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|moon|pluto>');
    return reply(ctx, box(`🪐 ${p[0]}`, [`Surface gravity: ${p[1]} m/s²`, `Escape velocity: ${p[2]} km/s`,
      `Year length: ${p[3]}`, `Moons: ${p[4]}`, `Temperature: ${p[5]}`]));
  });
  const CONSTELLATIONS = {
    orion: ['Orion', 'Rigel (brightest), Betelgeuse', 'Both hemispheres', 'January evenings'],
    'ursa major': ['Ursa Major', 'Alioth; contains the Big Dipper', 'Northern', 'April evenings'],
    cassiopeia: ['Cassiopeia', 'Schedar; W-shaped pattern', 'Northern', 'November evenings'],
    scorpius: ['Scorpius', 'Antares', 'Southern / low north', 'July evenings'],
    leo: ['Leo', 'Regulus', 'Both hemispheres', 'April evenings'],
    taurus: ['Taurus', 'Aldebaran; Pleiades cluster', 'Both hemispheres', 'January evenings'],
    gemini: ['Gemini', 'Pollux and Castor', 'Both hemispheres', 'February evenings'],
    cygnus: ['Cygnus', 'Deneb; the Northern Cross', 'Northern', 'September evenings'],
    lyra: ['Lyra', 'Vega', 'Northern', 'August evenings'],
    aquila: ['Aquila', 'Altair', 'Both hemispheres', 'August evenings'],
    pegasus: ['Pegasus', 'Markab; the Great Square', 'Both hemispheres', 'October evenings'],
    andromeda: ['Andromeda', 'Alpheratz; Andromeda Galaxy (M31)', 'Northern', 'November evenings'],
  };
  def('Science', 'constellation', 'Constellation info (brightest stars, best month)', 'constellation <name>', ctx => {
    const c = CONSTELLATIONS[txt(ctx).toLowerCase()];
    if (!c) return usage(ctx, `constellation <${Object.keys(CONSTELLATIONS).join('|')}>`);
    return reply(ctx, box(`✨ ${c[0]}`, [`Notable stars: ${c[1]}`, `Hemisphere: ${c[2]}`, `Best seen: ${c[3]}`]));
  });
  def('Science', 'weightonplanet', 'Your weight on another planet', 'weightonplanet <planet> <kg on Earth>', ctx => {
    const p = PLANETS[(argsOf(ctx)[0] || '').toLowerCase()]; const kg = Number(argsOf(ctx)[1]);
    if (!p || !(kg > 0)) return usage(ctx, 'weightonplanet <planet> <kg>  e.g. weightonplanet mars 70');
    const there = kg * p[1] / 9.81;
    return reply(ctx, `🪐 ${f(kg)} kg on Earth would weigh like *${f(there, 1)} kg* on ${p[0]} (gravity ${p[1]} m/s² vs 9.81). Your mass stays ${f(kg)} kg.`);
  });
  def('Science', 'escapevelocity', 'Escape velocity of a planet', 'escapevelocity <planet>', ctx => {
    const p = PLANETS[txt(ctx).toLowerCase()];
    if (!p) return usage(ctx, 'escapevelocity <mercury|venus|earth|mars|jupiter|saturn|uranus|neptune|moon|pluto>');
    return reply(ctx, `🚀 Escape velocity from ${p[0]}: *${p[2]} km/s* (${fmtNum(Math.round(p[2] * 3600))} km/h) — the speed needed to leave without further thrust.`);
  });
  def('Science', 'lighttravel', 'Time light takes to travel a distance', 'lighttravel <distance> [km|au]', ctx => {
    const n = nums(ctx, 1); const unit = (argsOf(ctx)[1] || 'km').toLowerCase();
    if (!n || n[0] < 0 || !['km', 'au'].includes(unit)) return usage(ctx, 'lighttravel <distance> [km|au]  e.g. lighttravel 384400 km');
    const km = unit === 'au' ? n[0] * 149597870.7 : n[0];
    const sec = km / 299792.458;
    const human = sec < 120 ? `${f(sec)} seconds` : sec < 7200 ? `${f(sec / 60)} minutes` : sec < 172800 ? `${f(sec / 3600)} hours` : `${f(sec / 86400)} days`;
    return reply(ctx, `💡 Light crosses ${fmtNum(Math.round(km))} km in *${human}* (speed of light 299,792 km/s).`);
  });
  def('Science', 'densitycalc', 'Density from mass and volume', 'densitycalc <mass kg> <volume m³>', ctx => {
    const n = nums(ctx, 2); if (!n || n[1] <= 0 || n[0] < 0) return usage(ctx, 'densitycalc <mass kg> <volume m³>  e.g. densitycalc 1000 1');
    const d = n[0] / n[1];
    return reply(ctx, `🧪 Density = ${f(n[0])} ÷ ${f(n[1])} = *${f(d)} kg/m³* (${f(d / 1000, 3)} g/cm³; water is 1,000 kg/m³, so it would ${d < 1000 ? 'float' : d > 1000 ? 'sink' : 'be neutrally buoyant'} in water).`);
  });
  def('Science', 'forcecalc', 'Force from mass and acceleration (F = ma)', 'forcecalc <mass kg> <acceleration m/s²>', ctx => {
    const n = nums(ctx, 2); if (!n) return usage(ctx, 'forcecalc <mass kg> <acceleration m/s²>  e.g. forcecalc 70 9.81');
    return reply(ctx, `🧲 Force F = m × a = ${f(n[0])} × ${f(n[1])} = *${f(n[0] * n[1])} newtons* (weight of ${f(n[0] * n[1] / 9.81, 1)} kg on Earth).`);
  });
  def('Science', 'kineticenergy', 'Kinetic energy of a moving object', 'kineticenergy <mass kg> <speed m/s>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 0) return usage(ctx, 'kineticenergy <mass kg> <speed m/s>  e.g. kineticenergy 1000 20');
    const ke = 0.5 * n[0] * n[1] ** 2;
    return reply(ctx, `⚡ Kinetic energy = ½mv² = *${fmtNum(Math.round(ke))} joules* (${f(ke / 3600000, 4)} kWh). Speed was ${f(Math.abs(n[1]) * 3.6)} km/h.`);
  });
  def('Science', 'potentialenergy', 'Gravitational potential energy', 'potentialenergy <mass kg> <height m>', ctx => {
    const n = nums(ctx, 2); if (!n || n[0] < 0) return usage(ctx, 'potentialenergy <mass kg> <height m>  e.g. potentialenergy 70 10');
    return reply(ctx, `⚡ Potential energy = mgh = ${f(n[0])} × 9.81 × ${f(n[1])} = *${fmtNum(Math.round(n[0] * 9.81 * n[1]))} joules*.`);
  });
  def('Science', 'ohmlaw', 'Solve Ohm’s law — put ? for the unknown', 'ohmlaw <volts> <amps> <ohms>', ctx => {
    const a = argsOf(ctx).slice(0, 3);
    const vals = a.map(v => v === '?' ? null : Number(v));
    if (a.length < 3 || vals.filter(v => v === null).length !== 1 || vals.some(v => v !== null && !(v > 0)))
      return usage(ctx, 'ohmlaw <volts> <amps> <ohms> with ? for the unknown  e.g. ohmlaw 12 ? 6');
    const [v, i, r] = vals;
    if (v === null) return reply(ctx, `🔌 V = I × R = ${f(i)} × ${f(r)} = *${f(i * r)} volts*`);
    if (i === null) return reply(ctx, `🔌 I = V ÷ R = ${f(v)} ÷ ${f(r)} = *${f(v / r, 4)} amps*`);
    return reply(ctx, `🔌 R = V ÷ I = ${f(v)} ÷ ${f(i)} = *${f(v / i, 4)} ohms*`);
  });
  def('Science', 'wavelength', 'Wavelength and band of electromagnetic radiation', 'wavelength <frequency Hz>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'wavelength <frequency in Hz>  e.g. wavelength 100000000');
    const wl = 299792458 / n[0];
    const band = wl > 1 ? 'radio waves' : wl > 0.001 ? 'microwaves' : wl > 7e-7 ? 'infrared'
      : wl > 4e-7 ? 'visible light' : wl > 1e-8 ? 'ultraviolet' : wl > 1e-11 ? 'X-rays' : 'gamma rays';
    const human = wl >= 1 ? `${f(wl)} m` : wl >= 0.01 ? `${f(wl * 100)} cm` : wl >= 1e-6 ? `${f(wl * 1e6)} µm` : `${f(wl * 1e9)} nm`;
    return reply(ctx, `📡 Frequency ${fmtNum(n[0])} Hz → wavelength *${human}* (${band}).`);
  });
  def('Science', 'phcalc', 'pH from hydrogen-ion concentration', 'phcalc <concentration mol/L>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'phcalc <H+ concentration in mol/L>  e.g. phcalc 0.001');
    const ph = -Math.log10(n[0]);
    const kind = ph < 7 ? 'acidic' : ph > 7 ? 'alkaline (basic)' : 'neutral';
    return reply(ctx, `🧪 pH = −log₁₀(${n[0]}) = *${f(ph)}* — ${kind} (7 is neutral, like pure water).`);
  });
  def('Science', 'molarity', 'Molarity of a solution', 'molarity <moles> <volume litres>', ctx => {
    const n = nums(ctx, 2); if (!n || n[1] <= 0 || n[0] < 0) return usage(ctx, 'molarity <moles of solute> <volume in litres>  e.g. molarity 0.5 2');
    return reply(ctx, `🧪 Molarity = ${f(n[0])} mol ÷ ${f(n[1])} L = *${f(n[0] / n[1], 4)} mol/L (M)*.`);
  });
  def('Science', 'dilution', 'Dilution: volume needed (C₁V₁ = C₂V₂)', 'dilution <C1> <V1> <C2>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v <= 0)) return usage(ctx, 'dilution <stock concentration C1> <stock volume V1> <target concentration C2>  e.g. dilution 10 50 2');
    const v2 = n[0] * n[1] / n[2];
    return reply(ctx, box('🧪 Dilution', [`C₁V₁ = C₂V₂ → V₂ = ${f(n[0])} × ${f(n[1])} ÷ ${f(n[2])} = ${f(v2)}`,
      `Take ${f(n[1])} of stock and add solvent up to a final volume of ${f(v2)} (same units).`]));
  });
  def('Science', 'gaslaw', 'Ideal gas law — put ? for the unknown', 'gaslaw <P atm> <V L> <n mol> <T K>', ctx => {
    const a = argsOf(ctx).slice(0, 4);
    const vals = a.map(v => v === '?' ? null : Number(v));
    if (a.length < 4 || vals.filter(v => v === null).length !== 1 || vals.some(v => v !== null && !(v > 0)))
      return usage(ctx, 'gaslaw <pressure atm> <volume L> <moles> <temp K> with ? for the unknown  e.g. gaslaw 1 24.5 1 ?');
    const R = 0.082057, [p, v, n, t] = vals;
    if (p === null) return reply(ctx, `🎈 P = nRT/V = *${f(n * R * t / v, 4)} atm*`);
    if (v === null) return reply(ctx, `🎈 V = nRT/P = *${f(n * R * t / p, 4)} litres*`);
    if (n === null) return reply(ctx, `🎈 n = PV/RT = *${f(p * v / (R * t), 4)} moles*`);
    return reply(ctx, `🎈 T = PV/nR = *${f(p * v / (n * R), 1)} K* (${f(p * v / (n * R) - 273.15, 1)} °C)`);
  });
  def('Science', 'pendulumperiod', 'Period of a simple pendulum', 'pendulumperiod <length m>', ctx => {
    const n = nums(ctx, 1); if (!n || n[0] <= 0) return usage(ctx, 'pendulumperiod <length in metres>  e.g. pendulumperiod 1');
    const period = 2 * Math.PI * Math.sqrt(n[0] / 9.81);
    return reply(ctx, `🕰️ Pendulum ${f(n[0])} m long: period *${f(period)} seconds* per full swing (${f(60 / period, 1)} swings/minute).`);
  });
  def('Science', 'halflife', 'Radioactive decay remaining amount', 'halflife <initial> <half-life years> <years passed>', ctx => {
    const n = nums(ctx, 3); if (!n || n.some(v => v < 0) || n[1] === 0) return usage(ctx, 'halflife <initial amount> <half-life in years> <years passed>  e.g. halflife 100 5.27 10');
    const remaining = n[0] * 0.5 ** (n[2] / n[1]);
    return reply(ctx, box('☢️ Radioactive Decay', [`Start: ${fmtNum(n[0])} · half-life ${f(n[1])} years · after ${f(n[2])} years`,
      `Remaining: ${f(remaining, 4)} (${f(remaining / n[0] * 100, 2)}%)`, `Half-lives passed: ${f(n[2] / n[1])}`]));
  });
  def('Science', 'dnacomplement', 'Complementary DNA strand and GC content', 'dnacomplement <sequence>', ctx => {
    const seq = txt(ctx).toUpperCase().replace(/\s+/g, '');
    if (!/^[ACGT]+$/.test(seq)) return usage(ctx, 'dnacomplement <DNA sequence A/C/G/T>  e.g. dnacomplement ATGCGT');
    const comp = { A: 'T', T: 'A', C: 'G', G: 'C' };
    const gc = [...seq].filter(c => c === 'G' || c === 'C').length / seq.length * 100;
    return reply(ctx, box('🧬 DNA Complement', [`5'–${seq}–3'`, `3'–${[...seq].map(c => comp[c]).join('')}–5'`,
      `Length: ${seq.length} bases · GC content: ${f(gc, 1)}%`]));
  });

  // ================= GEOGRAPHY =================
  // REST Countries v3.1 is deprecated (success:false) and v5 needs an API key;
  // the open world-countries dataset has the same shape. Fetched once via
  // h.fetchJson and cached as a promise; cleared on failure so retry works.
  const loadCountries = () => {
    if (!countriesCache) {
      countriesCache = fetchJson('https://unpkg.com/world-countries@5.0.0/countries.json')
        .then(d => { if (!Array.isArray(d) || !d.length) throw new Error('empty dataset'); return d; })
        .catch(e => { countriesCache = null; throw e; });
    }
    return countriesCache;
  };
  const countryLookup = (ctx, label, format) => {
    if (needText(ctx, `${label} <country>`)) return;
    // Same pattern as apiReply (api() catches fetch errors and replies
    // gracefully; a falsy format result fails cleanly), but the source is
    // the cached dataset and format may be async for extra lookups.
    return api(ctx, label, async () => {
      const all = await loadCountries();
      const q = txt(ctx).toLowerCase();
      const namesOf = c => [c.name?.common, c.name?.official, ...(c.altSpellings || [])]
        .filter(Boolean).map(s => String(s).toLowerCase());
      const c = all.find(x => namesOf(x).includes(q))
        || all.find(x => namesOf(x).some(n => n.includes(q)));
      if (!c) return fail(ctx, `Country not found: "${txt(ctx)}". Check the spelling and try again.`);
      const out = await format(c);
      if (!out) return fail(ctx, `No results found for ${label}.`);
      return reply(ctx, out);
    });
  };
  def('Geography', 'capitalof', 'Capital city of a country', 'capitalof <country>', ctx =>
    countryLookup(ctx, 'capitalof', c => c.capital?.length
      ? `🏛️ Capital of ${c.name.common}: *${c.capital.join(', ')}*` : null));
  def('Geography', 'flagof', 'Flag emoji of a country or code', 'flagof <country|code>', ctx => {
    const q = txt(ctx);
    if (/^[a-z]{2}$/i.test(q)) {
      const flag = [...q.toUpperCase()].map(ch => String.fromCodePoint(0x1F1E6 + ch.charCodeAt(0) - 65)).join('');
      return reply(ctx, `${flag} Flag of country code ${q.toUpperCase()}`);
    }
    return countryLookup(ctx, 'flagof', c => {
      if (!c.cca2) return null;
      const flag = [...c.cca2].map(ch => String.fromCodePoint(0x1F1E6 + ch.charCodeAt(0) - 65)).join('');
      return `${flag} Flag of ${c.name.common} (${c.cca2})`;
    });
  });
  def('Geography', 'countrypopulation', 'Population and area of a country', 'countrypopulation <country>', ctx =>
    countryLookup(ctx, 'countrypopulation', async c => {
      // Dataset has no population; World Bank gives the latest total + year.
      let population = null, year = null;
      try {
        const wb = await fetchJson(`https://api.worldbank.org/v2/country/${c.cca3}/indicator/SP.POP.TOTL?format=json&per_page=5`);
        const latest = (wb?.[1] || []).find(r => r?.value != null);
        if (latest) { population = Number(latest.value); year = latest.date; }
      } catch { /* still show area below, with population unavailable */ }
      return box(`👥 ${c.name.common}`, [
        population ? `Population: ${fmtNum(population)}${year ? ` (${year})` : ''}` : 'Population: unavailable right now',
        `Area: ${c.area ? `${fmtNum(c.area)} km²` : '—'}`,
        ...(population && c.area ? [`Density: ${f(population / c.area, 1)} people/km²`] : [])]);
    }));
  def('Geography', 'countrylanguage', 'Official languages of a country', 'countrylanguage <country>', ctx =>
    countryLookup(ctx, 'countrylanguage', c => {
      const langs = Object.values(c.languages || {});
      return langs.length ? `🗣️ Languages of ${c.name.common}: *${langs.join(', ')}*` : null;
    }));
  def('Geography', 'callingcode', 'International calling code of a country', 'callingcode <country>', ctx =>
    countryLookup(ctx, 'callingcode', c => {
      if (!c.idd?.root) return null;
      const suffixes = c.idd.suffixes || [];
      const code = suffixes.length === 1 ? c.idd.root + suffixes[0] : c.idd.root;
      return `📞 Calling code for ${c.name.common}: *${code}*${suffixes.length > 1 ? ` (+ area codes)` : ''}`;
    }));
  def('Geography', 'continentof', 'Continent and region of a country', 'continentof <country>', ctx =>
    countryLookup(ctx, 'continentof', c => `🌍 ${c.name.common} is in *${c.region}*${c.subregion ? ` (${c.subregion})` : ''}.`));
  def('Geography', 'countryborders', 'Countries bordering a country', 'countryborders <country>', ctx =>
    countryLookup(ctx, 'countryborders', c => c.borders?.length
      ? box(`🗺️ Borders of ${c.name.common}`, [`${c.borders.length} neighbouring countries (codes):`, c.borders.join(', ')])
      : `🗺️ ${c.name.common} has no land borders (island nation).`));
  def('Geography', 'timezoneof', 'Timezones used in a country', 'timezoneof <country>', ctx =>
    countryLookup(ctx, 'timezoneof', async c => {
      // Dataset has no timezones; Open-Meteo resolves one from the lat/lng.
      const [lat, lon] = c.latlng || [];
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
      let d;
      try {
        d = await fetchJson(`https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&timezone=auto&forecast_days=1`);
      } catch { return null; }
      if (!d?.timezone) return null;
      const off = Number(d.utc_offset_seconds);
      const offset = Number.isFinite(off)
        ? `UTC${off < 0 ? '-' : '+'}${String(Math.floor(Math.abs(off) / 3600)).padStart(2, '0')}:${String(Math.floor(Math.abs(off) % 3600 / 60)).padStart(2, '0')}`
        : null;
      return box(`🕐 Timezone — ${c.name.common}`, [
        `Main timezone: ${d.timezone}`,
        ...(offset ? [`UTC offset: ${offset}`] : [])]);
    }));
  def('Geography', 'largestcountries', 'Largest countries by area', 'largestcountries', ctx => reply(ctx, box('🌍 Largest Countries (area)', [
    '1. Russia — 17,098,242 km²', '2. Canada — 9,984,670 km²', '3. China — 9,596,961 km²',
    '4. United States — 9,833,517 km²*', '5. Brazil — 8,514,877 km²', '6. Australia — 7,692,024 km²',
    '7. India — 3,287,263 km²', '8. Argentina — 2,780,400 km²', '9. Kazakhstan — 2,724,900 km²',
    '10. Algeria — 2,381,741 km²', '*US/China order depends on how territories and lakes are counted.'])));
  def('Geography', 'longestrivers', 'Longest rivers in the world', 'longestrivers', ctx => reply(ctx, box('🏞️ Longest Rivers', [
    '1. Nile — ≈6,650 km', '2. Amazon — ≈6,575 km', '3. Yangtze — ≈6,300 km',
    '4. Mississippi–Missouri — ≈6,275 km', '5. Yenisei — ≈5,539 km', '6. Yellow River — ≈5,464 km',
    '7. Ob–Irtysh — ≈5,410 km', '8. Paraná — ≈4,880 km', '9. Congo — ≈4,700 km', '10. Amur — ≈4,444 km',
    'Lengths are estimates; sources differ by measurement method.'])));
  def('Geography', 'tallestmountains', 'Tallest mountains on Earth', 'tallestmountains', ctx => reply(ctx, box('🏔️ Tallest Mountains', [
    '1. Mount Everest — 8,848.86 m (Nepal/China)', '2. K2 — 8,611 m (Pakistan/China)',
    '3. Kangchenjunga — 8,586 m (Nepal/India)', '4. Lhotse — 8,516 m (Nepal/China)',
    '5. Makalu — 8,485 m (Nepal/China)', '6. Cho Oyu — 8,188 m (Nepal/China)',
    '7. Dhaulagiri — 8,167 m (Nepal)', '8. Manaslu — 8,163 m (Nepal)',
    '9. Nanga Parbat — 8,126 m (Pakistan)', '10. Annapurna I — 8,091 m (Nepal)',
    'Africa’s highest: Mount Kilimanjaro, Tanzania — 5,895 m 🇹🇿'])));
  def('Geography', 'deepestoceans', 'Deepest point of each ocean', 'deepestoceans', ctx => reply(ctx, box('🌊 Deepest Ocean Points', [
    'Pacific — Mariana Trench (Challenger Deep): ≈10,935 m',
    'Atlantic — Puerto Rico Trench: ≈8,376 m',
    'Southern — South Sandwich Trench: ≈7,235 m',
    'Indian — Java (Sunda) Trench: ≈7,187 m',
    'Arctic — Molloy Deep: ≈5,551 m'])));
  const haversineKm = (lat1, lon1, lat2, lon2) => {
    const rad = d => d * Math.PI / 180;
    const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lon2 - lon1) / 2) ** 2;
    return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };
  const validCoords = (ctx, n, count) => n && n.length >= count &&
    n.every((v, i) => i % 2 === 0 ? Math.abs(v) <= 90 : Math.abs(v) <= 180);
  def('Geography', 'distancecoords', 'Distance between two coordinates', 'distancecoords <lat1> <lon1> <lat2> <lon2>', ctx => {
    const n = nums(ctx, 4);
    if (!validCoords(ctx, n, 4)) return usage(ctx, 'distancecoords <lat1> <lon1> <lat2> <lon2>  e.g. distancecoords -6.79 39.28 -3.39 36.68');
    const km = haversineKm(n[0], n[1], n[2], n[3]);
    return reply(ctx, `📍 Straight-line distance: *${f(km, 1)} km* (${f(km * 0.621, 1)} miles).`);
  });
  def('Geography', 'bearingcoords', 'Compass bearing from one coordinate to another', 'bearingcoords <lat1> <lon1> <lat2> <lon2>', ctx => {
    const n = nums(ctx, 4);
    if (!validCoords(ctx, n, 4)) return usage(ctx, 'bearingcoords <lat1> <lon1> <lat2> <lon2>  e.g. bearingcoords -6.79 39.28 -3.39 36.68');
    const rad = d => d * Math.PI / 180;
    const y = Math.sin(rad(n[3] - n[1])) * Math.cos(rad(n[2]));
    const x = Math.cos(rad(n[0])) * Math.sin(rad(n[2])) - Math.sin(rad(n[0])) * Math.cos(rad(n[2])) * Math.cos(rad(n[3] - n[1]));
    const bearing = (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
    const dirs = ['North', 'North-East', 'East', 'South-East', 'South', 'South-West', 'West', 'North-West'];
    return reply(ctx, `🧭 Initial bearing: *${f(bearing, 1)}°* (${dirs[Math.round(bearing / 45) % 8]}), distance ${f(haversineKm(n[0], n[1], n[2], n[3]), 1)} km.`);
  });
  def('Geography', 'antipode', 'Opposite point on Earth (antipode)', 'antipode <lat> <lon>', ctx => {
    const n = nums(ctx, 2);
    if (!validCoords(ctx, n, 2)) return usage(ctx, 'antipode <lat> <lon>  e.g. antipode -6.79 39.28');
    const lon = n[1] > 0 ? n[1] - 180 : n[1] + 180;
    return reply(ctx, box('🌍 Antipode', [`From: ${f(n[0], 4)}, ${f(n[1], 4)}`,
      `Opposite side of Earth: ${f(-n[0], 4)}, ${f(lon, 4)}`,
      `Map: https://www.google.com/maps?q=${-n[0]},${lon}`]));
  });
  def('Geography', 'dmsconvert', 'Decimal degrees to degrees/minutes/seconds', 'dmsconvert <decimal degrees> [lat|lon]', ctx => {
    const n = nums(ctx, 1); const kind = (argsOf(ctx)[1] || '').toLowerCase();
    if (!n || Math.abs(n[0]) > 180) return usage(ctx, 'dmsconvert <decimal degrees> [lat|lon]  e.g. dmsconvert -6.7924 lat');
    const abs = Math.abs(n[0]), deg = Math.floor(abs), mins = Math.floor((abs - deg) * 60), secs = ((abs - deg) * 60 - mins) * 60;
    const hemi = kind === 'lat' ? (n[0] < 0 ? 'S' : 'N') : kind === 'lon' ? (n[0] < 0 ? 'W' : 'E') : (n[0] < 0 ? '−' : '');
    return reply(ctx, `📐 ${n[0]}° = *${deg}° ${mins}′ ${f(secs)}″ ${hemi}*`);
  });
  def('Geography', 'maplink', 'Google Maps link for a place', 'maplink <place>', ctx => {
    if (needText(ctx, 'maplink <place>  e.g. maplink Mount Kilimanjaro')) return;
    return reply(ctx, `🗺️ ${txt(ctx)}\nhttps://www.google.com/maps/search/?api=1&query=${enc(txt(ctx))}`);
  });
  const tzOffsetMinutes = (tz, date) => {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour12: false, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(date).reduce((o, p) => ({ ...o, [p.type]: p.value }), {});
    const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour % 24, +parts.minute, +parts.second);
    return Math.round((asUtc - date.getTime()) / 60000);
  };
  def('Geography', 'timeconvert', 'Convert a time between timezones', 'timeconvert <HH:MM> <from TZ> <to TZ>', ctx => {
    const a = argsOf(ctx);
    const m = /^(\d{1,2}):(\d{2})$/.exec(a[0] || '');
    if (!m || !a[1] || !a[2]) return usage(ctx, 'timeconvert <HH:MM> <from timezone> <to timezone>  e.g. timeconvert 15:00 Africa/Dar_es_Salaam Europe/London');
    try {
      const now = new Date();
      const todayParts = new Intl.DateTimeFormat('en-CA', { timeZone: a[1], year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
      const [y, mo, d] = todayParts.split('-').map(Number);
      let utc = Date.UTC(y, mo - 1, d, +m[1], +m[2]) - tzOffsetMinutes(a[1], now) * 60000;
      utc = Date.UTC(y, mo - 1, d, +m[1], +m[2]) - tzOffsetMinutes(a[1], new Date(utc)) * 60000;
      const fmtTz = tz => new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(utc));
      return reply(ctx, box('🕐 Time Convert', [`${a[0]} in ${a[1]}`, `= ${fmtTz(a[2])} in ${a[2]}`]));
    } catch { return fail(ctx, 'Unknown timezone. Use IANA names like Africa/Dar_es_Salaam, Europe/London, America/New_York.'); }
  });
  def('Geography', 'utcoffset', 'Current UTC offset of a timezone', 'utcoffset <timezone>', ctx => {
    const tz = txt(ctx);
    if (!tz) return usage(ctx, 'utcoffset <IANA timezone>  e.g. utcoffset Africa/Dar_es_Salaam');
    try {
      const mins = tzOffsetMinutes(tz, new Date());
      const sign = mins < 0 ? '−' : '+', abs = Math.abs(mins);
      const now = new Intl.DateTimeFormat('en-GB', { timeZone: tz, weekday: 'long', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date());
      return reply(ctx, `🕐 ${tz}: *UTC${sign}${String(Math.floor(abs / 60)).padStart(2, '0')}:${String(abs % 60).padStart(2, '0')}* (now ${now}; offset can change with daylight saving).`);
    } catch { return fail(ctx, 'Unknown timezone. Use IANA names like Africa/Dar_es_Salaam or Asia/Dubai.'); }
  });
  def('Geography', 'hemisphere', 'Hemispheres and climate zone of coordinates', 'hemisphere <lat> <lon>', ctx => {
    const n = nums(ctx, 2);
    if (!validCoords(ctx, n, 2)) return usage(ctx, 'hemisphere <lat> <lon>  e.g. hemisphere -6.79 39.28');
    const zone = Math.abs(n[0]) <= 23.44 ? 'Tropics' : Math.abs(n[0]) <= 66.56 ? 'Temperate zone' : 'Polar zone';
    return reply(ctx, box('🌍 Hemisphere', [`Coordinates: ${f(n[0], 4)}, ${f(n[1], 4)}`,
      `${n[0] >= 0 ? 'Northern' : 'Southern'} Hemisphere · ${n[1] >= 0 ? 'Eastern' : 'Western'} Hemisphere`,
      `Climate zone: ${zone}`]));
  });
  def('Geography', 'equatordistance', 'Distance from a latitude to the equator', 'equatordistance <lat>', ctx => {
    const n = nums(ctx, 1);
    if (!n || Math.abs(n[0]) > 90) return usage(ctx, 'equatordistance <latitude>  e.g. equatordistance -6.79');
    return reply(ctx, `🌍 Latitude ${f(n[0], 4)}° is about *${f(Math.abs(n[0]) * 110.574, 1)} km* ${n[0] === 0 ? 'on the equator' : n[0] > 0 ? 'north of the equator' : 'south of the equator'}.`);
  });
  def('Geography', 'geohash', 'Encode coordinates as a geohash', 'geohash <lat> <lon> [precision]', ctx => {
    const n = nums(ctx, 2); const precision = clamp(Math.floor(Number(argsOf(ctx)[2]) || 8), 1, 12);
    if (!validCoords(ctx, n, 2)) return usage(ctx, 'geohash <lat> <lon> [precision 1–12]  e.g. geohash -6.79 39.28');
    const base32 = '0123456789bcdefghjkmnpqrstuvwxyz';
    let latRange = [-90, 90], lonRange = [-180, 180], hash = '', bits = 0, ch = 0, even = true;
    while (hash.length < precision) {
      if (even) { const mid = (lonRange[0] + lonRange[1]) / 2; if (n[1] >= mid) { ch = ch * 2 + 1; lonRange[0] = mid; } else { ch *= 2; lonRange[1] = mid; } }
      else { const mid = (latRange[0] + latRange[1]) / 2; if (n[0] >= mid) { ch = ch * 2 + 1; latRange[0] = mid; } else { ch *= 2; latRange[1] = mid; } }
      even = !even;
      if (++bits === 5) { hash += base32[ch]; bits = 0; ch = 0; }
    }
    return reply(ctx, `📍 Geohash for (${f(n[0], 5)}, ${f(n[1], 5)}): *${hash}*`);
  });
  const COUNTRY_QUIZ = [
    ['What is the capital of Kenya?', 'Nairobi'],
    ['What is the capital of Japan?', 'Tokyo'],
    ['Which is the largest country in Africa by area?', 'Algeria'],
    ['Mount Kilimanjaro is in which country?', 'Tanzania'],
    ['What is the capital of Australia?', 'Canberra'],
    ['Which river flows through Egypt?', 'The Nile'],
    ['What is the smallest country in the world?', 'Vatican City'],
    ['Which desert is the largest hot desert on Earth?', 'The Sahara'],
    ['What is the capital of Canada?', 'Ottawa'],
    ['Which country has the largest population?', 'India'],
    ['The Great Wall is in which country?', 'China'],
    ['What is the capital of Brazil?', 'Brasília'],
  ];
  def('Geography', 'countryquiz', 'A geography quiz question', 'countryquiz', ctx => {
    const [q, a] = pick(COUNTRY_QUIZ);
    return reply(ctx, `🌍 *Geography Quiz*\n\n${q}\n\nThink first…\nAnswer: ||${a}||`);
  });
  def('Geography', 'populationdensity', 'Population density from population and area', 'populationdensity <population> <area km²>', ctx => {
    const n = nums(ctx, 2); if (!n || n[1] <= 0 || n[0] < 0) return usage(ctx, 'populationdensity <population> <area km²>  e.g. populationdensity 67000000 947303');
    return reply(ctx, `👥 Density = ${fmtNum(n[0])} ÷ ${fmtNum(n[1])} km² = *${f(n[0] / n[1], 1)} people per km²*.`);
  });
}
