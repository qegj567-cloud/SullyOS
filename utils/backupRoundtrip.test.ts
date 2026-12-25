import { spaceMediaRow } from './userSpaceBackup';
import { userProfileMedia } from './userProfileMedia';
import { initialBankState, migrateBankStateToV3 } from './bank/bankMigration';
import { openCafeDay } from './bank/cafeWeatherAndZine';
import { describe, it, expect, beforeEach } from 'vitest';
import { createHash } from 'node:crypto';
import JSZip from 'jszip';
import { DB, openDB } from './db';
import { saveGroupGameRecap } from './groupChat/gameRecap';
import { importChatRecordText, readChatRecordPage } from './chatRecordManagement';
import { formatChatTextExport } from './chatTextExport';
import { putImageBlob, dataUrlToBlob, getBlobForRef, deleteBlobRef, restoreBlobRef } from './blobRef';
import { collectBlobRefs, readBlobsIndex, restoreBlobsFromZip, BLOBS_INDEX_FILE } from './backupBlobs';
import { encodeVectorsForBackup, MemoryVectorDB } from './memoryPalace/db';
import { shardFileName } from './backupFormat';
import { ActiveMsgStore } from './activeMsgStore';
import {loadCreatorPartsForRender} from './creatorPartsBlob';
import {homeFigureSeed} from './homeFigureSeed';
import {healLocalStorageMirror} from './lsMirror';
import {readPhotoLooks,PHOTO_LOOK_LIBRARY_KEY} from '../apps/room3d/photoLookStorage';
import { createLegacyArchive, readLegacyFullData } from '../test/fixtures/legacyBackupWriter';
import { assembleV2Backup, writeBlobsToZip, streamBackupVectors, writeV2Backup, type ShardLimits } from '../test/fixtures/legacyBackupWriter';

// fake-indexeddb 已通过 test-setup.ts 注入。
// 这组用例走「真实链路」：writeV2Backup → assembleV2Backup → DB.importFullData，钉死 v2 改造
// 里最危险的几个数据完整性 finding。和 backupFormat.test.ts（纯格式往返）不同，这里验证的是
// 「拼回的 data 喂给原封不动的 importFullData 后，落库行为和 v1 一致、且分片不引入丢数据」。

class FakeFile {
    constructor(private content: string | Uint8Array) {}
    async(type: 'string'): Promise<string>;
    async(type: 'uint8array'): Promise<Uint8Array>;
    async(type: 'string' | 'uint8array'): Promise<string | Uint8Array> {
        if (type === 'uint8array') {
            return Promise.resolve(this.content instanceof Uint8Array ? this.content : new TextEncoder().encode(String(this.content)));
        }
        return Promise.resolve(typeof this.content === 'string' ? this.content : new TextDecoder().decode(this.content));
    }
}
class FakeZip {
    files = new Map<string, string | Uint8Array>();
    file(name: string): FakeFile | null;
    file(name: string, data: string | Uint8Array, options?: {
        base64?: boolean;
        compression?: 'STORE' | 'DEFLATE';
        compressionOptions?: { level?: number };
    }): void;
    file(name: string, data?: string | Uint8Array): FakeFile | null | void {
        if (data === undefined) {
            if (!this.files.has(name)) return null;
            return new FakeFile(this.files.get(name)!);
        }
        this.files.set(name, data);
    }
}

const SMALL_SHARDS = (maxItems: number): ShardLimits => ({ maxLen: 1 << 30, maxItems, hardMaxLen: 1 << 30 });

