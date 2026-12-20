/** Telegram-style markup for admin broadcasts: the raw admin text is escaped
 *  first (nothing can inject HTML), then the familiar Telegram markers are
 *  converted to safe HTML entities:
 *  *bold* / **bold** · _italic_ · __underline__ · ~~strike~~ · ||spoiler||
 *  `mono` · [text](https://link) */

export function telegramMarkupToHtml(raw: string): string {
  let t = raw.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  // links first — the url must not be touched by the other markers
  t = t.replace(/\[([^\]\n]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2">$1</a>');
  // double markers before single ones
  t = t.replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>');
  t = t.replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
  t = t.replace(/__([^_\n]+)__/g, '<u>$1</u>');
  t = t.replace(/_([^_\n]+)_/g, '<i>$1</i>');
  t = t.replace(/~~([^~\n]+)~~/g, '<s>$1</s>');
  t = t.replace(/\|\|([^|\n]+)\|\|/g, '<tg-spoiler>$1</tg-spoiler>');
  t = t.replace(/`([^`\n]+)`/g, '<code>$1</code>');
  return t;
}
