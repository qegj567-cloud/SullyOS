// 自定义 App 快捷方式在群聊里特有的部分：提示词补充，以及发给别人看之前怎么处理标签。
// 核对与落卡片共用 utils/customApps/shortcuts.ts，落库在 dispatch.ts。设计见 docs/group-chat.md「应用快捷方式」。
import { parseCustomAppShortcutTags, stripCustomAppShortcutText } from '../customApps/shortcutText';

const GROUP_NOTES = {
    director: '- 群聊里由成员或群友发起：谁发起，标签就写进谁的 content，单独成行（JSON 字符串里换行写成 \\n）。卡片算 TA 发的，群里的人都看得到。不要写进 [[PRIVATE: …]]。',
    // 草稿和点名共用。草稿是并行写的，不先等的话几位成员会各替用户发起一遍，参数差一个字就去不掉重
    member: '- 卡片发在群里，群里的人都看得到。标签写在群里要说的话之间，不要写进 [[PRIVATE: …]]。\n'
        + '- 这一轮大家在同时写各自的话，彼此看不到，别人很可能也想替用户发起同一件事。用户没有点名找你时，先不要写标签，改写 [[WAIT: 想替用户发起某个快捷方式]]；轮到你时会看到大家准备说的话，没人发起再由你发起。',
    orchestrator: '- 你只能替群友发起：标签写进群友的 content，单独成行（JSON 字符串里换行写成 \\n）。成员发起的快捷方式已经在他们的草稿里，按编号引用即可。',
};

/** 快捷方式清单（loadCustomAppChatPrompt 的 shortcuts）加上这种请求里标签写在哪。没有清单时是空串。 */
export const buildGroupShortcutPrompt = (shortcuts: string, request: keyof typeof GROUP_NOTES): string =>
    shortcuts ? `\n\n${shortcuts}\n${GROUP_NOTES[request]}` : '';

// 悄悄话里的一个快捷方式标签，写坏的也认：到它自己的 ]] 或行尾为止，值里套着的 [[…]] 整个跳过。
const NESTED = String.raw`\[\[(?!APP:)[^[\]\n]*\]\]`;
const TAG = String.raw`\[\[APP:(?:${NESTED}|(?!\]\]|\[\[APP:)[^\n])*(\]\])?`;
// 悄悄话的开头、内容、结尾。每一段都匹配得上（结尾可以没有），不回溯。
const PRIVATE_PATTERN = new RegExp(String.raw`(\[\[\s*PRIVATE\s*[:：])((?:${TAG}|${NESTED}|(?!\]\]|\[\[APP:)[\s\S])*)(\]\])?`, 'gi');
const TAG_PATTERN = new RegExp(TAG, 'gi');

/**
 * 悄悄话里的标签不算在群里发起，先去掉，写坏的同样去掉。标签自己的 ]] 会被当成悄悄话的结尾，留着的话悄悄话后半截会漏进群里。
 * 所有认 [[PRIVATE: …]] 的地方之前都要过这一道。
 */
export function stripShortcutsInPrivate(content: string): string {
    if (!content.includes('[[APP:')) return content;
    return content.replace(PRIVATE_PATTERN, (_block, head: string, body: string, _tagEnd, end = '') => {
        const marked = body.replace(TAG_PATTERN, (_tag, tagEnd?: string) => tagEnd ? '\0' : '');
        // 悄悄话没有自己的收口：最后一个标签的 ]] 就是它的结尾，后面的话是说给群里的
        const at = end || marked.includes(']]') ? -1 : marked.lastIndexOf('\0');
        return head + (at < 0 ? marked : `${marked.slice(0, at)}]]${marked.slice(at)}`).replaceAll('\0', '') + end;
    });
}

/** 还没发出的话给编排和其他成员看时，标签换成一句说明，不露出原样。 */
export function describeShortcutTags(content: string): string {
    const { text, calls } = parseCustomAppShortcutTags(content);
    return calls.length ? `[发起应用快捷方式，会显示为一张卡片]\n${text}`.trim() : text.trim();
}
