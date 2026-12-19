import React, {useEffect, useMemo, useRef} from 'react';
import {acquireChatCssImage} from './chatMedia';
import {applyCssImageUrls, resolveCssImageUrls} from '../../utils/cssImageAssets';
import {resolveAcidOrbitCss} from '../../utils/acidOrbitCompatibility';
import {resolveChatInputCss} from '../../utils/chatInputCssCompatibility';

// A global and a character stylesheet can both use the same design grid.
// Resize the viewport as usual, but don't shrink the header, bubbles, shadows
// and input artwork just because the soft keyboard took part of the screen.
const haloStages = new WeakMap<HTMLElement, { count: number; observer: ResizeObserver }>();
function watchHaloStage(stage: HTMLElement) {
    let entry = haloStages.get(stage);
    if (!entry) {
        let width = 0, height = 0;
        const observer = new ResizeObserver(([box]) => {
            const next = box.contentRect;
            if (!next.width || !next.height) return;
            // Always adapt to rotation, split widths and very short windows.
            // The input must still leave room for the latest message.
            if (next.width === width && next.height < height && next.height >= 400 &&
                stage.contains(document.activeElement) && document.activeElement?.closest('.sully-chat-inputbar')) return;
            width = next.width;
            if (height === next.height) return;
            height = next.height;
            stage.style.setProperty('--sully-halo-height', height + 'px');
        });
        entry = { count: 0, observer };
        haloStages.set(stage, entry);
        observer.observe(stage);
    }
    entry.count++;
    const active = entry;
    return () => {
        if (--active.count) return;
        active.observer.disconnect();
        haloStages.delete(stage);
        stage.style.removeProperty('--sully-halo-height');
    };
}

/** Keep saved CSS and font rules stable while local images finish loading. */
export default React.memo(function BlobRefStyle({css, hasInlineVoice = false}: {css: string; hasInlineVoice?: boolean}) {
    const styleRef = useRef<HTMLStyleElement>(null);
    const displayCss = useMemo(() => resolveChatInputCss(resolveAcidOrbitCss(css), hasInlineVoice), [css, hasInlineVoice]);
    const usesHaloHeight = useMemo(() => displayCss.includes('var(--sully-halo-height,'), [displayCss]);
    useEffect(() => {
        const stage = styleRef.current?.parentElement;
        if (usesHaloHeight && stage?.classList.contains('sully-chat-root') && typeof ResizeObserver !== 'undefined') {
            return watchHaloStage(stage);
        }
    }, [usesHaloHeight]);
    useEffect(() => {
        if (!css.includes('blobref:')) return;
        let alive = true; let dispose: (() => void) | undefined;
        const paper = css.includes('--halo-');
        void resolveCssImageUrls(css, true, key => acquireChatCssImage(key, paper)).then(result => {
            if (!alive) {result.dispose(); return;}
            dispose = result.dispose;
            try {
                if (styleRef.current?.sheet) applyCssImageUrls(styleRef.current.sheet, result.replacements);
            } catch { /* A stylesheet may have been detached during navigation. */ }
        }).catch(() => { /* Ordinary layout CSS remains usable if the asset store is unavailable. */ });
        return () => {alive = false; dispose?.();};
    }, [css, displayCss]);
    return <style ref={styleRef}>{displayCss}</style>;
});
