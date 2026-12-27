import { validateScopedCss } from './scopedCss';
import { cssRuleSelectors, splitCssSelectors } from './cssRuleSelectors';

export const MEETING_CSS_SCOPE = /^\.meeting-reading\b/;
export const MEETING_CSS_HINT = '.meeting-reading 及其子元素';
export const MEETING_CSS_PROMPT = `为 SullyOS 见面／剧情阅读界面制作 CSS。每个选择器必须以 .meeting-reading 开头，不要使用嵌套规则、& 选择器和 @import。只返回 CSS，不要 HTML 或脚本。
可用：.meeting-reading（根）、.meeting-reading .meeting-reading-page（阅读页）、.meeting-reading .meeting-prose（正文）、.meeting-reading .meeting-prose p（段落）、.meeting-reading .meeting-user-turn（用户段落）。
根节点变量：--meeting-paper 背景、--meeting-ink 文字、--meeting-font-size 字号、--meeting-line-height 行距、--meeting-letter-spacing 字距。用这些变量覆盖内置阅读样式；更细的正文覆盖可使用 !important。不要隐藏正文、操作按钮或破坏滚动。预览只使用示例内容。`;
export const STORY_READING_CSS_EXAMPLE = '.meeting-reading { --meeting-paper: #fff6ed; --meeting-ink: #3e3029; --meeting-muted: #705e53; --meeting-story-bar: var(--meeting-paper); --meeting-story-card: transparent; --meeting-story-line: transparent; --meeting-story-label-size: 14px; --meeting-story-meta-size: 12px; --meeting-story-input-size: 16px; }';
export const STORY_GAME_CSS_EXAMPLE = '.meeting-reading .meeting-story-v2 .story-speaker { background: #39594f; color: #fffdf6; }\n.meeting-reading .meeting-story-v2 .story-send-button { border-radius: 16px; }';
export const STORY_CSS_PROMPT = MEETING_CSS_PROMPT + `
剧情放映厅可分别设置 .meeting-story-summary（角色与楼层摘要）、.meeting-story-footer（整个底栏）、.meeting-story-note（关系备注）、.meeting-story-composer（输入栏外框）和 .meeting-story-input（输入文字）。在 .meeting-reading 上设置 --meeting-story-bar（摘要与底栏底色）、--meeting-story-card（备注和输入框底色）、--meeting-story-line（分隔线和边框色）、--meeting-story-label-size（标签字号，默认 12px）、--meeting-story-meta-size（说明与计数字号，默认 11px）、--meeting-story-input-size（输入字号，默认 14px）。只给对应容器加边框；需要分别调整时，在对应容器上重设变量。示例
${STORY_READING_CSS_EXAMPLE}
保留旧版布局时只用原有类名。制作游戏式输入栏时，至少写一条以 .meeting-reading .meeting-story-v2 开头的样式，整份作品将切换到新版。新版保留通用类名，另有 .story-speaker（名牌）、.story-compose-actions（操作行）、.story-note-toggle（关系）、.story-preset（预设）、.story-send-button（唯一推进键）。按钮用 [data-action="continue"]、[data-action="send"]、[data-action="retry"]、[data-action="opening"]、[data-action="stop"] 区分状态。不要用子元素序号定位按钮。新版示例
${STORY_GAME_CSS_EXAMPLE}`;
export const MEETING_APPEARANCES = [
    { id: 'none', name: '无', description: '保留原有界面', background: '#faf8f5', ink: '#292524' },
    { id: 'novel', name: '纯小说', description: '素白正文 · 连续阅读', background: '#fcfcfa', ink: '#292929' },
    { id: 'paper', name: '旧书纸页', description: '暖纸衬底 · 宽松行距', background: '#f3ead8', ink: '#51432f' },
    { id: 'night', name: '静夜阅读', description: '深色页面 · 柔和文字', background: '#191d24', ink: '#d6d9df' },
] as const;
export type MeetingAppearance = { preset: typeof MEETING_APPEARANCES[number]['id']; name?: string; customCss?: string };
export function validateMeetingAppearance(value: unknown): MeetingAppearance {
    const preset = (value as MeetingAppearance | null)?.preset;
    if (!MEETING_APPEARANCES.some(item => item.id === preset)) throw Error('见面／剧情美化样式无效');
    const name = (value as MeetingAppearance).name;
    const css = (value as MeetingAppearance).customCss;
    if (css !== undefined && typeof css !== 'string') throw Error('阅读样式 CSS 无效');
    if (css && css.length > 100_000) throw Error('阅读样式 CSS 过长');
    const check = validateScopedCss(css || '', MEETING_CSS_SCOPE, MEETING_CSS_HINT);
    if (!check.isValid) throw Error(check.errors.join('\n'));
    return { preset: preset!, ...(typeof name === 'string' && name.trim() ? { name: name.trim().slice(0, 60) } : {}), ...(css ? { customCss: css } : {}) };
}
export function meetingCustomCss(value?: MeetingAppearance): string {
    if (!value || value.preset === 'none') return '';
    try { return validateMeetingAppearance(value).customCss || ''; } catch { return ''; }
}
export function meetingAppearance(value?: MeetingAppearance) {
    const base = MEETING_APPEARANCES.find(item => item.id === value?.preset) || MEETING_APPEARANCES[0];
    return { ...base, name: base.id !== 'none' && value?.name ? value.name : base.name };
}

