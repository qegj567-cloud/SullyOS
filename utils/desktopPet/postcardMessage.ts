import { LANDMARKS } from './islands';
import { postcardNote, type Card } from './raising';
import { travelIntro } from './travelIntro';

// 聊天里展示卡面，角色、归档和记忆提取读取文字。旅行见闻和收信状态留在旅行册。
export function postcardMessage(card: Card, names: string[]) {
    const spot = LANDMARKS[card.s];
    const note = postcardNote(card);
    const recipe = { ...card };
    delete recipe.arrival;
    delete recipe.pendingNote;
    delete recipe.story;
    if (!note) delete recipe.note;
    const sender = names.join('、') + '的桌宠';
    const message = note ? '寄语「' + note + '」' : '寄来的风景明信片';
    return {
        type: 'pet_postcard' as const,
        title: spot.name,
        text: travelIntro[spot.id] + ' · ' + sender + message + ' · 特产 ' + spot.souvenir,
        recipe,
    };
}
