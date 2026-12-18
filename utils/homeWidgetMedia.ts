import type { LauncherWidgetInstance, OSTheme } from '../types';

/** 老备份带整份主题。特殊皮肤在媒体包里只需要可补图的实例 id 和图片。 */
export function homeWidgetMediaOnly<T extends Partial<OSTheme>>(source: T): T {
    const next = { ...source };
    delete next.homeShortcuts;
    delete next.homeWidgetPage;
    const images: Record<string, LauncherWidgetInstance> = {};
    for (const [id, instance] of Object.entries(source.homeWidgetPage?.launcherWidgetInstances ?? {})) {
        if (!/^widget:(photo|anniversary)(?:#[a-zA-Z0-9_-]+)?$/.test(id)) continue;
        const image = instance?.config?.image;
        if (typeof image === 'string' && image && !image.startsWith('blob:')) images[id] = { config: { image } };
    }
    if (Object.keys(images).length) next.homeWidgetPage = { launcherWidgetInstances: images };
    return next;
}

/** 媒体补图不回滚本机的快捷入口、横竖屏布局和实例配置，也不复活已删除的组件。 */
export function mergeHomeWidgetMedia<T extends Partial<OSTheme>>(source: T, local: Partial<OSTheme>): T {
    const next = homeWidgetMediaOnly(source);
    const incoming = next.homeWidgetPage?.launcherWidgetInstances;
    delete next.homeWidgetPage;
    if (local.homeShortcuts) next.homeShortcuts = local.homeShortcuts;
    if (!local.homeWidgetPage) return next;
    next.homeWidgetPage = local.homeWidgetPage;
    const current = local.homeWidgetPage.launcherWidgetInstances;
    if (!incoming || !current) return next;
    const instances = { ...current };
    for (const [id, item] of Object.entries(incoming)) {
        const existing = current[id];
        if (!existing || typeof existing !== 'object' || Array.isArray(existing)) continue;
        instances[id] = { ...existing, config: { ...existing.config, ...item.config } };
    }
    next.homeWidgetPage = { ...local.homeWidgetPage, launcherWidgetInstances: instances };
    return next;
}
