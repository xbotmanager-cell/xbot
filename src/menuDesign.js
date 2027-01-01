// Menu box designs. Design 1 is the default (owner-approved style);
// designs 2 and 3 use thick two-line borders. Chosen per session with
// .menudesign 1|2|3 (session_settings[sessionId].menu_design), so one
// user's design never changes another user's menu.

export const normalizeMenuDesign = value => {
  const n = Number(value);
  return [1, 2, 3].includes(n) ? n : 1;
};

// rows: array of strings; '' renders a blank row inside the box.
export function menuBox(design, title, rows) {
  const d = normalizeMenuDesign(design);
  if (d === 2) {
    // Thick double-line border.
    return [
      `╔══〔 *${title}* 〕══╗`,
      ...rows.map(r => (r ? `║◆ ${r}` : '║')),
      '╚══════════════════╝',
    ].join('\n');
  }
  if (d === 3) {
    // Heavy thick border with an inner second line.
    return [
      `┏┳━━〔 *${title}* 〕━━┳┓`,
      ...rows.map(r => (r ? `┃┃ ✦ ${r}` : '┃┃')),
      '┗┻━━━━━━━━━━━━━━━━┻┛',
    ].join('\n');
  }
  // Design 1 (default): exact approved symbols.
  return [
    `╭┈〔 *${title}* 〕`,
    '┆𖤍╭────↯',
    ...rows.map(r => (r ? `┃𖤍│➣ ${r}` : '┃𖤍│')),
    '┆𖤍╰────↯',
    '╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩',
  ].join('\n');
}

export const menuRow = (design, label, value) => {
  const d = normalizeMenuDesign(design);
  if (d === 1) return `*${label}:* ${value}`;
  if (d === 2) return `*${label}* ┃ ${value}`;
  return `*${label}* ━ ${value}`;
};
