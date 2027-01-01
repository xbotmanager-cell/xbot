// XBOT live games catalog — playable inside WhatsApp via webview pages
// hosted by the bot server at /games/<slug>, plus in-chat button fallback
// for Tic Tac Toe. Clean, no hardcoded domain: settings decide the base.
export const GAMES = [
  { slug: 'ttt', command: 'ttt', name: 'Tic Tac Toe', icon: '❌', tag: 'Vs bot · buttons in chat too' },
  { slug: 'chess', command: 'chess', name: 'Chess', icon: '♟️', tag: 'Full board vs bot' },
  { slug: 'connect4', command: 'connect4', name: 'Connect Four', icon: '🔴', tag: 'Drop · connect 4' },
  { slug: '2048', command: '2048', name: '2048', icon: '🧩', tag: 'Swipe · merge tiles' },
  { slug: 'snake', command: 'snake', name: 'Snake', icon: '🐍', tag: 'Eat · grow · survive' },
  { slug: 'memory', command: 'memory', name: 'Memory', icon: '🧠', tag: 'Match all pairs' },
  { slug: 'mines', command: 'mines', name: 'Mines', icon: '💣', tag: 'Find gems, dodge mines' },
  { slug: 'slots', command: 'slots', name: 'Slots', icon: '🎰', tag: 'Spin · jackpot' },
  { slug: 'roulette', command: 'roulette', name: 'Roulette', icon: '🎡', tag: 'Red, black or number' },
  { slug: 'blackjack', command: 'blackjack', name: 'Blackjack', icon: '🃏', tag: 'Beat the dealer to 21' },
];
export const gameBySlug = slug => GAMES.find(g => g.slug === String(slug || '').toLowerCase()) || null;

// Base URL for game pages: explicit setting wins, else https://<site_domain>.
export function gamesBaseUrl(settings = {}) {
  const raw = settings.games_base_url || settings.gamesBaseUrl || settings.site_url || settings.siteUrl || '';
  if (raw) return String(raw).replace(/\/$/, '');
  const domain = settings.site_domain || settings.siteDomain || 'xbot.lupinverse.site';
  return `https://${String(domain).replace(/^https?:\/\//, '').replace(/\/$/, '')}`;
}
export const gameUrl = (settings, slug) => `${gamesBaseUrl(settings)}/games/${slug}`;
export const gamesHubUrl = settings => `${gamesBaseUrl(settings)}/games`;

// ---- Tic Tac Toe logic (shared by in-chat buttons + tests) ----
export const TTT_LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
export function tttWinner(board) {
  for (const [a, b, c] of TTT_LINES) if (board[a] && board[a] === board[b] && board[a] === board[c]) return board[a];
  return board.every(Boolean) ? 'draw' : null;
}
// Bot move: win > block > center > corner > any free cell.
export function tttBotMove(board) {
  const free = board.map((c, i) => (c ? null : i)).filter(i => i !== null);
  if (!free.length) return -1;
  const wins = mark => free.find(i => { const b = [...board]; b[i] = mark; return tttWinner(b) === mark; });
  return wins('O') ?? wins('X') ?? (free.includes(4) ? 4 : undefined)
    ?? [0, 2, 6, 8].find(i => free.includes(i)) ?? free[0];
}
export const tttDraw = board => [0, 3, 6].map(i =>
  board.slice(i, i + 3).map((c, j) => c === 'X' ? '❌' : c === 'O' ? '⭕' : `${i + j + 1}️⃣`).join(' ')).join('\n');
