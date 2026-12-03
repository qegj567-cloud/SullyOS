export interface CompanionSubtitle {
  text: string;
  translation?: string;
  /** UTF-16 offset into the cleaned text that is actually spoken. */
  start: number;
}

const segmenter = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter(undefined, { granularity: 'sentence' }) : undefined;
const sentences = (text: string) => segmenter
  ? Array.from(segmenter.segment(text), part => part.segment)
  : text.match(/[^。！？.!?\n]+[。！？.!?\n]*|[。！？.!?\n]+/gu) ?? [];

// About two lines on a narrow phone. Prefer punctuation and spaces over a hard wrap.
function pieces(sentence: string) {
  const parts: Array<{ text: string; start: number }> = [];
  let start = 0;
  while (start < sentence.length) {
    let end = start, width = 0, boundary = start;
    for (const char of sentence.slice(start)) {
      const units = /[\u0000-\u02ff]/u.test(char) ? 0.55 : 1;
      if (width + units > 24 && !/[，。！？、；：,.!?:;”’」』）]/u.test(char)) break;
      width += units; end += char.length;
      if (width >= 10 && /[\s，、；：,:;]/u.test(char)) boundary = end;
    }
    if (end < sentence.length && boundary > start) end = boundary;
    const text = sentence.slice(start, end).trim();
    if (text) parts.push({ text, start });
    start = end;
  }
  return parts;
}

function pairSentences(source: string[], target: string[]) {
  if (!source.length) return [{ source, target }];
  if (source.length === target.length) return source.map((s, i) => ({ source: [s], target: [target[i]] }));
  const reverse = source.length > target.length;
  const anchors = reverse ? target : source, candidates = reverse ? source : target;
  const length = (lines: string[]) => lines.join('').length;
  const ratio = length(candidates) / length(anchors);
  let consumed = 0, expected = 0, cursor = 0;
  return anchors.map((anchor, i) => {
    // A translation may split one sentence into two. Match contiguous groups by
    // relative length, keeping at least one sentence for each remaining anchor.
    expected += anchor.length * ratio;
    const start = cursor, limit = candidates.length - (anchors.length - i - 1);
    consumed += candidates[cursor++].length;
    while (cursor < limit && (i === anchors.length - 1 || consumed + candidates[cursor].length / 2 < expected)) {
      consumed += candidates[cursor++].length;
    }
    const group = candidates.slice(start, cursor);
    // 不用后行断言：旧版 iOS Safari 解析到就报语法错误。标点留在前一段。
    const clauses = (anchor.match(/[^，,；;]*[，,；;]|[^，,；;]+/gu) ?? []).filter(Boolean);
    const short = clauses.length === group.length ? clauses : [anchor];
    return reverse ? { source: group, target: short } : { source: short, target: group };
  });
}

export function companionSubtitles(original: string, translation?: string): CompanionSubtitle[] {
  const source = sentences(original.trim());
  const spoken = translation?.trim();
  if (!spoken || spoken === original.trim()) {
    let offset = 0;
    return source.flatMap(sentence => {
      const pages = pieces(sentence).map(part => ({ ...part, start: offset + part.start }));
      offset += sentence.length;
      return pages;
    });
  }
  const target = sentences(spoken);
  // Pair equal sentence counts directly. A translator may merge or split sentences.
  // In that case preserve both texts in order, using the spoken track as the clock.
  const groups = pairSentences(source, target);
  const pages: CompanionSubtitle[] = [];
  let offset = 0;
  for (const group of groups) {
    const chinese = group.source.flatMap(pieces);
    let groupLength = 0;
    const foreign = group.target.flatMap(sentence => {
      const parts = pieces(sentence).map(part => ({ ...part, start: groupLength + part.start }));
      groupLength += sentence.length;
      return parts;
    });
    const count = Math.max(chinese.length, foreign.length);
    for (let i = 0; i < count && foreign.length; i++) {
      const part = i * foreign.length / count, index = Math.floor(part);
      const start = foreign[index].start, end = foreign[index + 1]?.start ?? groupLength;
      pages.push({ text: chinese[Math.floor((i + 0.5) * chinese.length / count)]?.text ?? '',
        translation: foreign[index].text, start: offset + start + Math.floor((part - index) * (end - start)) });
    }
    offset += groupLength;
  }
  return pages;
}

/** Subtitle-only progress. It never becomes a heard/archived prefix. */
export class CompanionSubtitleClock {
  private lineId?: number;
  private offset = 0;
  private listeners = new Set<() => void>();
  update = (lineId: number, offset: number) => {
    if (this.lineId === lineId && this.offset === offset) return;
    this.lineId = lineId; this.offset = offset;
    this.listeners.forEach(notify => notify());
  };
  subscribe = (notify: () => void) => {
    this.listeners.add(notify);
    return () => { this.listeners.delete(notify); };
  };
  page(lineId: number, pages: CompanionSubtitle[]) {
    if (lineId !== this.lineId) return -1;
    let i = 0;
    while (i + 1 < pages.length && pages[i + 1].start <= this.offset) i++;
    return i;
  }
}
