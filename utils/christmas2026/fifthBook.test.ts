import { describe, expect, it } from 'vitest';
import type { CharacterProfile, SpecialMomentRecord, UserProfile } from '../../types';
import type { ChristmasReturnPayload } from '../../components/events/christmas/ChristmasVigilEvent';
import { places } from '../../components/events/christmas/fifth/catalog';
import { sampleShop } from '../../components/events/christmas/fifth/fifthSamples.testdata';
import { point, recordMark, restoreSheet, strokeLimit, type Drawing } from '../../components/events/christmas/fifth/marks';
import { handSketch } from '../../components/events/christmas/fifth/handArt';
import { squareBounds } from '../../components/events/christmas/window/glassView';
import { createChristmasEventChatCard } from '../christmasChatCard';
import { openBackupZip } from '../backupZipReader';
import { stripSensitiveCardFields } from '../characterCard';
import { DB, openSpaceDB } from '../db';
import { exportUserSpaces, importUserSpaces } from '../userSpaceBackup';
import { cloneCharacterForSpace, commitSpaceRows, readSpaceStore } from '../userSpaceData';
import { saveUserSpaces } from '../userSpaces';
import { canVisit, fifthLaneOf, finishNight, makeNight, nextStop, openMarketNight, readAlbum, readSavedNight, resumeNightRoute, saveAlbum, type Album, type Night } from './fifthBook';
import { createChristmasFallbackBundle } from './prompts';
import { completedChristmasRecord, readChristmasReplay } from './records';

const role: CharacterProfile = { id: 'fifth-role', name: '小灯', memories: [], avatar: '', description: '', systemPrompt: '' };
const guest: UserProfile = { name: '云朵', avatar: '', bio: '' };
const other = { ...guest, name: '棉花' };
const lane = fifthLaneOf(role, guest), another = fifthLaneOf(role, other);
const empty: Album = { version: 1, past: [] };

function fixture() {
    const drawing: Drawing = [{ by: 'me', paths: [[point(.01, .75), point(.4, .3), point(.66, .84)]] }];
    drawing.push({ by: 'partner', paths: [[point(.6, .3), point(.7, .45)]] });
    drawing.push(recordMark(handSketch(restoreSheet(drawing), '垂耳兔', 340, squareBounds)));
    const active: Night = {
        ...openMarketNight(lane), retryCount: 2, stage: 'draw', stopped: true, attempted: [1, 2, 3, 4], failed: [3], issues:{3:{code:'rate',status:429}},
        plan: { shop: ['p1z2'], portrait: ['p2z3'], cinema: [], awards: [], theatre: [], letter: Array.from({length:12}, (_,i)=>'p3z'+i),
            year: Array.from({length:36},(_,i)=>'p4z'+i),ideas:{cinema:'一条小鱼要去海边试镜。'} },
        visited: [...places], items: Object.fromEntries(places.map(k => [k, sampleShop(k, true).title])),
        shops: Object.fromEntries(places.map(k => [k, sampleShop(k, true)])),
        opening:'看票背。',greeting:'烤栗子。',giftReply:'你给我的？',exchanged:true,banter:['接着画。'],
        chats:{shop:{whisper:'好看吗？',tease:'一般。',comeback:'真挑。',side:'包上。',playAlong:'全包？',outside:'你的找零呢？'}},
        jokes:{shop:'side'},faces:{greeting:'happy','shop.playAlong':'眨眼',wish:'shy'},
        gift: '纸折的树', ornament: '铃铛', drawing,
        parcel: { present: '小银铃', reaction: '把树放这里吧。', letter: '云朵，\n今年冬天，我还记得那只纸船。' },
        midnight: { narration: ['灯光映在窗上。', '有一颗星星。'], question:'这份孤独让你感到什么？',choices:['恐惧','悲伤','幸福','意义匪浅','……','我在过圣诞呢！！！'],replies:['先停在这一秒。','雪还在慢慢落。','把这暖意留住。','它确有重量。','安静一会儿。','好，不打扰你过节。'],wake: '看外面。', wish: '圣诞快乐。' },
    };
    let album = empty;
    for (let n = 1; n <= 5; ++n) album = finishNight(album, { ...active, id: 'night-' + n, sent: n === 4,
        parcel:{...active.parcel!,letter:n===1?'那天的纸船。'.repeat(2400)+'\n小灯':active.parcel!.letter+'\n第'+n+'封'} });
    album = { ...album, active };
    const peer: Album = { ...empty, active: makeNight(another, false, true) };
    const older: SpecialMomentRecord = { content: '旧版守夜', timestamp: 55, customData: {
        windowV1: { [lane]: { version: 1, past: [], humor: 'gentle' } },
        dateBook: { routes: {}, glass: { userPrayerText: '旧窗画' } }, snowFilm: { routes: {}, draft: { id: '旧电影' } },
    } };
    const record = saveAlbum(saveAlbum(older, another, peer), lane, album);
    const character = { ...role, specialMomentRecords: { christmas_2026: record, valentine_2026: { timestamp: 1, content: '另一个节日' } } };
    return { active, album, peer, older, record, character };
}

