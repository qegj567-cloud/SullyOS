/**
 * 外来的美化 CSS 存进本机之前的唯一关口：范围不符就拒绝，含 @import 先问用户。规则见 importedCssCheck.ts，取舍见 docs/beauty-share.md「导入时的检查」。
 * 抛错表示这次导入到此为止，调用方在写入任何内容之前调用。新增导入入口时也要接这里；编辑器里自己写的、已经在本机的不经过。
 * 投稿和导出在送出之前用同一份规则查一遍（checkSharedBeauty / checkSharedCss），否则对方无法导入而作者不知情。
 */
import type { DecorationPreset } from './chatDecoration';
import { trackBeautyImportRejected, trackBeautyRemoteStyle } from './beautyAnalytics';
import { decorationCategories } from './beautyCategories';
import { workshopBlock } from './decorationWorkshop';
import { importedCssName, importedCssProblemText, inspectImportedCss, type ImportedCssCategory } from './importedCssCheck';

export interface ImportedCss { category: ImportedCssCategory; css: unknown; also?: ImportedCssCategory }

/** 用户在询问框里点了取消。界面按普通提示展示，不当成出错。 */
export class BeautyImportCancelledError extends Error {
    constructor() { super('已取消导入'); this.name = 'AbortError'; }
}
/** 样式没通过检查。提示里可能带作品的选择器，各入口只提示用户，不写进日志；原因已在这里记过。 */
export class BeautyImportRejectedError extends Error {
    constructor(message: string) { super(message); this.name = 'BeautyImportRejectedError'; }
}

/** 逐段检查，不弹窗、不计数。导入和分享共用，作者能分享出去的，对方就能导入。 */
function inspectAll(items: readonly ImportedCss[], tag: string): { rejected: { category: ImportedCssCategory; message: string } | null; hosts: string[] } {
    const hosts = new Set<string>();
    for (const { category, css, also } of items) {
        if (css === undefined || css === null) continue;
        // 不是字符串也要拒绝：React 会把数组拼成文本渲染进 <style>
        const { problem, importHosts } = typeof css === 'string' ? inspectImportedCss(css, category, also)
            : { problem: { reason: `此${importedCssName(category)}样式的格式有误，无法导入` }, importHosts: [] };
        if (problem) {
            // 选择器属于作品内容，只给用户看，不进日志。组件样式的报错里直接写着选择器
            console.warn(`[${tag}] ${category === 'widgets' ? '组件样式未通过校验' : problem.reason}`);
            return { rejected: { category, message: importedCssProblemText(problem) }, hosts: [] };
        }
        importHosts.forEach(host => hosts.add(host));
    }
    return { rejected: null, hosts: [...hosts] };
}

/** 逐段检查，不合格抛错；全部合格后若含 @import 只问一次。 */
export async function confirmImportedCss(items: readonly ImportedCss[], confirmText = '允许并导入'): Promise<void> {
    const { rejected, hosts } = inspectAll(items, '美化导入');
    if (rejected) {
        trackBeautyImportRejected(rejected.category);
        throw new BeautyImportRejectedError(rejected.message);
    }
    if (!hosts.length) return;
    const { confirmOutsideReact } = await import('../components/os/confirmOutsideReact');
    const allowed = await confirmOutsideReact({
        title: '此作品会加载外部样式',
        // 网站可能很多，说明放在前面，小屏上不滚动也能看到
        message: `外部样式由以下网站提供，导入后内容仍可能变化。\n\n${hosts.join('\n')}`,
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
const appearanceCss = ({ theme = {}, chatThemes }: { theme?: Record<string, any>; chatThemes?: unknown }): ImportedCss[] => [
    { category: 'whitebox', css: theme.chatChromeCustomCss },
    { category: 'whitebox', css: theme.chatWhiteboxBackground?.css },
    { category: 'profile', css: theme.chatProfileAppearance?.customCss },
    { category: 'psyche', css: theme.chatPsyche?.customCss },
    { category: 'schedule', css: theme.scheduleCardAppearance?.customCss },
    { category: 'journal', css: theme.journalAppearance?.customCss },
    { category: 'story', css: theme.storyAppearance?.customCss },
    { category: 'widgets', css: theme.launcherWidgetCss },
    ...(Array.isArray(chatThemes) ? chatThemes.map((bubble): ImportedCss => ({ category: 'bubbles', css: bubble?.customCss })) : []),
];
export const confirmImportedAppearance = (preset: Parameters<typeof appearanceCss>[0]) => confirmImportedCss(appearanceCss(preset));

/** 分享之前的检查：对方会被拒绝导入时抛错；含 @import 不拦，返回附在分享结果后面的提示，没有则为空串。不计入导入的统计。 */
export function checkSharedCss(items: readonly ImportedCss[]): string {
    const { rejected, hosts } = inspectAll(items, '美化分享');
    if (rejected) throw new Error(`他人将无法导入此作品，请修改后再分享。${rejected.message}`);
    return hosts.length ? `作品包含外部样式，他人导入时将询问是否允许加载，来源：${hosts.join('、')}。` : '';
}
/** 投稿和导出用的整份作品，聊天装扮、App 美化和外观预设都可以。传勾选之后、实际送出的那一份。 */
export const checkSharedBeauty = (pack: any): string => checkSharedCss(pack.type === 'sully_appearance_preset' ? appearanceCss(pack) : decorationCss(pack));