async function seedStore(name: string, records: any[]): Promise<void> {
    const db = await openDB();
    await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(name, 'readwrite');
        const store = tx.objectStore(name);
        store.clear();
        for (const r of records) store.put(r);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

beforeEach(async () => {
    // 清掉本组会断言/写入的 store，避免 importFullData 跨用例残留串味
    for (const s of ['gallery', 'themes', 'user_profile', 'characters', 'messages', 'memory_nodes', 'memory_vectors']) {
        await seedStore(s, []);
    }
});

/** 把存储形态的向量记录读回（vector 是 Uint8Array）解码成 number[]，逐值比对用 */
function vecValues(v: any): number[] {
    const u8: Uint8Array = v.vector;
    const f32 = new Float32Array(u8.buffer, u8.byteOffset, u8.byteLength >>> 2);
    return Array.from(f32);
}

describe('v2 真实链路：分片 → 组装 → importFullData', () => {
    it('咖啡厅餐牌、客单与签约档案通过真实 ZIP 恢复', async () => {
        const date = '2026-12-05';
        const state = openCafeDay(migrateBankStateToV3(null, [], date), [], [], date, 1);
        const studio = state.shop.patisserieStudio!;
        studio.savedCreations = [{ id:'demo-cake', name:'草莓', category:'cake', price:52, createdAt:1,
            layers:{cake_s08:'cake_s08_p02', cake_s00:'cake_s00_p02'}, cakeColors:{cake_s00_p02:'#abc123'}, stirred:false }];
        studio.companionStaffId = 'application-' + date;
        studio.recruitment = {date, candidateId:'plum', signed:true};
        state.shop.staff.push({...state.shop.staff[0], id:'application-' + date, inHouseCat:false, name:'梅子扣', recruitRarity:'SR', ownerCharId:'owner'});
        await DB.saveBankState(state);
        const archive = new JSZip();
        await writeV2Backup(archive, await readLegacyFullData() as any);
        const loaded = await JSZip.loadAsync(await archive.generateAsync({type:'uint8array'}), {checkCRC32:true});
        const manifest = JSON.parse(await loaded.file('manifest.json')!.async('string'));
        await DB.saveBankState(initialBankState(date));
        await DB.importFullData(await assembleV2Backup(loaded, manifest) as any);
        expect((await DB.getBankState())?.shop).toEqual(state.shop);
    });
    it('媒体 ZIP 按编号给已调班的店员补图，保留当前餐牌和营业进度', async () => {
        const state = initialBankState('2026-12-05');
        const avatar = 'data:image/png;base64,AQID';
        const employee = { ...state.shop.staff[0], id: 'former', avatar };
        state.shop.staff.push(employee, { ...employee, id: 'deleted' });
        const media = spaceMediaRow('bank_data', { ...state, id: 'main_state' });
        expect(media.shop.staff).toEqual([{ id: 'former', avatar }, { id: 'deleted', avatar }]);
        expect(media.shop).not.toHaveProperty('actionPoints');
        const zip = new JSZip();
        await writeV2Backup(zip, { bankState: media, collaborationBackupMode: 'media_only' } as any);
        const loaded = await JSZip.loadAsync(await zip.generateAsync({ type: 'uint8array' }), { checkCRC32: true });
        state.shop.staff = [state.shop.staff[0]];
        state.shop.actionPoints = 321;
        state.shop.unlockedRecipes.push('new-recipe');
        state.firedStaff = [{ ...employee, name: '新名字', avatar: '' }];
        await DB.saveBankState(state);
        const manifest = JSON.parse(await loaded.file('manifest.json')!.async('string'));
        await DB.importFullData(await assembleV2Backup(loaded, manifest) as any);
        const restored = await DB.getBankState();
        expect(restored?.shop).toEqual(state.shop);
        expect(restored?.firedStaff).toEqual([{ ...state.firedStaff[0], avatar }]);
    });
    it('纪念日规则、固定时段及待确认提议随原表导出并恢复', async () => {
        const booking = {charId:'role-test', time:'15:00', activity:'去取蛋糕', timeZone:'Asia/Shanghai'};
        const cover = await putImageBlob(new Blob([new Uint8Array([1,2,3])], {type:'image/png'}));
        const event = {coverImage:cover,id:'cake-day', title:'生日', charId:booking.charId, date:'2000-02-29', kind:'annual' as const, appointment:booking};
        const proposed = {id:'book-sale', title:'一起逛书店', charId:booking.charId, date:'2027-06-08', proposedAppointment:booking};
        const task = {id:'send-letter',title:'寄信',deadline:'2027-01-03',supervisorId:booking.charId,createdAt:1,isCompleted:false,tone:'gentle' as const,appointment:booking};
        try {
            const habit: import('../types').Task = {...task,id:'habit',appointment:undefined,pactKind:'habit',targetCount:3,checkInDates:['2026-12-01']};
            await DB.saveTask(habit);
            const cardId = await DB.saveMessage({type:'contract_card',charId:booking.charId,role:'assistant',content:'见证',metadata:{contractCard:{action:'pact_witness',entryId:'capsule',entryKind:'capsule',title:'寄信',body:'一起拆信',author:'char'}}});
            await DB.saveCharacter({id:booking.charId,name:'试用角色',lifeRecordTodoEnabled:false} as import('../types').CharacterProfile);
            await DB.saveTask({...habit,createdBy:'char',witnessMessageId:cardId,startDate:'2026-12-01',timeSlot:'晚上',id:'capsule',pactKind:'capsule',capsuleNote:'冬日来信',witnessNote:'一起拆信',witnessedAt:32});
            await DB.saveAnniversary(event);
            await DB.saveAnniversary(proposed);
            await DB.saveAnniversaryThought(proposed,'一起纪念');
            const thought = (await DB.getAllAnniversaries(proposed.id))[0];
            await DB.saveTask(task);
            const zip = new FakeZip();
            const refs = new Set<string>();
            const manifest = await writeV2Backup(zip, await readLegacyFullData() as any, {onSerialized: text => collectBlobRefs(text,refs)});
            expect(refs.has(cover)).toBe(true);
            await writeBlobsToZip(zip,refs,getBlobForRef);
            await DB.deleteAsset('time_contract_cover');
            await deleteBlobRef(cover);
            await restoreBlobsFromZip(zip, await readBlobsIndex(zip), restoreBlobRef);
            await seedStore('anniversaries', []);
            await seedStore('tasks', []);
            await seedStore('messages', []);
            await seedStore('characters', []);
            await DB.importFullData(await assembleV2Backup(zip, manifest) as any);
            expect(await DB.getAllAnniversaries()).toEqual(expect.arrayContaining([event, thought]));
            const restored = await DB.getMessagesByCharId(booking.charId,true);
            expect(restored.find(m=>m.id===thought.thoughtMessageId)?.metadata.contractCard.body).toBe('一起纪念');
            expect(restored.find(m=>m.id===cardId)?.metadata.contractCard.entryId).toBe('capsule');
            expect((await DB.getCharacter(booking.charId))?.lifeRecordTodoEnabled).toBe(false);
            expect(await DB.getAllTasks()).toContainEqual(task);
            expect(await DB.getAllTasks()).toEqual(expect.arrayContaining([expect.objectContaining({id:'habit',targetCount:3,checkInDates:['2026-12-01']}),expect.objectContaining({createdBy:'char',witnessMessageId:cardId,startDate:'2026-12-01',timeSlot:'晚上',pactKind:'capsule',capsuleNote:'冬日来信',witnessNote:'一起拆信',witnessedAt:32})]));
            expect((await getBlobForRef(cover))?.size).toBe(3);
        } finally {
            await DB.deleteAsset('time_contract_cover');
            await deleteBlobRef(cover);
            await seedStore('anniversaries', []);
            await seedStore('tasks', []);
        }
    });
    it('Spark 主页卡片连同头像随聊天记录导出并恢复', async () => {
        const avatar = await putImageBlob(new Blob([new Uint8Array([1,2,3])], {type:'image/png'}));
        const sparkProfile = {name:'晚风', avatar, sparkId:'10240816', bio:'收集傍晚的云', followingCount:'86', followerCount:'12.5k', likeCount:'8902'};
        const card = {charId:'spark-reader', role:'user' as const, type:'social_profile_card' as const, content:'[用户分享了自己的 Spark 主页]', metadata:{sparkProfile}};
        try {
            await DB.saveMessage(card);
            await DB.saveMessage({...card, charId:'user', groupId:'spark-group'});
            const zip = new FakeZip(), refs = new Set<string>();
            const manifest = await writeV2Backup(zip, await readLegacyFullData() as any, {onSerialized: text => collectBlobRefs(text,refs)});
            await writeBlobsToZip(zip,refs,getBlobForRef);
            await deleteBlobRef(avatar);
            await seedStore('messages', []);
            await restoreBlobsFromZip(zip, await readBlobsIndex(zip), restoreBlobRef);
            await DB.importFullData(await assembleV2Backup(zip, manifest) as any);
            expect((await DB.getMessagesByCharId('spark-reader',true))[0]).toMatchObject(card);
            expect((await DB.getGroupMessages('spark-group'))[0]).toMatchObject({type:card.type, metadata:card.metadata});
            expect((await getBlobForRef(avatar))?.size).toBe(3);
        } finally {
            await deleteBlobRef(avatar);
            await seedStore('messages', []);
        }
    });
    it('群游戏战报只发一次，画稿和可读结果随群消息恢复', async () => {
        const groupId = 'drawing-table';
        const recap = { text: '你画我猜：猜中的是小雨，谜底是帽子。', html: '<svg viewBox="0 0 30 20"><path d="M2 14 Q15 1 28 14" /></svg>' };
        const send = () => saveGroupGameRecap(groupId, 'round-1', recap);
        const [first, second] = await Promise.all([send(), send()]);
        expect(first).toBe(second);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, await readLegacyFullData() as any);
        await seedStore('messages', []);
        await DB.importFullData(await assembleV2Backup(zip, manifest) as any);
        await send();
        const rows = await DB.getGroupMessages(groupId);
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ role: 'user', type: 'html_card', content: recap.text,
            metadata: { groupGameRecap: true, htmlTextPreview: recap.text, htmlSource: recap.html } });
        expect(await DB.getGroupMessages('other-group')).toEqual([]);
        const page = await readChatRecordPage({ id: groupId, group: true });
        const transcript = formatChatTextExport(page.messages);
        expect(transcript).toContain(recap.text);
        expect(transcript).not.toContain('<svg');
        await importChatRecordText({ id: 'other-group', group: true }, transcript);
        expect(await DB.getGroupMessages('other-group')).toMatchObject([{ type: 'text', content: recap.text }]);
    });
    it('群聊原消息日期随话题盒和已送达的私聊卡恢复', async () => {
        const box = { id: 'topic', groupId: 'g', sourceDateRange: '2025-12-31 至 2026-01-01', title: '跨年夜', summary: '一起守岁。' };
        const npcs = [{ id: 'npc_a', name: '阿杰', persona: '夜猫子', createdAt: 1, avatar: 'blobref:b_npc_avatar' }, { id: 'npc_b', name: '老王', persona: '', createdAt: 1, removedAt: 2 }];
        await seedStore('groups', [{ id: 'g', name: '朋友群', members: ['a'], topicBoxes: [box], psycheEnabled: true, translationEnabled: true, voiceEnabled: true, npcs }]);
        await seedStore('messages', [{ id: 901, charId: 'a', type: 'group_topic_card', role: 'system', content: box.summary, metadata: { groupTopicBox: box } }]);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, await readLegacyFullData() as any);
        await seedStore('groups', []);
        await seedStore('messages', []);
        await DB.importFullData(await assembleV2Backup(zip, manifest) as any);
        expect((await DB.getGroups())[0].topicBoxes).toEqual([box]);
        expect((await DB.getGroups())[0]).toMatchObject({ psycheEnabled: true, translationEnabled: true, voiceEnabled: true, npcs });
        expect((await DB.getMessageById(901))?.metadata?.groupTopicBox).toEqual(box);
        await seedStore('groups', []);
    });
    it('restored default home preferences cannot be resurrected by an older storage mirror',async()=>{
        localStorage.setItem('sully-home3d-quality','eco');
        await DB.importFullData({assets:[{id:'ls_mirror_v1',data:{savedAt:1,data:{'sully-home3d-quality':'eco',os_theme:'keep'}}}],home3DLocal:{}} as any);
        await healLocalStorageMirror();
        expect(localStorage.getItem('sully-home3d-quality')).toBeNull();
        expect((await DB.getAssetRaw('ls_mirror_v1')).data.os_theme).toBe('keep');
    });
    it('3D 家园、双方形象、自绘 PSD 部件及秘密在清库后完整恢复', async () => {
        const token = await putImageBlob(new Blob([new Uint8Array([137,80,78,71])], {type:'image/png'}));
        const state = {selected:{fronthair:'custom-hair',eyes:'custom-eyes',mouth:'custom-mouth',facemark:['custom-mark'],decor:['custom-decor']},tintColor:{fronthair:{color:'#112233',gradientColor:'#abcdef'}},flipped:{'custom-hair':true}};
        const figure = {state,img:token,updatedAt:123,hair:{layers:{},extras:[{id:'extra',source:'uploaded',src:token}],bodyShape:'blank',skinColor:'#c09070',hairColor:'#112233',hairTipColor:'#abcdef'}};
        const record = {id:'home-record',at:123,kind:'message',source:'user',actor:'user',text:'私密日常',roomId:'room',roomName:'自定义房间'};
        const home = {version:1,activeRoomId:'room',rooms:[{id:'room',name:'自定义房间',x:0,z:0,level:0,wall:'#ffffff',items:[]}],records:[record],autonomy:false,directSpeech:true,petLife:{version:1,pets:[{id:'cat',name:'猫',relations:{owner:7},memory:{lastFedBy:'user'}}]}};
        const character = {id:'home-owner',name:'主人',home3D:home,homeContextBridgeVersion:3,homeDefinition:{kind:'between-worlds',notes:'私人设定'},chibiStudio:{home3D:figure,room:{state,img:token}}};
        const parts = [['fronthair','custom-hair'],['eyes','custom-eyes'],['mouth','custom-mouth'],['facemark','custom-mark'],['decor','custom-decor']].map(([categoryKey,id])=>({id,categoryKey,name:'自绘 PSD',src:token,shadowSrc:token,tintable:true,createdAt:123}));
        const secret = JSON.stringify({requests:[],secrets:[{id:'secret',text:'私人秘密'}]});
        const looks = [{id:'look',name:'我的滤镜',look:{preset:'dream',glow:.6,fringe:.2,vignette:.1,exposure:1.1}}];
        await seedStore('characters',[character]);
        await seedStore('user_profile',[{id:'me',name:'我',avatar:token,bio:'',chibiStudio:{home3D:figure},vrState:{chibi:{state,img:token}}}]);
        await seedStore('cc_custom_parts',parts);
        await seedStore('messages',[{id:902,charId:character.id,role:'user',content:record.text,metadata:{source:'home',homeRecordId:record.id}}]);
        await DB.saveAssetRaw('home_secrets_v1_home-owner',secret);
        localStorage.setItem(PHOTO_LOOK_LIBRARY_KEY,JSON.stringify(looks));
        localStorage.setItem('sully-home3d-quality','eco');
        const exported = await readLegacyFullData(), zip = new FakeZip(), tokens = new Set<string>();
        const manifest = await writeV2Backup(zip,exported as any,{onSerialized:s=>collectBlobRefs(s,tokens)});
        expect(tokens.has(token)).toBe(true);
        expect((await writeBlobsToZip(zip,tokens,getBlobForRef)).missing).toEqual([]);
        for(const store of ['characters','user_profile','cc_custom_parts','messages','assets']) await seedStore(store,[]);
        localStorage.clear();await deleteBlobRef(token);
        await restoreBlobsFromZip(zip,await readBlobsIndex(zip),restoreBlobRef);
        await DB.importFullData(await assembleV2Backup(zip,manifest) as any);
        expect((await DB.getRawStoreData('characters'))[0]).toMatchObject(character);
        expect(await DB.getUserProfile()).toMatchObject({chibiStudio:{home3D:figure},vrState:{chibi:{state,img:token}}});
        expect(await DB.getAssetRaw('home_secrets_v1_home-owner')).toBe(secret);
        expect((await DB.getRawStoreData('messages'))[0]).toMatchObject({metadata:{source:'home',homeRecordId:record.id}});
        expect(readPhotoLooks()).toEqual(looks);expect(localStorage.getItem('sully-home3d-quality')).toBe('eco');
        expect(new Uint8Array(await (await getBlobForRef(token))!.arrayBuffer())).toEqual(new Uint8Array([137,80,78,71]));
        // The same loader used by the 3D editor resolves restored IDs to real image bytes.
        const rendered = await loadCreatorPartsForRender();
        expect(rendered.map(p=>p.id).sort()).toEqual(parts.map(p=>p.id).sort());
        expect(rendered.every(p=>p.src==='data:image/png;base64,iVBORw=='&&p.shadowSrc===p.src)).toBe(true);
        expect(homeFigureSeed(figure.state,false)).toMatchObject(state);
    });
    it('聊天备注开关与相机成片在清库后完整恢复，不依赖原设备图片', async () => {
        const photo = new Blob([new Uint8Array([255, 216, 255, 217])], { type: 'image/jpeg' });
        const token = await putImageBlob(photo);
        await seedStore('characters', [
            { id: 'camera-on', name: '实际名称', description: '用户备注', chatShowRemark: true },
            { id: 'camera-off', name: '关闭备注', chatShowRemark: false },
        ]);
        await seedStore('messages', [{ id: 901, charId: 'camera-on', role: 'user', type: 'image', content: token }]);
        await seedStore('gallery', [{ id: 'camera-photo', url: token }]);
        const exported = await readLegacyFullData();
        const zip = new FakeZip(), tokens = new Set<string>();
        const manifest = await writeV2Backup(zip, exported as any, { onSerialized: s => collectBlobRefs(s, tokens) });
        expect(tokens.has(token)).toBe(true);
        expect((await writeBlobsToZip(zip, tokens, getBlobForRef)).missing).toEqual([]);
        for (const store of ['characters', 'messages', 'gallery']) await seedStore(store, []);
        await deleteBlobRef(token);
        expect(await getBlobForRef(token)).toBeNull();
        await restoreBlobsFromZip(zip, await readBlobsIndex(zip), restoreBlobRef);
        await DB.importFullData(await assembleV2Backup(zip, manifest) as any);
        const chars = await DB.getRawStoreData('characters');
        expect(chars.find((c: any) => c.id === 'camera-on')).toMatchObject({ name: '实际名称', description: '用户备注', chatShowRemark: true });
        expect(chars.find((c: any) => c.id === 'camera-off').chatShowRemark).toBe(false);
        expect((await DB.getRawStoreData('messages'))[0].content).toBe(token);
        expect((await DB.getRawStoreData('gallery'))[0].url).toBe(token);
        const restored = await getBlobForRef(token);
        expect(restored?.type).toBe('image/jpeg');
        expect(new Uint8Array(await restored!.arrayBuffer())).toEqual(new Uint8Array(await photo.arrayBuffer()));
    });
    it('跨分片 clear-and-add：所有片的数据都落库、不只剩最后一片（Finding 1）', async () => {
        await seedStore('gallery', [{ id: 'old', url: 'old' }]);
        const items = Array.from({ length: 5 }, (_, i) => ({ id: `g${i}`, url: `u${i}` }));

        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { galleryImages: items }, { limits: SMALL_SHARDS(2) });
        expect(manifest.stores.galleryImages.parts).toBe(3); // 5/2 → 3 片，确保真跨片

        const data = await assembleV2Backup(zip, manifest);
        await DB.importFullData(data as any);

        const ids = (await DB.getRawStoreData('gallery')).map((g: any) => g.id).sort();
        // 旧 'old' 被 clear、5 条全部还原（老的「逐片喂 importFullData」写法只会剩最后一片 → 这里会挂）
        expect(ids).toEqual(['g0', 'g1', 'g2', 'g3', 'g4']);
    });
    it('MCP 配置作为 v2 元数据完整组装并由全量导入恢复', async () => {
        const mcpLocal = {
            'aetheros.mcp.servers': '[{"id":"srv-test","name":"测试 MCP"}]',
            'aetheros.mcp.useNativeTools': 'false',
        };
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { mcpLocal } as any, {});
        const data: any = await assembleV2Backup(zip, manifest);
        expect(data.mcpLocal).toEqual(mcpLocal);
        localStorage.removeItem('aetheros.mcp.servers');
        localStorage.removeItem('aetheros.mcp.useNativeTools');
        await DB.importFullData(data);
        expect(localStorage.getItem('aetheros.mcp.servers')).toBe(mcpLocal['aetheros.mcp.servers']);
        expect(localStorage.getItem('aetheros.mcp.useNativeTools')).toBe('false');
        localStorage.removeItem('aetheros.mcp.servers');
        localStorage.removeItem('aetheros.mcp.useNativeTools');
    });

    // ─── 主动消息 2.0 的全局配置 ───
    // 它存在独立的 ActiveMsg 库里，不在主库那份 store 清单内。曾经整份漏在备份外：
    // 同一台设备上恢复看不出问题（那个库没被动过），换设备就是 Worker 地址、共享密钥、
    // 一键部署生成的 master key 全丢，主动消息和即时对话得从头配。
    it('主动消息 2.0 全局配置随备份往返：Worker 地址与 master key 都回得来', async () => {
        await ActiveMsgStore.saveGlobalConfig({
            userId: 'u-amsg-roundtrip',
            workerUrl: 'https://amsg.example.workers.dev',
            serverToken: 'token-abc',
            masterKey: 'master-key-xyz',
            initializedAt: 1700000000000,
            instantChatEnabled: true,
        });

        // 勾了「包含后端连接」才带走（默认不带，见下面那条守卫）
        const exported = await readLegacyFullData({ includeBackendConnection: true });
        expect(exported.amsg2GlobalConfig?.workerUrl).toBe('https://amsg.example.workers.dev');

        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { ...exported } as any, {});
        const data: any = await assembleV2Backup(zip, manifest);

        // 换设备 / 清了浏览器数据：这台机器上什么都没配过
        await ActiveMsgStore.saveGlobalConfig({
            userId: '', workerUrl: '', serverToken: undefined,
            masterKey: undefined, initializedAt: undefined, instantChatEnabled: undefined,
        });
        expect((await ActiveMsgStore.getGlobalConfig()).workerUrl).toBe('');

        await DB.importFullData(data, { allowBackendConnection: true });

        const restored = await ActiveMsgStore.getGlobalConfig();
        expect(restored.workerUrl).toBe('https://amsg.example.workers.dev');
        expect(restored.serverToken).toBe('token-abc');
        // master key 一换，之前加密进 D1 的任务就全解不开，而 worker 里的值读不回来
        expect(restored.masterKey).toBe('master-key-xyz');
        expect(restored.userId).toBe('u-amsg-roundtrip');
        expect(restored.initializedAt).toBe(1700000000000);
        expect(restored.instantChatEnabled).toBe(true);
    });

    it('instantChatSupported 不随备份还原：留空等重新探一次，不照抄过期结论', async () => {
        await ActiveMsgStore.saveGlobalConfig({
            workerUrl: 'https://amsg.example.workers.dev',
            instantChatSupported: false, // 备份那会儿那台 Worker 还是旧版
        });
        const exported = await readLegacyFullData({ includeBackendConnection: true });

        // 这台机器上的 Worker 早就更新过了
        await ActiveMsgStore.saveGlobalConfig({ workerUrl: '', instantChatSupported: true });
        await DB.importFullData({ ...exported } as any, { allowBackendConnection: true });

        // 照抄回 false 会把即时对话白挡在门外，直到用户手动去重开开关
        expect((await ActiveMsgStore.getGlobalConfig()).instantChatSupported).toBeUndefined();
    });

    // 备份是会被分享出去的：带上后端连接就等于把自己那台 Worker 的钥匙一起发了——
    // 对方的 App 会静默连上来，把 ta 的 API 凭据和聊天上下文写进你的 D1，而 ta 手里的
    // 主密钥能解开你那台机器上所有的密文。所以默认不带，要带得用户自己勾。
    it('默认导出不带后端连接：地址 / 密钥 / 用户 id 一样都不在备份里', async () => {
        await ActiveMsgStore.saveGlobalConfig({
            userId: 'u-secret',
            workerUrl: 'https://amsg.example.workers.dev',
            serverToken: 'token-abc',
            masterKey: 'master-key-xyz',
            instantChatEnabled: true,
        });

        const exported = await readLegacyFullData();
        const config: any = exported.amsg2GlobalConfig;

        expect(config?.workerUrl).toBeUndefined();
        expect(config?.serverToken).toBeUndefined();
        expect(config?.masterKey).toBeUndefined();
        expect(config?.userId).toBeUndefined();
        // 开关这类无害的偏好照旧跟着走
        expect(config?.instantChatEnabled).toBe(true);
    });

    // 老备份里带着这几样，而导入的人未必知道这份文件是谁的。不点头就只还原开关。
    it('导入不点头就不连后端：本机原有的连接也不会被顶掉', async () => {
        await ActiveMsgStore.saveGlobalConfig({
            userId: 'u-mine',
            workerUrl: 'https://mine.example.workers.dev',
            masterKey: 'my-key',
        });

        await DB.importFullData({
            amsg2GlobalConfig: {
                userId: 'u-theirs',
                workerUrl: 'https://theirs.example.workers.dev',
                serverToken: 'their-token',
                masterKey: 'their-key',
                instantChatEnabled: false,
            },
        } as any);

        const after = await ActiveMsgStore.getGlobalConfig();
        expect(after.workerUrl).toBe('https://mine.example.workers.dev');
        expect(after.masterKey).toBe('my-key');
        expect(after.userId).toBe('u-mine');
        // 非连接类的偏好照常还原
        expect(after.instantChatEnabled).toBe(false);
    });

    it('没配过 Worker、开关也都是默认的用户：备份里干脆不出现这一项', async () => {
        await ActiveMsgStore.saveGlobalConfig({ workerUrl: '', masterKey: undefined, instantChatEnabled: undefined, cloudGen: undefined });
        const exported = await readLegacyFullData();
        expect(exported.amsg2GlobalConfig).toBeUndefined();
    });

    it.each(['旧', '新'])('%s单用户媒体包只补本人同版桌宠的缺图，档案和新造型不会回退', async version => {
        const local = {id:'me',name:'当前用户',bio:'现有简介',avatar:'',vrState:{enabled:true,currentRoom:'新房间',chibi:{img:''}}};
        const slot = {updatedAt:7,project:{color:'蓝',art:''},img:''};
        const incoming = {updatedAt:7,project:{color:'红',art:'data:image/png;base64,QUJD'},img:'blobref:pic'};
        const profile = {...local,name:'旧名字',bio:'旧简介',avatar:'原头像',
            vrState:{enabled:false,currentRoom:'旧房间',chibi:{img:'原手办'}},chibiStudio:{vectorPet:incoming}};
        const backup = {mediaAssets:[],collaborationBackupMode:'media_only',
            ...(version==='旧'?{userProfile:profile}:{userProfileMedia:userProfileMedia(profile)})};
        const archive = new JSZip();
        await writeV2Backup(archive,backup);
        const zip = await JSZip.loadAsync(await archive.generateAsync({type:'uint8array'}));
        const manifest = JSON.parse(await zip.file('manifest.json')!.async('string'));
        if (version==='新') {
            const metadata = await zip.file('metadata.json')!.async('string');
            expect(metadata).not.toMatch(/旧名字|旧简介|旧房间|color/);
            expect(JSON.parse(metadata).userProfile).toBeUndefined();
        }
        const restore = async () => DB.importFullData(await assembleV2Backup(zip,manifest) as any);
        await seedStore('user_profile',[{...local,chibiStudio:{vectorPet:slot}}]);
        await restore();
        expect(await DB.getUserProfile()).toMatchObject({name:local.name,bio:local.bio,avatar:'原头像',
            vrState:{enabled:true,currentRoom:'新房间',chibi:{img:'原手办'}},
            chibiStudio:{vectorPet:{...incoming,project:{...incoming.project,color:'蓝'}}}});
        const updated = {...slot,updatedAt:8};
        await seedStore('user_profile',[{...local,chibiStudio:{vectorPet:updated}}]);
        await restore();
        expect((await DB.getUserProfile())?.chibiStudio?.vectorPet).toEqual(updated);
        await seedStore('user_profile',[local]);
        await restore();
        expect((await DB.getUserProfile())?.chibiStudio?.vectorPet).toBeUndefined();
    });

    it('media_only 补丁：文字角色字段 + 文字消息存活，只有媒体被更新（R4·F1）', async () => {
        await seedStore('characters', [{ id: 'c1', name: 'Alice', bio: 'text-bio', avatar: 'old-avatar' }]);
        await seedStore('messages', [
            { id: 1, charId: 'c1', type: 'text', content: 'hello' },
            { id: 2, charId: 'c1', role: 'user', timestamp: 10, type: 'image', content: '' },
        ]);

        // media_only 形状：没有 characters 字段（关键！），只有 mediaAssets + 过滤后的 image 消息
        const backupData = {
            mediaAssets: [{
                charId: 'c1',
                avatar: 'new-avatar',
                companionAvatar: { version: 1, source: 'upload', imageRef: 'blobref:static-companion' },
                companionTouchSettings: {
                    enabledZones: ['head'],
                    reactions: { head: [{ id: 'touch-1', text: '别揉乱啦', performance: { emotion: 'happy', gesture: 'idle' }, voiceAssetId: 'companion-touch-voice:c1:pack:head:0' }] },
                    touchPresets: [{
                        id: 'touch-preset-1',
                        name: '摸头',
                        enabledZones: ['head'],
                        reactions: { head: [{ id: 'touch-1', text: '别揉乱啦', performance: { emotion: 'happy', gesture: 'idle' }, voiceAssetId: 'companion-touch-voice:c1:pack:head:0' }] },
                        createdAt: 1,
                        updatedAt: 1,
                    }],
                    activeTouchPresetId: 'touch-preset-1',
                },
                backgrounds: {},
            }],
            messages: [
                { id: 2, charId: 'c1', role: 'user', timestamp: 10, type: 'image', content: 'img' },
                {
                    id: 3,
                    charId: 'c1',
                    role: 'user',
                    type: 'text',
                    content: 'video turn',
                    metadata: { source: 'call', callSessionId: 'call-1', cameraSnapshotExpired: true },
                },
            ],
        };
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, backupData, {});
        const data = await assembleV2Backup(zip, manifest);
        expect('characters' in data).toBe(false); // 没有 characters → importFullData 走 patch、不破坏性清

        await DB.importFullData(data as any);

        const c1 = (await DB.getRawStoreData('characters')).find((c: any) => c.id === 'c1');
        expect(c1.name).toBe('Alice');        // 文字字段存活
        expect(c1.bio).toBe('text-bio');      // 文字字段存活
        expect(c1.avatar).toBe('new-avatar'); // 媒体被 patch
        expect(c1.companionAvatar).toEqual({ version: 1, source: 'upload', imageRef: 'blobref:static-companion' });
        expect(c1.companionTouchSettings.activeTouchPresetId).toBe('touch-preset-1');
        expect(c1.companionTouchSettings.touchPresets[0].reactions.head[0].voiceAssetId)
            .toBe('companion-touch-voice:c1:pack:head:0');
        const messages = await DB.getRawStoreData('messages');
        expect(messages.map(m => [m.id, m.content])).toEqual([[1, 'hello'], [2, 'img']]);
    });

    it('空数组按 shape 还原：clear-and-add 清、merge 不动、单例省略不动（test 9）', async () => {
        await seedStore('gallery', [{ id: 'gold', url: 'x' }]);          // clear-and-add 目标
        await seedStore('themes', [{ id: 'told', name: 'old-theme' }]);  // merge 目标
        await seedStore('user_profile', [{ id: 'me', name: 'OldUser' }]); // 单例目标

        // galleryImages 空数组（clear-and-add → 清）、customThemes 空数组（merge → 不动）、
        // 不含 userProfile（单例省略 → 不动）
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { galleryImages: [], customThemes: [] }, {});
        const data = await assembleV2Backup(zip, manifest);
        await DB.importFullData(data as any);

        expect(await DB.getRawStoreData('gallery')).toEqual([]);                                    // 被清
        expect((await DB.getRawStoreData('themes')).map((t: any) => t.id)).toEqual(['told']);       // merge 空 → 保留
        expect((await DB.getRawStoreData('user_profile')).map((u: any) => u.name)).toEqual(['OldUser']); // 省略 → 保留
    });

    it('聊天装扮随备份走：角色 chatFineTune 与主题微调字段 v2 往返不丢', async () => {
        // 收官回归钉子：全局微调（OSTheme 七字段 + 表情包大小）走 metadata.json 的 theme 整包，
        // 角色级覆盖（char.chatFineTune）随 characters store 整对象 clear-and-add——两头都不许丢。
        const char = {
            id: 'ft1', name: '小调', avatar: '',
            chatFineTune: { enabled: true, chatBubbleFontSize: 15, chatAvatarVisibility: 'hide_ai' },
        };
        const theme = { timeContractPinnedCovers:{all:'day',c1:'event'},launcherWidgetInstances:{'widget:calendar':{config:{scope:'c1'}},'widget:anniversary':{config:{style:'classic'}}}, chatAvatarVisibility: 'hide_both', chatSnapToEdge: true, chatBubbleLineHeight: 1.5, chatEmojiSize: 'large' };
        // 分角色聊天头像（URL 形态）随 user_profile 单例走；data: 形态在 full/media 模式
        // 走 assets 抽取回填（restoreAssetsInPlace），text_only 剥掉——与整体头像同规则。
        const userProfile = { name: 'me', avatar: 'https://img.example/me.png', bio: '', perCharAvatars: { ft1: 'https://img.example/me-ft1.png' } };

        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { characters: [char], theme, userProfile } as any, {});
        const data: any = await assembleV2Backup(zip, manifest);

        // theme 是非数组字段 → 原样拼回（导入端 OSContext 直接拿它 updateTheme）
        expect(data.theme).toEqual(theme);

        await DB.importFullData(data);
        const restored = (await DB.getRawStoreData('characters')).find((c: any) => c.id === 'ft1');
        expect(restored.chatFineTune).toEqual(char.chatFineTune);
        const profile = (await DB.getRawStoreData('user_profile'))[0];
        expect(profile.perCharAvatars).toEqual(userProfile.perCharAvatars);
    });

    it('AI 原文范围设置随角色备份完整往返', async () => {
        const char = {
            id: 'ctx1',
            name: '上下文角色',
            avatar: '',
            description: '',
            systemPrompt: '',
            memories: [],
            contextRangePolicyVersion: 1,
            contextRangeMode: 'manual',
            contextLimit: 1200,
            contextUserStartMessageId: 345,
            memoryPalaceWaterline: {
                preset: 'custom',
                hotZoneSize: 80,
                bufferThreshold: 30,
            },
        };
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { characters: [char] } as any, {});
        const data = await assembleV2Backup(zip, manifest);

        await DB.importFullData(data as any);

        const restored = (await DB.getRawStoreData('characters')).find((c: any) => c.id === 'ctx1');
        expect(restored).toMatchObject({
            contextRangePolicyVersion: 1,
            contextRangeMode: 'manual',
            contextLimit: 1200,
            contextUserStartMessageId: 345,
            memoryPalaceWaterline: {
                preset: 'custom',
                hotZoneSize: 80,
                bufferThreshold: 30,
            },
        });
    });

    it('不支持的 formatVersion（如未来 v4）在组装阶段 abort，DB 未发生任何写（test 12）', async () => {
        await seedStore('gallery', [{ id: 'keep', url: 'x' }]);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { galleryImages: [{ id: 'new' }] }, {});
        const v4 = { ...manifest, formatVersion: 4 };
        await expect(assembleV2Backup(zip, v4)).rejects.toThrow(/不支持的备份格式版本/);
        // 从没调用 importFullData → gallery 原样
        expect((await DB.getRawStoreData('gallery')).map((g: any) => g.id)).toEqual(['keep']);
    });

    it('缺分片在组装阶段 abort，DB 未发生任何写（test 8）', async () => {
        await seedStore('gallery', [{ id: 'keep', url: 'x' }]);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { galleryImages: [{ id: 'a' }, { id: 'b' }] }, { limits: SMALL_SHARDS(1) });
        zip.files.delete(shardFileName('galleryImages', 1)); // 删掉第二片
        await expect(assembleV2Backup(zip, manifest)).rejects.toThrow(/中止导入/);
        expect((await DB.getRawStoreData('gallery')).map((g: any) => g.id)).toEqual(['keep']);
    });
});

