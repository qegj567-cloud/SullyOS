import type { CafeZine } from '../../types';
import { DB } from '../db';

function escapeText(text: string) {
    return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

export function pendingShiftOwners(issue: CafeZine, available: Set<string>) {
    const shift = issue.shift;
    return [...new Set(shift?.cast.flatMap(({ ownerCharId }) =>
        ownerCharId && available.has(ownerCharId) && !shift.deliveredCharIds?.includes(ownerCharId) ? [ownerCharId] : []))];
}

export function deliverShiftCard(issue: CafeZine, ownerCharId: string) {
    const shift = issue.shift!;
    const members = shift.cast.filter((s) => s.ownerCharId === ownerCharId).map((s) => s.name).join('、');
    const caption = '咖啡厅经营游戏 · 团子值班手记';
    const context = '你在游戏里分配的虚拟店员「' + members + '」今天参演。本卡记录游戏内的小剧场。';
    const preview = [caption, context, shift.title, shift.body].join('\n');
    return DB.saveMessageOnce('bank-cafe-shift:' + issue.dateStr, {
        charId: ownerCharId, role: 'user', type: 'html_card', content: preview,
        metadata: {
            htmlTextPreview: preview,
            htmlSource: '<article style="background:#fcf5e8;color:#413027;padding:16px;border-radius:12px">' +
                '<small>' + caption + ' · ' + escapeText(issue.dateStr) + '</small><h3>' + escapeText(shift.title) +
                '</h3><p>' + escapeText(shift.body) + '</p><small>' + escapeText(context) + '</small></article>',
        },
    });
}
