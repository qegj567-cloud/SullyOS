import { DB } from '../db';

export interface GroupGameRecap {
    text: string;
    html?: string;
}

export function saveGroupGameRecap(groupId: string, roundId: string, { text, html }: GroupGameRecap) {
    return DB.saveMessageOnce(`group-game:${groupId}:${roundId}`, {
        role: 'user', charId: 'user', groupId,
        type: html ? 'html_card' : 'text',
        content: text,
        metadata: html
            ? { groupGameRecap: true, htmlSource: html, htmlTextPreview: text }
            : { groupGameRecap: true },
    });
}
