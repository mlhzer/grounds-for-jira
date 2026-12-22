/**
 * Turns a loaded PDF into plain text, page by page. Works in the browser and in Node.
 * Lines end with \n, paragraphs with a blank line, and wide gaps inside a line (table cells) become a tab.
 */

/** Stored text is limited by its size in bytes, because one storage entry holds at most 240 KiB. */
export const MAX_BYTES = 200000;
export const bytesOf = (value) => new TextEncoder().encode(JSON.stringify(value)).length;

export async function pagesFromPdf(pdf) {
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n += 1) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    pages.push({ page: n, text: textFromItems(items) });
  }
  return pages;
}

/** The font and size used for most of the text. Short lines that differ from it are headings. */
function mainStyle(items) {
  const n = new Map();
  for (const it of items) if (it.str?.trim()) { const k = `${it.fontName}|${Math.round(Math.abs(it.transform[3]) * 2) / 2}`; n.set(k, (n.get(k) || 0) + it.str.length); }
  return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] || '';
}

/** Headings start with the control character U+0001, which is never shown or quoted. */
export function textFromItems(items) {
  const main = mainStyle(items);
  const raw = lineText(items, main);
  return raw.split('\n').map((l) => (l.includes('\u0002') || !l.trim() || l.length > 80 ? l.replace(/[\u0002\u0003]/g, '') : `\u0001${l.replace(/\u0003/g, '')}`)).join('\n');
}

function lineText(items, main) {
  let text = '';
  let last = null;
  for (const it of items) {
    if (typeof it.str !== 'string') continue;
    if (!it.str.trim()) { if (last && it.str) last.space = true; continue; }
    const x = it.transform[4];
    const y = it.transform[5];
    const h = Math.abs(it.transform[3]) || it.height || 10;
    if (last) {
      const size = Math.max(h, last.h);
      const drop = Math.abs(y - last.y);
      if (drop > size * 0.5) text += drop > size * 1.9 ? '\n\n' : '\n';
      else if (x - last.end > size * 1.8) text += '\t';
      else if (last.space || x - last.end > size * 0.15) text += ' ';
    }
    const plain = `${it.fontName}|${Math.round(h * 2) / 2}` === main;
    text += (plain ? '\u0002' : '\u0003') + it.str;
    last = { y, h, end: x + (it.width || 0), space: /\s$/.test(it.str) };
  }
  return text;
}
