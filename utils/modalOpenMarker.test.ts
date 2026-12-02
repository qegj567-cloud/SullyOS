// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { MODAL_OPEN_ATTR, markModalOpen } from './modalOpenMarker';

const marked = () => document.documentElement.hasAttribute(MODAL_OPEN_ATTR);

describe('markModalOpen', () => {
    it('keeps the marker until every stacked modal is released', () => {
        const first = markModalOpen();
        const second = markModalOpen();
        expect(marked()).toBe(true);
        first();
        expect(marked()).toBe(true);
        second();
        expect(marked()).toBe(false);
    });

    it('ignores repeated release of the same modal', () => {
        const first = markModalOpen();
        const second = markModalOpen();
        first();
        first();
        expect(marked()).toBe(true);
        second();
        expect(marked()).toBe(false);
    });
});
