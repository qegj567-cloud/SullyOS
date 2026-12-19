// A translucent chat may expose the launcher wallpaper. Keep that blurred
// layer at its resting size while the IME covers its bottom. The shell already
// clips it. The message viewport and the composer still resize normally.
export function watchChatWallpaper(layer: HTMLElement) {
    const shell = layer.parentElement;
    if (!shell || typeof ResizeObserver === 'undefined') return;
    let width = 0, height = 0;
    const observer = new ResizeObserver(([box]) => {
        const next = box.contentRect;
        if (!next.width || !next.height) return;
        if (next.width === width && next.height < height &&
            document.activeElement?.closest('.sully-chat-inputbar') && shell.contains(document.activeElement)) return;
        width = next.width;
        if (next.height === height) return;
        height = next.height;
        layer.style.minHeight = height + 'px';
    });
    observer.observe(shell);
    return () => {
        observer.disconnect();
        layer.style.removeProperty('min-height');
    };
}