const LARGE_VECTOR_COUNT = 4500;
const LARGE_VECTOR_DIMENSIONS = 1024;

function largeVectorMeta(row: number) {
    return {
        memoryId: `memory_${row}`,
        charId: `char_${row % 3}`,
        dimensions: LARGE_VECTOR_DIMENSIONS,
        model: row % 2 === 0 ? 'BAAI/bge-m3' : 'Pro/BAAI/bge-m3',
    };
}

function makeLargeVector(row: number): Float32Array {
    const vector = new Float32Array(LARGE_VECTOR_DIMENSIONS);
    for (let d = 0; d < vector.length; d++) {
        vector[d] = (((row * 31 + d * 17) % 1009) - 504) / 504;
    }
    return vector;
}

function updateVectorDigest(
    hash: ReturnType<typeof createHash>,
    meta: ReturnType<typeof largeVectorMeta>,
    bytes: Uint8Array,
) {
    hash.update(`${meta.memoryId}\0${meta.charId}\0${meta.dimensions}\0${meta.model}\0`);
    hash.update(bytes);
}

function numericMemoryOrder(a: { memoryId: string }, b: { memoryId: string }) {
    return Number(a.memoryId.slice('memory_'.length)) - Number(b.memoryId.slice('memory_'.length));
}

async function seedLargeVectorLibrary(): Promise<string> {
    const expected = createHash('sha256');
    const db = await openDB();
    const CHUNK_SIZE = 25;
    for (let start = 0; start < LARGE_VECTOR_COUNT; start += CHUNK_SIZE) {
        await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(['memory_nodes', 'memory_vectors'], 'readwrite');
            const nodeStore = tx.objectStore('memory_nodes');
            const vectorStore = tx.objectStore('memory_vectors');
            const end = Math.min(start + CHUNK_SIZE, LARGE_VECTOR_COUNT);
            for (let row = start; row < end; row++) {
                const meta = largeVectorMeta(row);
                const f32 = makeLargeVector(row);
                const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
                updateVectorDigest(expected, meta, bytes);
                nodeStore.put({
                    id: meta.memoryId,
                    charId: meta.charId,
                    content: `第 ${row} 条记忆`,
                    room: 'living_room',
                    tags: [],
                    importance: 5,
                    embedded: true,
                    createdAt: row,
                    lastAccessedAt: row,
                    accessCount: 0,
                });
                vectorStore.put({
                    ...meta,
                    // 两种历史存储形态各占一半，确保 number[] 与 Uint8Array 都逐字节无损。
                    vector: row % 2 === 0 ? Array.from(f32) : bytes,
                });
            }
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
            tx.onabort = () => reject(tx.error);
        });
    }
    return expected.digest('hex');
}

