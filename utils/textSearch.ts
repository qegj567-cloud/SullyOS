/**
 * 全站列表搜索共用的匹配规则：忽略大小写、认全角半角、去首尾空格，
 * 空格隔开的多个词都要命中，每个词按连续子串。见 docs/ui-conventions.md「搜索」。
 */
export const normalizeSearchText = (value: string): string => value.normalize('NFKC').toLocaleLowerCase().trim();

export const searchTerms = (query: string): string[] => normalizeSearchText(query).split(/\s+/).filter(Boolean);

/** 空关键词视为命中。 */
export function matchesSearch(text: string, query: string): boolean {
  const haystack = normalizeSearchText(text);
  return searchTerms(query).every(term => haystack.includes(term));
}

/**
 * 模糊匹配：词里的每个字按顺序出现就算，中间可以隔开别的字。返回各字的位置，凑不齐时只有前面对上的几个。
 * 先往后找到最早凑齐的地方，再从那里往回收，让标出的字尽量挨在一起。
 */
export function fuzzyHits(haystack: string, term: string): number[] {
  const hits: number[] = [];
  let from = 0;
  for (const char of term) {
    const at = haystack.indexOf(char, from);
    if (at < 0) return hits;
    hits.push(at);
    from = at + char.length;
  }
  const chars = [...term];
  for (let i = chars.length - 2; i >= 0; i--) hits[i] = haystack.lastIndexOf(chars[i], hits[i + 1] - chars[i].length);
  return hits;
}

export const matchesFuzzy = (haystack: string, term: string): boolean => fuzzyHits(haystack, term).length === [...term].length;
