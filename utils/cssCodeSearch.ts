export interface CssCodeMatch {
    start: number;
    end: number;
    /** 1-based line number in the displayed text. */
    line: number;
    /** 1-based column number within the line. */
    column: number;
}

export interface CssCodeSearchResult {
    matches: CssCodeMatch[];
    truncated: boolean;
}

export interface CssMatchSnippet {
    line: number;
    before: string;
    hit: string;
    after: string;
}

export const DEFAULT_CSS_SEARCH_LIMIT = 2000;

function escapeRegExp(source: string): string {
    return source.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Case-insensitive substring search in CSS code with 1-based line/column coordinates.
 * Caps result count so single-character queries (like "." or ":") stay instantaneous on large files.
 */
export function searchCssCode(
    text: string,
    query: string,
    limit: number = DEFAULT_CSS_SEARCH_LIMIT,
): CssCodeSearchResult {
    if (!query || !text) return { matches: [], truncated: false };
    const safeLimit = Math.max(1, limit);
    const matches: CssCodeMatch[] = [];
    let truncated = false;

    let line = 1;
    let lineStart = 0;
    let scanPos = 0;
    const advanceTo = (target: number) => {
        for (let i = scanPos; i < target; i++) {
            if (text.charCodeAt(i) === 10) {
                line += 1;
                lineStart = i + 1;
            }
        }
        scanPos = target;
    };

    const lowerText = text.toLowerCase();
    const lowerQuery = query.toLowerCase();

    if (lowerText.length === text.length && lowerQuery.length === query.length) {
        let pos = 0;
        const step = lowerQuery.length;
        while (pos <= lowerText.length - step) {
            const idx = lowerText.indexOf(lowerQuery, pos);
            if (idx === -1) break;
            if (matches.length >= safeLimit) {
                truncated = true;
                break;
            }
            advanceTo(idx);
            matches.push({
                start: idx,
                end: idx + step,
                line,
                column: idx - lineStart + 1,
            });
            pos = idx + step;
        }
        return { matches, truncated };
    }

    // Fallback when locale/Unicode case folding changes string length (e.g. U+0130).
    const regex = new RegExp(escapeRegExp(query), 'gi');
    let m: RegExpExecArray | null;
    while ((m = regex.exec(text)) !== null) {
        if (m[0].length === 0) {
            regex.lastIndex += 1;
            continue;
        }
        if (matches.length >= safeLimit) {
            truncated = true;
            break;
        }
        const idx = m.index;
        advanceTo(idx);
        matches.push({
            start: idx,
            end: idx + m[0].length,
            line,
            column: idx - lineStart + 1,
        });
    }
    return { matches, truncated };
}

export function findCssMatches(text: string, query: string, limit?: number): CssCodeMatch[] {
    return searchCssCode(text, query, limit).matches;
}

export function stepCssMatchIndex(total: number, current: number, delta: 1 | -1): number {
    if (total <= 0) return -1;
    if (current < 0 || current >= total) return delta > 0 ? 0 : total - 1;
    return ((current + delta) % total + total) % total;
}

export function findMatchIndexFromCursor(
    matches: readonly CssCodeMatch[],
    cursorOffset: number,
    direction: 1 | -1 = 1,
): number {
    if (matches.length === 0) return -1;
    if (direction === 1) {
        const idx = matches.findIndex(m => m.start >= cursorOffset);
        return idx === -1 ? 0 : idx;
    }
    for (let i = matches.length - 1; i >= 0; i--) {
        if (matches[i].start < cursorOffset) return i;
    }
    return matches.length - 1;
}

export function countCssLines(text: string): number {
    if (!text) return 0;
    let lines = 1;
    for (let i = 0; i < text.length; i++) {
        if (text.charCodeAt(i) === 10) lines += 1;
    }
    return lines;
}

export function getLineAtOffset(text: string, offset: number): number {
    if (!text) return 1;
    const clamped = Math.max(0, Math.min(offset, text.length));
    let line = 1;
    for (let i = 0; i < clamped; i++) {
        if (text.charCodeAt(i) === 10) line += 1;
    }
    return line;
}

export function extractMatchSnippet(
    text: string,
    match: CssCodeMatch,
    maxRadius = 26,
): CssMatchSnippet {
    const prevNl = text.lastIndexOf('\n', Math.max(0, match.start - 1));
    const lineStart = prevNl === -1 ? 0 : prevNl + 1;
    const nextNl = text.indexOf('\n', match.end);
    const lineEnd = nextNl === -1 ? text.length : nextNl;

    const rawBefore = text.slice(lineStart, match.start).replace(/^\s+/, '');
    const hit = text.slice(match.start, Math.min(match.end, lineEnd)).replace(/\r/g, '');
    const rawAfter = text.slice(Math.min(match.end, lineEnd), lineEnd).replace(/\r/g, '').trimEnd();

    const before = rawBefore.length > maxRadius ? '…' + rawBefore.slice(rawBefore.length - maxRadius) : rawBefore;
    const after = rawAfter.length > maxRadius ? rawAfter.slice(0, maxRadius) + '…' : rawAfter;

    return { line: match.line, before, hit, after };
}

export function computeTextareaScrollTop(
    text: string,
    offset: number,
    lineHeightPx: number,
    clientHeightPx: number,
    paddingTopPx = 0,
): number {
    const lineIndex = getLineAtOffset(text, offset) - 1;
    const safeLineHeight = lineHeightPx > 0 ? lineHeightPx : 22;
    const safeClientHeight = clientHeightPx > 0 ? clientHeightPx : 0;
    return Math.max(0, Math.round(paddingTopPx + lineIndex * safeLineHeight - safeClientHeight / 3));
}
