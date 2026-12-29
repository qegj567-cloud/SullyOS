import { describe, expect, it } from 'vitest';
import { DB, openDB } from '../db';

describe('彼方动态轻量读取', () => {
    it('限量前排除群聊、用户留言，保留已归档动态；默认调用仍读取全部', async () => {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            for (let i = 1; i <= 85; i++) tx.objectStore('messages').add({
                charId: 'vr-feed-limit', type: 'vr_card', content: String(i), timestamp: i,
                metadata: { vrCard: true, userBoardPost: i > 60 }, groupId: i === 60 ? 'group' : undefined,
            });
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
        });
        const cards = await DB.getVRCardsByCharId('vr-feed-limit', 50, message => !message.metadata?.userBoardPost);
        expect(cards).toHaveLength(50);
        expect(cards[0].content).toBe('59');
        expect(cards.at(-1)?.content).toBe('10');
        expect(await DB.getVRCardsByCharId('vr-feed-limit')).toHaveLength(84);
    });

    it('私聊消息引用按条数读取，不带正文', async () => {
        const db = await openDB();
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction('messages', 'readwrite');
            for (let i = 0; i < 25; i++) {
                tx.objectStore('messages').add({ charId: 'vr-feed-context', type: 'text', content: 'large'.repeat(2000), timestamp: i, groupId: i === 23 ? 'group' : undefined });
            }
            tx.oncomplete = () => resolve(); tx.onerror = () => reject(tx.error);
        });
        const refs = await DB.getPrivateMessageRefs('vr-feed-context', 10);
        expect(refs).toHaveLength(10);
        expect(refs.every(ref => !('content' in ref))).toBe(true);
    });
});

it('lists book metadata without retaining bodies and loads a selected book intact', async () => {
    const book = { id: 'summary-read', title: 'test', segments: [{ idx: 0, text: '原文'.repeat(50000), chars: 100000 }], totalChars: 100000, createdAt: 1, updatedAt: 1 };
    await DB.saveVRNovel(book);
    const summaries = await DB.getVRNovelSummaries();
    const summary = summaries.find(item => item.id === book.id)!;
    expect(summary.segmentCount).toBe(1);
    expect(summary).not.toHaveProperty('segments');
    expect(JSON.stringify(summary).length).toBeLessThan(250);
    expect(await DB.getVRNovel(book.id)).toEqual(book);
    expect(await DB.getVRNovel('missing-summary-read')).toBeUndefined();
});

it('market deduplication returns only event IDs, not old card bodies', async()=>{
  await DB.saveMessage({charId:'market-id-projection',role:'assistant',type:'vr_card',content:'大正文'.repeat(1000),metadata:{vrCard:true,marketEventId:'legacy-event'}});
  await DB.saveMessage({charId:'market-id-projection',role:'assistant',type:'text',content:'不是动态',metadata:{marketEventId:'ignore'}});
  expect(await DB.getVRMarketEventIds('market-id-projection')).toEqual(['legacy-event']);
});
