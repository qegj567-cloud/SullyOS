import { describe, expect, it } from 'vitest';
import {
    computeTextareaScrollTop,
    countCssLines,
    extractMatchSnippet,
    findMatchIndexFromCursor,
    getLineAtOffset,
    searchCssCode,
    stepCssMatchIndex,
} from './cssCodeSearch';

describe('cssCodeSearch', () => {
    const sample = [
        '.sully-chat-header {',
        '  background: #fff;',
        '}',
        '.sully-chat-timestamp {',
        '  display: none !important;',
        '}',
        '.sully-chat-message-avatar {',
        '  /* timestamp hint */',
        '  opacity: 0.9;',
        '}',
    ].join('\n');

    it('finds case-insensitive matches with accurate 1-based line and column numbers', () => {
        const { matches } = searchCssCode(sample, 'TIMESTAMP');
        expect(matches).toHaveLength(2);
        expect(matches[0]).toMatchObject({ line: 4, column: 13 });
        expect(sample.slice(matches[0].start, matches[0].end)).toBe('timestamp');
        expect(matches[1]).toMatchObject({ line: 8, column: 6 });
        expect(sample.slice(matches[1].start, matches[1].end)).toBe('timestamp');
    });

    it('returns empty for empty query or empty text and does not strip meaningful spaces', () => {
        expect(searchCssCode(sample, '').matches).toEqual([]);
        expect(searchCssCode('', 'chat').matches).toEqual([]);
        const { matches: spaced } = searchCssCode(sample, ': none');
        expect(spaced).toHaveLength(1);
        expect(spaced[0].line).toBe(5);
    });

    it('uses non-overlapping stepping and respects truncation limits', () => {
        const repeated = 'aaaa';
        expect(searchCssCode(repeated, 'aa').matches.map(m => [m.start, m.end])).toEqual([
            [0, 2],
            [2, 4],
        ]);

        const many = Array.from({ length: 20 }, (_, i) => `.rule-${i} { color: red; }`).join('\n');
        const limited = searchCssCode(many, 'color', 5);
        expect(limited.matches).toHaveLength(5);
        expect(limited.truncated).toBe(true);
        expect(limited.matches[4].line).toBe(5);
    });

    it('handles Unicode characters whose lowercase length differs from original', () => {
        const text = '/* \u0130stanbul */\n.target { color: red; }';
        const { matches } = searchCssCode(text, 'target');
        expect(matches).toHaveLength(1);
        expect(text.slice(matches[0].start, matches[0].end)).toBe('target');
        expect(matches[0].line).toBe(2);
    });

    it('wraps match stepping forwards and backwards', () => {
        expect(stepCssMatchIndex(0, -1, 1)).toBe(-1);
        expect(stepCssMatchIndex(3, -1, 1)).toBe(0);
        expect(stepCssMatchIndex(3, -1, -1)).toBe(2);
        expect(stepCssMatchIndex(3, 0, 1)).toBe(1);
        expect(stepCssMatchIndex(3, 2, 1)).toBe(0);
        expect(stepCssMatchIndex(3, 0, -1)).toBe(2);
    });

    it('picks the nearest match relative to the current cursor offset', () => {
        const { matches } = searchCssCode(sample, 'sully-chat');
        expect(matches).toHaveLength(3);
        expect(findMatchIndexFromCursor(matches, 0, 1)).toBe(0);
        expect(findMatchIndexFromCursor(matches, matches[0].start + 1, 1)).toBe(1);
        expect(findMatchIndexFromCursor(matches, matches[2].start + 5, 1)).toBe(0);
        expect(findMatchIndexFromCursor(matches, matches[2].start, -1)).toBe(1);
        expect(findMatchIndexFromCursor(matches, 0, -1)).toBe(2);
        expect(findMatchIndexFromCursor([], 10, 1)).toBe(-1);
    });

    it('extracts trimmed single-line snippets around matches', () => {
        const { matches } = searchCssCode(sample, 'timestamp');
        const snippet = extractMatchSnippet(sample, matches[0]);
        expect(snippet).toEqual({
            line: 4,
            before: '.sully-chat-',
            hit: 'timestamp',
            after: ' {',
        });

        const longLine = `${'a'.repeat(50)}target${'b'.repeat(50)}`;
        const longMatch = searchCssCode(longLine, 'target').matches[0];
        const trimmed = extractMatchSnippet(longLine, longMatch, 10);
        expect(trimmed.before).toBe(`…${'a'.repeat(10)}`);
        expect(trimmed.hit).toBe('target');
        expect(trimmed.after).toBe(`${'b'.repeat(10)}…`);
    });

    it('counts lines and computes textarea scroll offsets cleanly', () => {
        expect(countCssLines('')).toBe(0);
        expect(countCssLines('one')).toBe(1);
        expect(countCssLines('a\nb\nc')).toBe(3);
        expect(getLineAtOffset('a\nb\nc', 4)).toBe(3);
        expect(computeTextareaScrollTop('a\nb\nc', 0, 20, 300, 12)).toBe(0);
        const twentyLines = Array.from({ length: 30 }, (_, i) => `line-${i}`).join('\n');
        const offsetLine21 = twentyLines.indexOf('line-20');
        // lineIndex=20, 20*24 + 12 - 300/3 = 492 - 100 = 392
        expect(computeTextareaScrollTop(twentyLines, offsetLine21, 24, 300, 12)).toBe(392);
    });
});