/**
 * 剧情放映厅标签和说明的默认字号只在这里定，套不套美化都一样，元素上不写字号类。
 * 选择器保持两个类的权重：再低，作品里 `.meeting-reading span` 这类写法会盖过来。
 * 没套美化时没有 .meeting-reading，所以不能并进下面那份只认 .meeting-reading 的样式。
 */
export const STORY_TEXT_SIZE_CSS = `
:is(.story-theme,.meeting-reading) .meeting-story-label { font-size:var(--meeting-story-label-size,12px); }
:is(.story-theme,.meeting-reading) .meeting-story-meta { font-size:var(--meeting-story-meta-size,11px); }
`;

/** Only an explicit selector prefix opts an existing reading package into the game composer.
 * The signal travels with its CSS through raw, credited and packed exports. */
export function storyComposerAppearance(value?: MeetingAppearance) {
    const customCss = meetingCustomCss(value);
    const game = meetingAppearance(value).id === 'none' || cssRuleSelectors(customCss).rules.some(({start, end}) => {
        const group = customCss.slice(start, end).replace(/\/\*[\s\S]*?\*\//g, '');
        return splitCssSelectors(group).some(selector => /^\.meeting-reading\s+\.meeting-story-v2(?=$|[\s>+~.#:\[])/.test(selector.trim()));
    });
    return { game, customCss };
}

/** Shared reading typography for real surfaces and isolated sample previews. */
export const MEETING_READING_CSS = `
.meeting-reading { --meeting-paper:#fcfcfa; --meeting-ink:#292929; --meeting-muted:#6b7280; }
.meeting-reading:where([data-reading-preset="paper"]) { --meeting-paper:#f3ead8; --meeting-ink:#51432f; --meeting-muted:#766349; }
.meeting-reading:where([data-reading-preset="night"]) { --meeting-paper:#191d24; --meeting-ink:#d6d9df; --meeting-muted:#9ca3af; }
.meeting-reading .meeting-reading-page { background:var(--meeting-paper)!important; color:var(--meeting-ink)!important; mask-image:none!important; backdrop-filter:none!important; }
.meeting-reading .meeting-prose { color:var(--meeting-ink)!important; font-family:var(--app-font,serif); font-size:var(--meeting-font-size,17px)!important; line-height:var(--meeting-line-height,2)!important; letter-spacing:var(--meeting-letter-spacing,.035em); text-align:justify!important; font-style:normal!important; border:0!important; padding-inline:0!important; text-shadow:none!important; }
.meeting-reading .meeting-prose p { margin-block:.7em; }
.meeting-reading .meeting-reading-page .meeting-reading-avatar { display:none; }
.meeting-reading .meeting-reading-page .meeting-user-label { display:none; }
.meeting-reading .meeting-user-turn { border:0!important; padding-left:0!important; }
.meeting-reading .meeting-reading-page .meeting-prose { white-space:pre-wrap; }
.meeting-reading.story-theme { --story-bg:var(--meeting-paper); --story-surface:var(--meeting-paper); --story-ink:var(--meeting-ink); --story-muted:color-mix(in srgb,var(--meeting-ink) 80%,var(--meeting-paper)); }
.meeting-reading .meeting-story-summary, .meeting-reading .meeting-story-footer { background-color:var(--meeting-story-bar,var(--meeting-paper))!important; }
.meeting-reading .meeting-story-header, .meeting-reading .meeting-story-footer, .meeting-reading .meeting-story-composer, .meeting-reading .meeting-story-note { border-color:var(--meeting-story-line,var(--story-line,#dce1e8))!important; }
.meeting-reading .meeting-story-note, .meeting-reading .meeting-story-composer { background-color:var(--meeting-story-card,var(--meeting-paper))!important; }
.meeting-reading .meeting-story-label { color:var(--meeting-ink)!important; }
.meeting-reading .meeting-story-meta { color:var(--meeting-muted)!important; }
.meeting-reading .meeting-story-input { color:var(--meeting-ink); font-size:var(--meeting-story-input-size,.875rem); }
.meeting-reading.story-theme::before { display:none; }
`;
