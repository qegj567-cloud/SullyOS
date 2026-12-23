/**
 * 外来的美化 CSS 存进本机之前的唯一关口：范围不符就拒绝，含 @import 先问用户。规则见 importedCssCheck.ts，取舍见 docs/beauty-share.md「导入时的检查」。
 * 抛错表示这次导入到此为止，调用方在写入任何内容之前调用。新增导入入口时也要接这里；编辑器里自己写的、已经在本机的不经过。
 */
import type { DecorationPreset } from './chatDecoration';
import { trackBeautyImportRejected, trackBeautyRemoteStyle } from './beautyAnalytics';
import { decorationCategories } from './beautyCategories';
import { workshopBlock } from './decorationWorkshop';
import { importedCssName, inspectImportedCss, type ImportedCssCategory } from './importedCssCheck';

export interface ImportedCss { category: ImportedCssCategory; css: unknown; also?: ImportedCssCategory }

/** 用户在询问框里点了取消。界面按普通提示展示，不当成出错。 */
export class BeautyImportCancelledError extends Error {
    constructor() { super('已取消导入'); this.name = 'AbortError'; }
}
/** 样式没通过检查。提示里可能带作品的选择器，各入口只提示用户，不写进日志；原因已在这里记过。 */
export class BeautyImportRejectedError extends Error {
    constructor(message: string) { super(message); this.name = 'BeautyImportRejectedError'; }
}

/** 逐段检查，不合格抛错；全部合格后若含 @import 只问一次。 */
export async function confirmImportedCss(items: readonly ImportedCss[], confirmText = '允许并导入'): Promise<void> {
    const hosts = new Set<string>();
    for (const { category, css, also } of items) {
        if (css === undefined || css === null) continue;
        // 不是字符串也要拒绝：React 会把数组拼成文本渲染进 <style>
        const { problem, importHosts } = typeof css === 'string' ? inspectImportedCss(css, category, also)
            : { problem: { reason: `此${importedCssName(category)}样式的格式有误，无法导入`, selector: undefined }, importHosts: [] };
        if (problem) {
            trackBeautyImportRejected(category);
            // 选择器属于作品内容，只给用户看，不进日志。组件样式的报错里直接写着选择器
            console.warn(`[美化导入] ${category === 'widgets' ? '组件样式未通过校验' : problem.reason}`);
            throw new BeautyImportRejectedError(problem.selector ? `${problem.reason}：${problem.selector}` : problem.reason);
        }
        importHosts.forEach(host => hosts.add(host));
    }
    if (!hosts.size) return;
    const { confirmOutsideReact } = await import('../components/os/confirmOutsideReact');
    const allowed = await confirmOutsideReact({
        title: '此作品会加载外部样式',
        // 网站可能很多，说明放在前面，小屏上不滚动也能看到
        message: `外部样式由以下网站提供，导入后内容仍可能变化。\n\n${[...hosts].join('\n')}`,
        confirmText,
        variant: 'warning',
        // 交换日记编辑器的层级是最大值，同层级时后挂上的在上面
    }, 2147483647);
    trackBeautyRemoteStyle(allowed);
    if (!allowed) throw new BeautyImportCancelledError();
}

/** 聊天装扮、见面、剧情、日程、日记、协同工作的作品包。 */
function decorationCss(preset: DecorationPreset): ImportedCss[] {
    const { parts } = preset;
    const items = (['bubbles', 'psyche', 'profile', 'schedule', 'journal', 'date', 'story', 'collaboration'] as const)
        .map((category): ImportedCss => ({ category, css: parts[category]?.customCss }));
    if (parts.css === undefined) return items;
    items.push({ category: 'whitebox', css: parts.css });
    // 只有头像框或聊天背景、没有白框的作品，按各自的范围检查。每一段合格，拼起来仍可能多出规则（前一段留下没闭合的 url(），整段再查一遍
    if (!decorationCategories(preset).includes('whitebox')) {
        const css = parts.css;
        const [first, second] = (['avatar', 'background'] as const).filter(category => workshopBlock(category).test(css));
        for (const category of [first, second]) if (category) for (const match of css.matchAll(workshopBlock(category))) items.push({ category, css: match[1] });
        if (first) items.push({ category: first, also: second, css });
    }
    return items;
}
export const confirmImportedDecorations = (presets: readonly DecorationPreset[], confirmText?: string) => confirmImportedCss(presets.flatMap(decorationCss), confirmText);

/** 外观预设。系统样式有自己的校验，挂到页面前必过，不合格不生效，这里不重复。 */
export const confirmImportedAppearance = ({ theme = {}, chatThemes }: { theme?: Record<string, any>; chatThemes?: unknown }) => confirmImportedCss([
    { category: 'whitebox', css: theme.chatChromeCustomCss },
    { category: 'whitebox', css: theme.chatWhiteboxBackground?.css },
    { category: 'profile', css: theme.chatProfileAppearance?.customCss },
    { category: 'psyche', css: theme.chatPsyche?.customCss },
    { category: 'schedule', css: theme.scheduleCardAppearance?.customCss },
    { category: 'journal', css: theme.journalAppearance?.customCss },
    { category: 'story', css: theme.storyAppearance?.customCss },
    { category: 'widgets', css: theme.launcherWidgetCss },
    ...(Array.isArray(chatThemes) ? chatThemes.map((bubble): ImportedCss => ({ category: 'bubbles', css: bubble?.customCss })) : []),
]);