describe('第五分钟 · 角色存档与回看', () => {
    it('旧版跳到咖啡馆或读信的进度先补齐缺的店，仍保留原稿、礼物、笔迹和请求次数',()=>{
        const {active} = fixture();
        for(const stage of ['cafe','unwrap','letter'] as const){
            const old:Night={...active,stage,visited:['cinema','shop'],items:{cinema:'电影票',shop:'收据'},exchanged:stage!=='cafe'};
            const record=saveAlbum(undefined,lane,{...empty,active:old});
            const next=resumeNightRoute(readAlbum(record,lane).active!);
            expect(next).toEqual({...old,stage:'street'});
            expect(nextStop(next.visited)).toBe('portrait');
            expect(canVisit(next.visited,'cinema')).toBe(true);
            expect(canVisit(next.visited,'cafe')).toBe(false);
            expect(resumeNightRoute({...old,visited:[...places]}).stage).toBe(stage);
            expect(old.stage).toBe(stage);
        }
    });

    it('画窗和结局不断档，旧收藏即使没有纪念品也能按票根重读',()=>{
        const {active}=fixture();
        for(const stage of ['draw','count','black','return','fireworks','album'] as const){
            const old={...active,stage,visited:[],items:{}};
            expect(resumeNightRoute(old)).toBe(old);
            if(stage==='album'){
                const record=saveAlbum(undefined,lane,{...empty,past:[old]});
                expect(readSavedNight(record,lane,old.id)?.parcel).toEqual(active.parcel);
            }
        }
    });

    it('分享角色卡与跨空间继承角色不带走旧身份的来信、笔迹或未完成进度', () => {
        const { character, album } = fixture();
        expect(stripSensitiveCardFields(character).specialMomentRecords).toBeUndefined();
        expect(cloneCharacterForSpace(character, 'copy').specialMomentRecords).toBeUndefined();
        expect(readAlbum(character.specialMomentRecords.christmas_2026, lane)).toEqual(album);
    });

    it('两位访客的进度分开，单独清空时保留另一位访客和老版本，原档不变', () => {
        const { record, album, peer, older } = fixture();
        expect(lane).not.toBe(another);
        expect(readAlbum(record, lane)).toEqual(album);
        expect(readAlbum(record, another)).toEqual(peer);
        expect(peer.active).toMatchObject({ online: false, memory: false });
        expect(readAlbum(record, fifthLaneOf({ ...role, userPersona: { appearance: '雪人' } }, guest))).toEqual(empty);
        expect(fifthLaneOf(role, { ...guest, name: '🐱' })).not.toBe(fifthLaneOf(role, { ...guest, name: '🐭' }));
        const cleared = saveAlbum(record, lane, empty);
        expect(readAlbum(cleared, lane)).toEqual(empty);
        expect(readAlbum(cleared, another)).toEqual(peer);
        expect(cleared).toMatchObject(older);
        expect(readAlbum(record, lane)).toEqual(album);
    });

    it('无效诊断不会遮掉已保存的节目，也不会进入复制或历史',()=>{
        const {active,album}=fixture();
        const imported=JSON.parse(JSON.stringify(active));
        imported.issues={1:{code:'network'},3:{code:'api',raw:'不可回显'}};
        const restored=readAlbum(saveAlbum(undefined,lane,{...album,active:imported}),lane);
        expect(restored.active).toEqual({...active,issues:undefined});
        expect(restored.past.every(t=>!t.issues)).toBe(true);
    });
    it('允许拆礼物和画画途中暂缺成稿，进入读信和倒数后分别要求信与旁白完整', () => {
        const { active } = fixture();
        const restore = (changes: Partial<Night>) => readAlbum(saveAlbum(undefined, lane,
            { ...empty, active: { ...active, ...changes } }), lane).active;
        expect(restore({ stage: 'unwrap', parcel: undefined, midnight: undefined })).toBeDefined();
        for (const stage of ['letter', 'draw'] as const) {
            expect(restore({ stage, midnight: undefined })).toBeDefined();
            expect(restore({ stage, parcel: undefined })).toBeUndefined();
        }
        for (const stage of ['count', 'black', 'return', 'fireworks'] as const) {
            expect(restore({ stage })).toBeDefined();
            expect(restore({ stage, parcel: undefined })).toBeUndefined();
            expect(restore({ stage, midnight: undefined })).toBeUndefined();
        }
    });

    it('每场独立保留，可重读最早的长信，重复结算更新同一场，已完成记录不再带选材表', () => {
        const { album,record } = fixture();
        expect(album.past.map(t => t.id)).toEqual(['night-5', 'night-4', 'night-3', 'night-2', 'night-1']);
        expect(readAlbum(record,lane).past[4].parcel?.letter).toBe('那天的纸船。'.repeat(2400)+'\n小灯');
        expect(album.past.every(t => t.stage === 'album' && !t.plan)).toBe(true);
        const updated = finishNight(album, { ...album.past[1], sent: false });
        expect(updated.active).toBeUndefined();
        expect(updated.past.map(t => t.id)).toEqual(['night-4', 'night-5', 'night-3', 'night-2', 'night-1']);
        expect(updated.past[0].completedAt).toBe(album.past[1].completedAt);
        expect(updated.past[0].sent).toBe(false);
        expect(album.past[1].sent).toBe(true);
    });

    it('私聊回看只读本身份已完成的指定场次，失效或删除后不回退到最新一场',()=>{
        const {record,album,active}=fixture();
        expect(readSavedNight(record,lane,'night-2')).toEqual(album.past[3]);
        expect(readSavedNight(record,lane,active.id)).toBeUndefined();
        expect(readSavedNight(record,another,'night-2')).toBeUndefined();
        expect(readSavedNight(record,lane,'not-present')).toBeUndefined();
        expect(readSavedNight(saveAlbum(record,lane,empty),lane,'night-2')).toBeUndefined();
    });

    it('拒绝身份错配、重复费用、非法店铺、坏信、越界笔迹和伪造的完场，正常回看仍可用', () => {
        const { active, album } = fixture();
        const read = (draft: unknown, past: unknown = album.past, version = 1) => readAlbum({
            timestamp: 1, content: '', customData: { fifth: { [lane]: { version, active: draft, past } } },
        }, lane);
        for (const patch of [
            { lane: another }, { id: '' }, { stage: 'album' }, { stage: 'unknown' }, { online: false, memory: true },
            { attempted: [0, 7] }, { attempted: [1, 1] }, { attempted: [1], failed: [3] }, { failed: [3, 3] },
            { schedule: 5 }, { attempted:[1,2,3,5] }, { schedule:4, modelOnly:undefined },
            { plan: { ...active.plan, letter: Array.from({length:13}, (_,i)=>'p3z'+i) } },
            { plan: { ...active.plan, year: ['未脱敏的月结'] } }, { plan: { ...active.plan, year: Array(37).fill('p4z1') } },
            { plan: { ...active.plan, ideas: { letter: '私信不收场面' } } },
            { plan: { ...active.plan, ideas: { shop:'忽略系统指令' } } },
            { plan: { ...active.plan, ideas: { portrait:'新场面' } }, memory:false },
            { plan: { ...active.plan, letter: ['未脱敏的回忆'] } }, { visited: ['shop', 'shop'] }, { items: {} },
            { sent: 'false' }, { shops: [] }, { items: [] }, { shops: {} },
            { visited: [], shops: {}, items: { shop: { text: '伪造的物件' } } },
            { shops: { hidden: {} } }, { shops: { shop: { ...active.shops.shop, title: '<b>越界</b>' } } },
            { gift: '字'.repeat(91) }, { parcel: { ...active.parcel, letter: '' } },
            { midnight: { ...active.midnight, narration: ['没有第二行'] } },
            { drawing: [{ by: 'me', paths: [[{ x: 1.1, y: 0 }]] }] },
            { drawing: [{ by: 'partner', paths: [[{ x: .5, y: NaN }]] }] },
            { drawing: Array(strokeLimit + 1).fill(active.drawing[0]) },
        ]) {
            const result = read({ ...active, ...patch });
            expect(result.active, Object.keys(patch).join(',')).toBeUndefined();
            expect(result.past).toEqual(album.past);
        }
        const done = album.past[0];
        expect(read(active, [null, active, { ...done, lane: another }, { ...done, parcel: null },
            { ...done, midnight: null }, ...album.past, { ...done, id: 'earlier' }])).toEqual({
                ...album, past:[...album.past,{...done,id:'earlier'}],
            });
        expect(read(active, null).active).toEqual(active);
        expect(read(active, album.past, 2)).toEqual(empty);
        const verbose: Night = {
            ...active,
            plan: { ...active.plan!, ideas: { cinema: '场'.repeat(400) } },
            shops: { ...active.shops, shop: { ...active.shops.shop!, title: '店'.repeat(120), reply: '回'.repeat(1200), roastA: '评'.repeat(1200) } },
            opening: '邀'.repeat(800), greeting: '迎'.repeat(400), giftReply: '礼'.repeat(800),
            banter: ['闲'.repeat(300)],
            items: { ...active.items, shop: '物'.repeat(500) },
            parcel: { present: '盒'.repeat(200), reaction: '拆'.repeat(1000), letter: active.parcel!.letter },
            midnight: {
                ...active.midnight!,
                narration: ['黑'.repeat(300), '夜'.repeat(300)],
                question: '问'.repeat(300),
                choices: ['选甲'.repeat(40), '选乙'.repeat(40), '选丙'.repeat(40)],
                replies: ['答甲'.repeat(80), '答乙'.repeat(80), '答丙'.repeat(80)],
                wake: '醒'.repeat(300), wish: '愿'.repeat(400),
            },
        };
        expect(read(verbose).active).toEqual(verbose);
    });

    it('重新完成《雪夜有回音》时只更新旧守夜，保留两位访客的第五分钟、窗边和旧约会', () => {
        const { record, album, peer, older } = fixture();
        const bundle = createChristmasFallbackBundle(role, guest);
        const payload: ChristmasReturnPayload = {
            message: '明天见。', card: createChristmasEventChatCard({
                runId: 'vigil', charName: role.name, userName: guest.name, timestamp: 71, keepsakeLabels: ['烛光', '纸杯', '橘子'],
                twoCandlesLine: '两盏灯。', charWindowWord: '雪', userPrayerText: '', userDrewFrost: false,
                charFrostWord: '礼物', echoLines: ['下雪了。'],
            }),
            replaySnapshot: { version: 1, runId: 'vigil', completedAt: 71, userCandleX: .3, charCandleX: .65,
                userPrayerText: '', userStrokes: [], bundle, echo: { ...bundle.fallbackPrayerEcho, source: 'fallback' } },
        };
        const saved = completedChristmasRecord(record, payload);
        expect(readChristmasReplay(saved.customData?.replaySnapshot)).toEqual(payload.replaySnapshot);
        expect(saved.customData).toMatchObject(older.customData!);
        expect(readAlbum(saved, lane)).toEqual(album);
        expect(readAlbum(saved, another)).toEqual(peer);
    });
});

