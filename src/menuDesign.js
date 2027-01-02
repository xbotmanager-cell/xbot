// XBOT menu — ONE design only (owner-approved exact style).
// Every line is a WhatsApp quote line ("> ..."), titles/labels use
// mathematical monospace letters (𝙸𝙽𝙵𝙾 𝙱𝙾𝚃, 𝙾𝚆𝙽𝙴𝚁, ...), and the
// box symbols are exactly:
//   > ╭┈〔 *𝙸𝙽𝙵𝙾 𝙱𝙾𝚃* 〕
//   > ┆𖤍╭────↯
//   > ┃𖤍│➣ *𝙾𝚆𝙽𝙴𝚁:* 𝙼𝙸𝙲𝙺𝙽𝙴𝙻𝙻𝙰
//   > ┆𖤍╰────↯
//   > ╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩
// Command names stay plain ASCII (.generalmenu) so users can type/copy
// them exactly as shown.

// A-Z -> 𝙰-𝚉 (U+1D670..), a-z -> 𝚊-𝚣 (U+1D68A..). Digits, spaces,
// punctuation and emoji pass through unchanged (as in the approved menu).
export const mono = text => String(text ?? '').replace(/[A-Za-z]/g, c => {
  const code = c.charCodeAt(0);
  return String.fromCodePoint(code >= 97 ? 0x1d68a + code - 97 : 0x1d670 + code - 65);
});

// rows: array of strings; '' renders a blank row inside the box.
// A row starting with '→' renders as the MAIN HUB row (two spaces, no ➣),
// exactly like the approved menu.
export function menuBox(title, rows) {
  return [
    `╭┈〔 *${mono(title)}* 〕`,
    '┆𖤍╭────↯',
    ...rows.map(r => {
      if (!r) return '┃𖤍│';
      if (r.startsWith('→')) return `┃𖤍│  ${r}`;
      return `┃𖤍│➣ ${r}`;
    }),
    '┆𖤍╰────↯',
    '╰┄┄┄┄┄┄┄┄┄┄┄┄┄〩',
  ].map(line => `> ${line}`).join('\n');
}

// Label row: *𝙾𝚆𝙽𝙴𝚁:* value. UPTIME keeps the approved small-caps
// label (ᴜᴘᴛɪᴍᴇ) from the reference menu.
export const menuRow = (label, value) =>
  `*${label === 'UPTIME' ? 'ᴜᴘᴛɪᴍᴇ' : mono(label)}:* ${value}`;
