// Older Android WebViews expose aborted before they support throwIfAborted or reason.
export function throwIfAborted(signal?: AbortSignal): void {
    if (!signal?.aborted) return;
    throw signal.reason === undefined ? new DOMException('操作已取消', 'AbortError') : signal.reason;
}