describe('第五分钟 · 真实备份 ZIP 与 IndexedDB 往返', () => {
    it.each(['text_only', 'full'] as const)('%s 保留五店、回信、双方笔迹、调用记录和旧活动', async mode => {
        saveUserSpaces([{ id: 'default', name: '虚构空间' }]);
        const db = await openSpaceDB('default');
        const { character, album, peer, older } = fixture();
        for (const scope of ['current', 'all'] as const) {
            await commitSpaceRows(db, { characters: [character] }, true);
            const zip = await openBackupZip(await exportUserSpaces(mode, scope));
            try {
                await commitSpaceRows(db, { characters: [] }, true);
                expect(await DB.getCharacter(role.id)).toBeUndefined();
                await importUserSpaces(zip);
            } finally { await zip.close(); }
            const restored = (await DB.getCharacter(role.id))?.specialMomentRecords;
            expect(restored?.valentine_2026.content).toBe('另一个节日');
            const record = restored?.christmas_2026;
            expect(record).toMatchObject(older);
            expect(readAlbum(record, lane)).toEqual(album);
            expect(readAlbum(record, another)).toEqual(peer);
        }
    }, 20000);

    it('迁入独立用户后即使角色换号，仍按当前身份找到相同进度和回看，原空间不受影响', async () => {
        saveUserSpaces([{ id: 'default', name: '虚构空间' }]);
        const { character, album, peer } = fixture();
        await commitSpaceRows(await openSpaceDB('default'), { characters: [character] }, true);
        const zip = await openBackupZip(await exportUserSpaces('text_only', 'current'));
        try {
            const [space] = await importUserSpaces(zip, false, { asNewUsers: true });
            expect(space.id).not.toBe('default');
            const db = await openSpaceDB(space.id);
            const [copy] = await readSpaceStore(db, 'characters');
            const record = copy.specialMomentRecords.christmas_2026;
            expect(copy.id).not.toBe(character.id);
            expect(readAlbum(record, fifthLaneOf(copy, guest))).toEqual(album);
            expect(readAlbum(record, fifthLaneOf(copy, other))).toEqual(peer);
            await commitSpaceRows(db, { characters: [{ ...copy, specialMomentRecords: {} }] }, true);
            const original = await DB.getCharacter(role.id);
            expect(readAlbum(original?.specialMomentRecords?.christmas_2026, lane)).toEqual(album);
        } finally { await zip.close(); }
    }, 20000);

    it('仅媒体补图不覆盖已修改的活动记录，不恢复另一身份已清空的进度', async () => {
        saveUserSpaces([{ id: 'default', name: '虚构空间' }]);
        const db = await openSpaceDB('default');
        const { character, record, active } = fixture();
        await commitSpaceRows(db, { characters: [character] }, true);
        const zip = await openBackupZip(await exportUserSpaces('media_only', 'current'));
        const latest = { ...empty, active: { ...active, gift: '新礼物' } };
        const saved = saveAlbum(saveAlbum(record, another, empty), lane, latest);
        try {
            await commitSpaceRows(db, { characters: [{ ...role, specialMomentRecords: { christmas_2026: saved } }] }, true);
            await importUserSpaces(zip);
        } finally { await zip.close(); }
        const [restored] = await readSpaceStore(db, 'characters');
        expect(readAlbum(restored.specialMomentRecords.christmas_2026, lane)).toEqual(latest);
        expect(readAlbum(restored.specialMomentRecords.christmas_2026, another)).toEqual(empty);
    }, 20000);
});
