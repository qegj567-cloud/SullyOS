// 群聊流式预览：把「到目前为止收到的全文」算成要显示的临时气泡。纯函数，每次全量重算。
// 预览只影响体感延迟，不落库；整轮收完后仍由 parse + dispatch 一次性落库并替换预览。
// 设计见 docs/group-chat.md「流式预览」。
import { computeStreamPreviewBubbles } from '../streamPreview';
import { extractStreamingDirectorActions } from './parse';
import { stripCustomAppShortcutText } from '../customApps/shortcutText';
import { stripShortcutsInPrivate } from './appShortcuts';

export interface GroupPreviewBubble {
    charId: string;
    text: string;
}

/**
 * 去掉群聊动作标记再交给私聊的预览过滤：已闭合的 [[...]]（悄悄话、表情、引用、红包、应用快捷方式）整段拿掉，
 * 还没闭合的从标记处截断。悄悄话可以跨行，只靠私聊按行过滤的话，第二行起会被当成群里的话显示出来。
 */
function maskGroupActions(text: string): string {
    // 快捷方式标签按自己的规矩先去掉：漏写收口的只占一行，不能拿后面别的 ]] 当结尾
    const masked = stripCustomAppShortcutText(stripShortcutsInPrivate(text)).replace(/\[\[[\s\S]*?\]\]/g, '');
    const open = masked.indexOf('[[');
    return open < 0 ? masked : masked.slice(0, open);
}

/**
 * 导演模式：JSON 数组里凑齐一个元素才显示它的文字；心象字段不显示，红包、表情等动作不在预览阶段执行。
 * 不在本群成员里的发言人不显示（落库时 dispatch 同样丢弃）。
 */
export function directorPreviewBubbles(fullText: string, memberIds: readonly string[]): GroupPreviewBubble[] {
    const bubbles: GroupPreviewBubble[] = [];
    for (const action of extractStreamingDirectorActions(fullText)) {
        if (!memberIds.includes(action.charId)) continue;
        // 元素已完整，补一个换行让每一行都按「已完成行」过滤，不走未完成尾句的截断。
        for (const text of computeStreamPreviewBubbles(`${maskGroupActions(action.content)}\n`)) {
            bubbles.push({ charId: action.charId, text });
        }
    }
    return bubbles;
}
