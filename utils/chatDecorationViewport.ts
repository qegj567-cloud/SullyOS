// Test once per stylesheet change. A static theme needs no row subscriptions.
export function hasDecorationMotion(...styles: Array<string | null | undefined>) {
    // Snow Knit explicitly disables animations. Do not watch every row for
    // a reset, but keep watching if the author adds even one animation.
    return styles.some(css => css && /\banimation(?:-name)?\s*:(?!\s*none\s*(?:!important\s*)?[;}])/i.test(css));
}

/**
 * Pause distant decorations without clipping or changing the message layout.
 * Defer starting CSS animations until a row first approaches the viewport.
 * Subsequent visits resume the existing animations at their paused position.
 */
export function watchChatDecorations(element: HTMLElement) {
    if (typeof IntersectionObserver === 'undefined' || typeof MutationObserver === 'undefined') return;
    const rows = new Map<HTMLElement, HTMLElement>();
    const seen = new WeakSet<Element>();
    // Avoid recalculating the style of the whole thread when scrolling.
    // Touch only the nearby rows, once on a scroll burst and once at rest.
    const near = new Set<Element>();
    let timer: number | undefined;
    let scrolling = false;
    const resume = () => {
        timer = undefined;
        if (!scrolling) return;
        scrolling = false;
        near.forEach(row => row.removeAttribute('data-chat-scrolling'));
    };
    const onScroll = () => {
        // An isolated jump (opening a thread or appending a message) is free.
        if (timer !== undefined) {
            window.clearTimeout(timer);
            if (!scrolling) {
                scrolling = true;
                near.forEach(row => row.setAttribute('data-chat-scrolling', ''));
            }
        }
        timer = window.setTimeout(resume, 150);
    };
    const visibility = new IntersectionObserver(entries => {
        for (const {target, isIntersecting} of entries) {
            if (!element.contains(target)) continue;
            if (isIntersecting) {
                seen.add(target);
                near.add(target);
                if (scrolling) target.setAttribute('data-chat-scrolling', '');
                target.removeAttribute('data-chat-distant');
            } else if (seen.has(target)) {
                near.delete(target);
                target.removeAttribute('data-chat-scrolling');
                target.setAttribute('data-chat-distant', 'paused');
            }
        }
    }, { root: element, rootMargin: '480px 0px' });

    // Track only the actual message rows. Never hide the rest of a preview,
    // a nested transcript, controls, module cards or the search highlight.
    const attach = (child: Node) => {
        if (!(child instanceof HTMLElement) || rows.has(child)) return;
        const row = child.matches('.sully-chat-message') ? child :
            child.id.startsWith('chat-msg-') ? child.querySelector<HTMLElement>(':scope > .sully-chat-message') : null;
        if (!row || row.matches('.sully-chat-message-module')) return;
        rows.set(child, row);
        row.setAttribute('data-chat-distant', seen.has(row) ? 'paused' : 'waiting');
        visibility.observe(row);
    };
    const detach = (child: Node) => {
        if (!(child instanceof HTMLElement)) return;
        const row = rows.get(child);
        if (!row) return;
        visibility.unobserve(row);
        near.delete(row);
        row.removeAttribute('data-chat-scrolling');
        row.removeAttribute('data-chat-distant');
        rows.delete(child);
    };
    const handleRows = (records: MutationRecord[]) => {
        for (const record of records) {
            record.removedNodes.forEach(detach);
            record.addedNodes.forEach(attach);
        }
    };
    const changes = new MutationObserver(handleRows);
    element.addEventListener('scroll', onScroll, { passive: true });
    changes.observe(element, { childList: true });
    Array.from(element.children).forEach(attach);
    const disconnect = () => {
        element.removeEventListener('scroll', onScroll);
        window.clearTimeout(timer);
        resume();
        near.clear();
        changes.disconnect();
        visibility.disconnect();
        rows.forEach(row => row.removeAttribute('data-chat-distant'));
        rows.clear();
    };
    return { disconnect, flush: () => handleRows(changes.takeRecords()) };
}