function digestStoredVectors(vectors: any[]): string {
    const hash = createHash('sha256');
    for (const vector of [...vectors].sort(numericMemoryOrder)) {
        const f32 = vector.vector instanceof Float32Array
            ? vector.vector
            : vector.vector instanceof Uint8Array
                ? new Float32Array(vector.vector.buffer, vector.vector.byteOffset, vector.vector.byteLength >>> 2)
                : new Float32Array(vector.vector);
        updateVectorDigest(
            hash,
            {
                memoryId: vector.memoryId,
                charId: vector.charId,
                dimensions: vector.dimensions,
                model: vector.model,
            },
            new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength),
        );
    }
    return hash.digest('hex');
}

describe('v2 真实链路：向量二进制旁路', () => {
    it('4500×1024 真 ZIP → importFullData → 检索读取：数量、关联、元数据和全部 Float32 字节零变化', async () => {
        const expectedDigest = await seedLargeVectorLibrary();
        const sourceNodes = await DB.getRawStoreData('memory_nodes');

        const zip = createLegacyArchive();
        const prewrittenVectors = await streamBackupVectors(zip);
        expect(prewrittenVectors).toEqual({ count: LARGE_VECTOR_COUNT, byteLength: LARGE_VECTOR_COUNT * LARGE_VECTOR_DIMENSIONS * 4 });
        await writeV2Backup(zip, { memoryNodes: sourceNodes }, { prewrittenVectors, mode: 'text_only' });
        const loaded = await JSZip.loadAsync(await (await zip.generateBlob()).arrayBuffer(), { checkCRC32: true });
        const manifest = JSON.parse(await loaded.file('manifest.json')!.async('string'));
        const data: any = await assembleV2Backup(loaded as any, manifest);

        expect(data.memoryVectors).toHaveLength(LARGE_VECTOR_COUNT);
        expect(data.memoryNodes).toHaveLength(LARGE_VECTOR_COUNT);
        // 每条必须是独立 buffer；否则写入 IDB 时可能把整根 17.6 MiB bin 为每条重复克隆。
        expect(new Set(data.memoryVectors.map((v: any) => v.vector.buffer)).size).toBe(LARGE_VECTOR_COUNT);

        await seedStore('memory_nodes', [{ id: 'stale', charId: 'stale', content: '应被清除' }]);
        await seedStore('memory_vectors', [{
            memoryId: 'stale', charId: 'stale', dimensions: 1, model: 'old', vector: new Uint8Array(4),
        }]);
        await DB.importFullData(data);

        const restoredNodes = await DB.getRawStoreData('memory_nodes');
        const restoredRaw = await DB.getRawStoreData('memory_vectors');
        expect(restoredNodes).toHaveLength(LARGE_VECTOR_COUNT);
        expect(restoredRaw).toHaveLength(LARGE_VECTOR_COUNT);
        expect(restoredRaw.every((v: any) => v.vector instanceof Uint8Array)).toBe(true);
        expect(digestStoredVectors(restoredRaw)).toBe(expectedDigest);

        const nodeById = new Map(restoredNodes.map((node: any) => [node.id, node]));
        for (const vector of restoredRaw) {
            expect(nodeById.get(vector.memoryId)?.charId).toBe(vector.charId);
        }

        // 再走实际检索侧公开读取 API：应解码成 Float32Array，仍与导出前全量哈希相同。
        const searchSideVectors = (
            await Promise.all(['char_0', 'char_1', 'char_2'].map(charId => MemoryVectorDB.getAllByCharId(charId)))
        ).flat();
        expect(searchSideVectors).toHaveLength(LARGE_VECTOR_COUNT);
        expect(searchSideVectors.every(v => v.vector instanceof Float32Array)).toBe(true);
        expect(digestStoredVectors(searchSideVectors)).toBe(expectedDigest);
    }, 30_000);

    it('向量 clear-once：目标独有的旧向量被清、备份的向量落库、逐值一致（test 10 + 二进制往返）', async () => {
        // 目标已有 vA、vB（存储形态 Uint8Array）
        const toU8 = (vals: number[]) => { const f = new Float32Array(vals); return new Uint8Array(f.buffer, f.byteOffset, f.byteLength); };
        await seedStore('memory_vectors', [
            { memoryId: 'vA', charId: 'c1', dimensions: 4, vector: toU8([9, 9, 9, 9]) },
            { memoryId: 'vB', charId: 'c1', dimensions: 4, vector: toU8([8, 8, 8, 8]) },
        ]);

        // 备份只含 vA（新值）+ vC，不含 vB
        const payload = encodeVectorsForBackup([
            { memoryId: 'vA', charId: 'c1', vector: toU8([1, 2, 3, 4]) },
            { memoryId: 'vC', charId: 'story-theater:backup-entry', vector: toU8([5, 6, 7, 8]) },
        ]);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, { memoryNodes: [{ id: 'n1' }] }, { vectors: payload });
        const data = await assembleV2Backup(zip, manifest);
        await DB.importFullData(data as any);

        const stored = await DB.getRawStoreData('memory_vectors');
        const byId = new Map(stored.map((v: any) => [v.memoryId, v]));
        // vB 被清（走 importFullData 的 clearStore，不是 saveMany upsert 旁路）
        expect([...byId.keys()].sort()).toEqual(['vA', 'vC']);
        // 逐值一致，且 vA 是新值不是旧值
        expect(vecValues(byId.get('vA'))).toEqual([1, 2, 3, 4]);
        expect(vecValues(byId.get('vC'))).toEqual([5, 6, 7, 8]);
        expect(byId.get('vC').charId).toBe('story-theater:backup-entry');
        // 落库形态是 Uint8Array（紧凑存储）
        expect(byId.get('vA').vector).toBeInstanceOf(Uint8Array);
    });

    it('遗留 number[] 向量导出 v2、再导入逐值一致（R4·F4 / test 18）', async () => {
        // 老数据：vector 还是 raw number[]（未迁移成 Uint8Array）
        await seedStore('memory_vectors', [
            { memoryId: 'legacy1', charId: 'c1', dimensions: 4, vector: [0.11, 0.22, 0.33, 0.44] },
        ]);

        // 导出走和 OSContext 完全相同的归一化函数
        const raw = await DB.getRawStoreData('memory_vectors');
        const payload = encodeVectorsForBackup(raw);
        const zip = new FakeZip();
        const manifest = await writeV2Backup(zip, {}, { vectors: payload });
        expect(manifest.vectors).toEqual({ count: 1, byteLength: 16 });

        await seedStore('memory_vectors', []); // 清空目标，证明是从备份还原
        const data = await assembleV2Backup(zip, manifest);
        await DB.importFullData(data as any);

        const stored = await DB.getRawStoreData('memory_vectors');
        expect(stored).toHaveLength(1);
        expect(stored[0].memoryId).toBe('legacy1');
        const vals = vecValues(stored[0]);
        expect(vals).toEqual([
            expect.closeTo(0.11, 6), expect.closeTo(0.22, 6), expect.closeTo(0.33, 6), expect.closeTo(0.44, 6),
        ]);
    });
});

