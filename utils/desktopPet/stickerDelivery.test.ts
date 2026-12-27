import { beforeEach, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import { DB, openDB } from '../db';
import { getBlobForRef } from '../blobRef';
import { AppID } from '../../types';
import { writeDisabledApps } from '../disabledApps';
import { ChatPrompts } from '../chatPrompts';
import { commitSpaceRows } from '../userSpaceData';
import { saveUserSpaces } from '../userSpaces';
import { exportUserSpaces, importUserSpaces } from '../userSpaceBackup';
import { createReplyRun } from '../chatReplyCancellation';
import { prepareEmojiExport } from '../emojiExport';
import { importSticker } from '../emojiLibrary';
import { petEvent } from './actions';
import { installPersonalStickers } from './personalStickers';
import { SELF_PET_ID } from './self';
import { patchStickerCard, stickerCard, stickerCardMedia } from './stickerCard';
import { deliverStickerPack, prepareStickerDelivery, receiveCloudStickerPacks, receiveStickerPacks, stageStickerDelivery } from './stickerDelivery';

vi.mock('./actions', () => ({ petEvent: vi.fn() }));
const a = { id: 'pet-a', name: '七七' }, b = { id: 'pet-b', name: '七七' };
const project = new Blob(['{"figure":{"body":"01"}}'], { type: 'application/vnd.sully.chibi+json' });
const png = new Blob([Uint8Array.from(Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFElEQVR4nGM8kRfFgA0wYRUdtBIAPOUBoN377ToAAAAASUVORK5CYII=', 'base64'))], { type: 'image/png' });
const heart = { pose: 'reaction-heart', label: '画爱心', blob: png };
const gasp = { pose: 'reaction-huh', label: '疑惑', blob: new Blob([png, '2'], { type: 'image/png' }) };
const options = { project, sully: false };
const messages = () => DB.getMessagesByCharId(a.id, true);
const group = { id: 'chibi_stickers_' + a.id, name: '我的专属表情', allowedCharacterIds: [a.id] };
const next = async () => (await prepareStickerDelivery(a.id))!;

beforeEach(async () => {
    saveUserSpaces([{ id: 'default', name: '本地' }]);
    await commitSpaceRows(await openDB(), {
        characters: [a,b], emojis: [], emoji_categories: [], messages: [],
    }, true);
});

it('自己的桌宠直接进个人分组，改名后和同批都去重，备份可恢复，分享只带成品', async () => {
    const signal = new AbortController().signal;
    vi.mocked(petEvent).mockClear();
    await expect(deliverStickerPack({id:SELF_PET_ID,name:'自己'},[heart],options)).rejects.toThrow('我的表情');
    expect(await installPersonalStickers([heart, heart, gasp], project, signal)).toEqual({ added: 2, duplicate: 1, folder: '我的桌宠' });
    const [folder] = await DB.getEmojiCategories();
    expect(folder).toMatchObject({ name:'我的桌宠', personalOnly:true });
    expect(folder.allowedCharacterIds).toBeUndefined();
    await DB.renameEmoji('我·画爱心', '比心');
    await DB.saveEmojiCategory({...folder,name:'我的自制'});
    expect(await installPersonalStickers([heart],project,signal)).toEqual({added:0,duplicate:1,folder:'我的自制'});
    expect(vi.mocked(petEvent).mock.calls).toEqual([['装入表情']]);
    expect(await DB.getMessagesByCharId(SELF_PET_ID,true)).toHaveLength(0);
    const archive=async(mode:'text_only'|'media_only'|'full')=>
        JSZip.loadAsync(await (await exportUserSpaces(mode,'current')).arrayBuffer());
    const text=await archive('text_only'),media=await archive('media_only'),full=await archive('full');
    await commitSpaceRows(await openDB(), { emojis: [] }, true); // 恢复到没有这些内容的设备，本机有的图会留下
    await importUserSpaces(text);
    expect((await DB.getEmojis())[0].chibiSource?.projectRef).toBe('');
    await importUserSpaces(media);
    expect((await DB.getEmojis())[0].chibiSource?.projectRef).toBeTruthy();
    await importUserSpaces(full);
    const rows=await DB.getEmojis(),groups=await DB.getEmojiCategories();
    expect(rows).toHaveLength(2);
    expect(rows.every(r=>r.categoryId===folder.id)).toBe(true);
    expect(rows[0].chibiSource?.projectRef).toBe(rows[1].chibiSource?.projectRef);
    expect(await (await getBlobForRef(rows[0].chibiSource!.projectRef))!.text()).toBe(await project.text());
    expect(ChatPrompts.filterVisibleEmojis(rows,groups,a.id).emojis).toHaveLength(0);
    expect(JSON.stringify({rows,groups})).not.toContain(SELF_PET_ID);
    const pack=await prepareEmojiExport(rows.map(r=>({...r,chibiSource:undefined})),'我的桌宠',groups);
    const zip=await JSZip.loadAsync(await pack.blob.arrayBuffer());
    const manifest=await zip.file('sully-stickers.json')!.async('string');
    expect(manifest).toContain('我的自制');
    expect(manifest).not.toContain(SELF_PET_ID);
});

it('分组已改为角色可用时另建私人分组，并发写入不覆盖旧图或沿用过期权限', async () => {
    const signal = new AbortController().signal;
    await installPersonalStickers([heart], project, signal);
    const [original] = await DB.getEmojis(), [folder] = await DB.getEmojiCategories();
    const shared={...folder,personalOnly:false,allowedCharacterIds:[a.id]};
    await DB.saveEmojiCategory(shared);
    await expect(importSticker({name:'迟到的写入',group:folder.name,read:async()=>gasp.blob},folder,false,
        new Map(),undefined,{project,pose:gasp.pose,sully:false})).rejects.toThrow('分组已更改');
    const saves=await Promise.all([0,1].map(()=>installPersonalStickers([heart],project,signal)));
    expect(saves.map(s=>s.added).sort()).toEqual([0,1]);
    const rows=await DB.getEmojis(),groups=await DB.getEmojiCategories();
    expect(groups).toContainEqual(shared);
    expect(rows).toContainEqual(original);
    expect(rows).toHaveLength(2);
    const next=groups.find(g=>g.personalOnly)!;
    expect(next.name).toBe('我的桌宠 2');
    expect(rows.find(r=>r.categoryId===next.id)?.name).toBe('我·画爱心 2');
    expect(ChatPrompts.filterVisibleEmojis(rows,groups,a.id).emojis).toEqual([original]);
});

it('投递只创建一张私聊卡，跨窗口、同批和已入库的图都去重，签收保留造型和分组权限', async () => {
    const deliveries = await Promise.all([
        deliverStickerPack(a, [heart, heart, gasp], options), deliverStickerPack(a, [gasp, heart], options),
    ]);
    expect(deliveries.map(r => r.queued).sort()).toEqual([0, 2]);
    expect(await messages()).toHaveLength(1);
    const card = stickerCard((await messages())[0])!;
    expect(card.received).toBe(false);
    expect(await DB.getEmojis()).toEqual([]);
    expect((await DB.getEmojiCategories()).some(g => g.id === group.id)).toBe(false);
    expect(await prepareStickerDelivery(b.id)).toBeUndefined();
    const { packIds, prompt } = await next();
    expect(prompt).toContain('画爱心');
    expect(prompt).not.toContain('blobref:');
    expect(await receiveStickerPacks(b.id, packIds)).toBe(0);
    expect((await Promise.all([receiveStickerPacks(a.id, packIds), receiveStickerPacks(a.id, packIds)])).sort()).toEqual([0, 2]);
    expect(await next()).toBeUndefined();
    expect(stickerCard((await messages())[0])!.received).toBe(true);
    expect(await deliverStickerPack(a, [heart], options)).toEqual({ queued: 0, duplicate: 1 });
    const rows = await DB.getEmojis(), groups = await DB.getEmojiCategories();
    expect(groups.find(g => g.id === group.id)?.name).toBe(a.name + ' / 桌宠表情');
    expect(rows).toHaveLength(2);
    expect(rows.every(row => row.chibiSource?.projectRef === card.projectRef)).toBe(true);
    expect(ChatPrompts.filterVisibleEmojis(rows, groups, a.id).emojis).toHaveLength(2);
    expect(ChatPrompts.filterVisibleEmojis(rows, groups, b.id).emojis).toHaveLength(0);
    await deliverStickerPack(b, [heart], options);
    await receiveStickerPacks(b.id, (await prepareStickerDelivery(b.id))!.packIds);
    expect((await DB.getEmojis()).map(e => e.name)).toContain('七七·画爱心 2');
});

it.each(['的动态表情', '的桌宠专属表情'])('已收下的旧默认分类 %s 直接显示新名，再签收仍用原分组，尊重自定义名', async suffix => {
    const old = { ...group, name: a.name + suffix };
    await DB.saveEmojiCategory(old);
    await DB.saveEmoji('原有表情', 'data:image/png;base64,AA==', old.id);
    const list = async () => (await DB.getEmojiCategories()).filter(g => g.id === old.id);
    expect(await list()).toEqual([{ ...old, name: a.name + ' / 桌宠表情' }]);
    await deliverStickerPack(a, [heart], options);
    await receiveStickerPacks(a.id, (await next()).packIds);
    expect(await list()).toEqual([{ ...old, name: a.name + ' / 桌宠表情' }]);
    expect((await DB.getEmojis()).filter(e => e.categoryId === old.id)).toHaveLength(2);
    await DB.saveEmojiCategory({ ...old, name: '我最爱的动态表情' });
    await deliverStickerPack(a, [gasp], options);
    await receiveStickerPacks(a.id, (await next()).packIds);
    expect(await list()).toEqual([{ ...old, name: '我最爱的动态表情' }]);
});

it('云端受理不算签收，错误轮次、提交之后才到的礼物和群聊均不能提前入库', async () => {
    await deliverStickerPack(a, [heart], options);
    const { packIds } = await next();
    await stageStickerDelivery(a.id, packIds, 'turn-1');
    await stageStickerDelivery(a.id, packIds, 'turn-2');
    await deliverStickerPack(a, [gasp], options);
    const { id: _id, ...source } = (await messages())[0];
    await DB.saveMessage({ ...source, groupId: 'g' });
    expect((await next()).packIds).toHaveLength(2);
    expect(await receiveCloudStickerPacks(a.id, 'turn-1')).toBe(0);
    expect(await receiveCloudStickerPacks(b.id, 'turn-2')).toBe(0);
    expect(await DB.getEmojis()).toEqual([]);
    expect(await receiveCloudStickerPacks(a.id, 'turn-2')).toBe(1);
    expect(await receiveCloudStickerPacks(a.id, 'turn-2')).toBe(0);
    expect((await next()).packIds).toHaveLength(1);
    expect((await DB.getEmojis())[0].chibiSource?.pose).toBe(heart.pose);
});

it('签收时分组被改为共享会原子回滚，权限恢复后下轮可重试，撤回卡片不再签收', async () => {
    await deliverStickerPack(a, [heart, gasp], options);
    const { packIds } = await next();
    await DB.saveEmojiCategory({ ...group, allowedCharacterIds: [a.id, b.id] });
    await expect(receiveStickerPacks(a.id, packIds)).rejects.toThrow('仅该角色');
    expect(await DB.getEmojis()).toEqual([]);
    expect((await next()).packIds).toEqual(packIds);
    await DB.saveEmojiCategory(group);
    expect(await receiveStickerPacks(a.id, packIds)).toBe(2);
    expect((await DB.getEmojiCategories()).find(g => g.id === group.id)?.name).toBe(group.name);
    await deliverStickerPack(a, [{ ...heart, blob: new Blob([png, '3'], { type: 'image/png' }) }], options);
    const later = await next();
    await DB.deleteMessages([(await messages()).at(-1)!.id]);
    expect(await receiveStickerPacks(a.id, later.packIds)).toBe(0);
});

it('本地回复必须真正落入角色私聊，中止、系统提示不能触发签收', async () => {
    const run = createReplyRun(a.id);
    await run.saveMessage({ charId: a.id, type: 'text', content: '提示', role: 'system' });
    expect(run.hasAssistantMessage).toBe(false);
    await run.saveMessage({ charId: a.id, type: 'text', content: '收到', role: 'assistant' });
    expect(run.hasAssistantMessage).toBe(true);
    run.stop();
    expect(run.hasAssistantMessage).toBe(false);
    await run.settle();
});

it('待收卡经文字＋媒体或全量备份还原仍可签收，补图不覆盖新状态或同 ID 的另一张卡', async () => {
    await deliverStickerPack(a, [heart], options);
    const card = stickerCard((await messages())[0])!;
    const archive = async (mode: 'full' | 'media_only' | 'text_only') =>
        JSZip.loadAsync(await (await exportUserSpaces(mode, 'current')).arrayBuffer());
    const full = await archive('full'), text = await archive('text_only'), media = await archive('media_only');
    await commitSpaceRows(await openDB(), { messages: [] }, true); // 恢复到没有这些内容的设备，本机有的图会留下
    await importUserSpaces(text);
    const empty = (await messages())[0];
    expect(stickerCard(empty)!.items[0].url).toBe('');
    expect(await next()).toBeUndefined();
    const wrong = stickerCardMedia({ ...card, packId: 'wrong' });
    expect(patchStickerCard(empty, { ...empty, metadata: wrong })).toBeUndefined();
    await importUserSpaces(media);
    expect(stickerCard((await messages())[0])).toEqual(card);
    await receiveStickerPacks(a.id, (await next()).packIds);
    await importUserSpaces(media);
    expect(stickerCard((await messages())[0])!.received).toBe(true);
    await importUserSpaces(full);
    expect(await next()).toMatchObject({ packIds: [card.packId] });
    await receiveStickerPacks(a.id, (await next()).packIds);
    const installed = (await DB.getEmojis())[0];
    expect((await getBlobForRef(installed.url))?.size).toBe(png.size);
    expect(await (await getBlobForRef(installed.chibiSource!.projectRef))!.text()).toEqual(await project.text());
});

it('桌宠停用期间不提起也不签收，礼物留到重新启用后的下一次回复', async () => {
    await deliverStickerPack(a, [heart], options);
    writeDisabledApps([AppID.DesktopPet]);
    expect(await prepareStickerDelivery(a.id)).toBeUndefined();
    writeDisabledApps([]);
    expect((await prepareStickerDelivery(a.id))?.packIds).toHaveLength(1);
});
