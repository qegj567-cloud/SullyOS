import { fuzzyHits, matchesSearch, normalizeSearchText, searchTerms } from './textSearch';

export interface SearchSegment { text: string; hit: boolean }

/** 按 matchesSearch 的规则找出命中的位置，切成命中与未命中相间的几段。fuzzy 时没有连续命中的词，逐字标出。 */
export function highlightSegments(text: string, query: string, fuzzy = false): SearchSegment[] {
  const terms = searchTerms(query);
  if (!text || !terms.length) return text ? [{ text, hit: false }] : [];
  // 规范化后长度可能变（㎏ → kg），逐字记下每个规范化字符来自原文哪一段，不能拿规范化后的下标直接切原文
  let folded = '';
  const starts: number[] = [];
  const ends: number[] = [];
  let at = 0;
  for (const char of text) {
    const normalized = char >= '一' && char <= '鿿' ? char : char.normalize('NFKC').toLocaleLowerCase();
    for (let i = 0; i < normalized.length; i++) { starts.push(at); ends.push(at + char.length); }
    folded += normalized;
    at += char.length;
  }
  const marked = new Uint8Array(text.length);
  for (const term of terms) {
    if (fuzzy && !folded.includes(term)) for (const hit of fuzzyHits(folded, term)) marked.fill(1, starts[hit], ends[hit]);
    for (let found = folded.indexOf(term); found >= 0; found = folded.indexOf(term, found + term.length)) {
      marked.fill(1, starts[found], ends[found + term.length - 1]);
    }
  }
  const segments: SearchSegment[] = [];
  for (let from = 0, i = 1; i <= text.length; i++) {
    if (i < text.length && marked[i] === marked[from]) continue;
    segments.push({ text: text.slice(from, i), hit: marked[from] === 1 });
    from = i;
  }
  return segments;
}

/** 取第一处命中附近的一段。命中处前面只留几个字，列表里限两行时也看得到。 */
export function searchSnippet(text: string, query: string, before = 12, length = 80, fuzzy = false): SearchSegment[] {
  const flat = text.replace(/\s+/g, ' ').trim();
  const segments = highlightSegments(flat, query, fuzzy);
  const hitAt = segments[0]?.hit ? 0 : segments[1]?.hit ? segments[0].text.length : 0;
  let skip = hitAt > before ? hitAt - before : 0;
  let room = length;
  const cut: SearchSegment[] = [];
  for (const segment of segments) {
    const part = segment.text.slice(skip, skip + room);
    skip = Math.max(0, skip - segment.text.length);
    room -= part.length;
    if (part) cut.push({ text: part, hit: segment.hit });
  }
  if (hitAt > before) cut.unshift({ text: '…', hit: false });
  if (room <= 0 && flat.length > (hitAt > before ? hitAt - before : 0) + length) cut.push({ text: '…', hit: false });
  return cut;
}

/** 一条记录由多段组成（一通电话的每句话、一篇日记的两页）时，挑出最该展示的那段；都没命中返回 -1。 */
export function findHitLine(lines: string[], query: string): number {
  const whole = lines.findIndex(line => matchesSearch(line, query));
  if (whole >= 0) return whole;
  const terms = searchTerms(query);
  return lines.findIndex(line => {
    const text = normalizeSearchText(line);
    return terms.some(term => text.includes(term));
  });
}