describe('v3 blob 旁路：令牌原样进包、二进制随包、按原 id 还原', () => {
    // v2 时代 songs 掉出 resolveBlobRefsDeep 名单会导出死令牌，专门有条源码锚守卫。
    // v3 的收集不走名单（onSerialized 从落包文本里提令牌），那类「漏名单」缺陷在结构上
    // 不存在了；这里改钉三件事：令牌保真（旧行为解析成 data: 时这条会红）、字节保真、
    // 嵌套 JSON 字符串里的令牌照样被收集（免名单的核心承诺）。
    const TINY_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

    it('songs 封面令牌导出后原样保留，blobs/* 按原 id 还原出同字节同 mime', async () => {
        const token = await putImageBlob(dataUrlToBlob(TINY_PNG));
        await seedStore('songs', [{ id: 'song-cover-1', title: '封面测试曲', coverImage: token }]);

        // 导出：与 OSContext 相同的三步 —— onSerialized 收集令牌、写分片、写 blobs 旁路
        const rawData: any[] = await DB.getRawStoreData('songs');
        const zip = new FakeZip();
        const tokens = new Set<string>();
        const manifest = await writeV2Backup(zip, { songs: rawData } as any, {
            onSerialized: s => collectBlobRefs(s, tokens),
        });
        expect(tokens.has(token)).toBe(true);
        const { written, missing } = await writeBlobsToZip(zip, tokens, getBlobForRef);
        expect({ written, missing }).toEqual({ written: 1, missing: [] });

        // 组装：令牌一字不改地回来（v2 旧行为会把它解析成 data:，这条立刻红）
        const data: any = await assembleV2Backup(zip, manifest);
        const song = data.songs.find((s: any) => s.id === 'song-cover-1');
        expect(song.coverImage).toBe(token);

        // 还原：索引校验通过，按原令牌 id 交回 Blob，字节与原图逐一致、mime 保真
        const entries = await readBlobsIndex(zip);
        expect(entries).toHaveLength(1);
        const restored = new Map<string, Blob>();
        await restoreBlobsFromZip(zip, entries, async (tk, blob) => { restored.set(tk, blob); });
        const blob = restored.get(token)!;
        expect(blob.type).toBe('image/png');
        expect(new Uint8Array(await blob.arrayBuffer()))
            .toEqual(new Uint8Array(await dataUrlToBlob(TINY_PNG).arrayBuffer()));
    });

    it('令牌藏在嵌套 JSON 字符串里（assets 表的预设行形态）也会被收集进旁路', async () => {
        const token = await putImageBlob(dataUrlToBlob(TINY_PNG));
        // 模拟 assets 表里 appearance_preset_* 行：值是 stringify 过的 JSON，令牌在字符串内部
        const rows = [{ id: 'appearance_preset_x', data: JSON.stringify({ theme: { wallpaper: token } }) }];
        const zip = new FakeZip();
        const tokens = new Set<string>();
        await writeV2Backup(zip, { assets: rows } as any, { onSerialized: s => collectBlobRefs(s, tokens) });
        expect(tokens.has(token)).toBe(true);
    });

    it('令牌对应 Blob 已丢：跳过并计入 missing，不落索引文件（与无 blob 的包同形）', async () => {
        const zip = new FakeZip();
        const { written, missing } = await writeBlobsToZip(
            zip, ['blobref:b_gone_0_aaaaaa'], async () => null);
        expect({ written, missing }).toEqual({ written: 0, missing: ['blobref:b_gone_0_aaaaaa'] });
        expect(zip.file(BLOBS_INDEX_FILE)).toBeNull();
        expect(await readBlobsIndex(zip)).toEqual([]); // 读端把它当 v2 老包，安静走老路
    });

    it('索引声明的 blob 文件缺失 → 写库前 abort', async () => {
        const zip = new FakeZip();
        zip.file(BLOBS_INDEX_FILE, JSON.stringify([{ id: 'b_x_0_aaaaaa', type: 'image/png', size: 3 }]));
        await expect(readBlobsIndex(zip)).rejects.toThrow(/blobs\/b_x_0_aaaaaa/);
    });

    it('blob 字节数与索引声明不符（截断包）→ 还原中止', async () => {
        const zip = new FakeZip();
        zip.file('blobs/b_y_0_aaaaaa', new Uint8Array([1, 2]));
        zip.file(BLOBS_INDEX_FILE, JSON.stringify([{ id: 'b_y_0_aaaaaa', type: 'image/png', size: 3 }]));
        const entries = await readBlobsIndex(zip);
        await expect(restoreBlobsFromZip(zip, entries, async () => {})).rejects.toThrow(/截断/);
    });
});
