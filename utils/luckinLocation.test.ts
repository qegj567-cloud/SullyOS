// @vitest-environment jsdom
// 设备坐标只留在内存里的本次点单定位：不进发给模型的内容、不进聊天记录、不进备份（docs/user-location.md「瑞幸点单」）。
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import JSZip from 'jszip';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { writeV2Backup } from '../test/fixtures/legacyBackupWriter';
import LuckinCard from '../components/chat/LuckinCard';
import LuckinCheckoutCard from '../components/chat/LuckinCheckoutCard';
import LuckinLocationModal from '../components/luckin/LuckinLocationModal';
import { useChatAI } from '../hooks/useChatAI';
import type { CharacterProfile } from '../types';
import { openLegacyBackup } from './backupFormat';
import { openBackupZip } from './backupZipReader';
import { DB, openDB, openSpaceDB } from './db';
import { exportDamagedDatabaseRescue } from './databaseRescueExport';
import { getCurrentPositionSmart } from './geo';
import { resetLuckinSession, setLuckinEnabled, setLuckinToken } from './luckinMcpClient';
import { clearLuckinLocations, setLuckinSessionLocation, withoutLuckinLocation } from './luckinLocation';
import { USER_LOCATION_STORAGE_KEY } from './userLocationPrivacy';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';

vi.mock('../context/MusicContext', () => ({ loadMusicPlaybackSnapshot: () => null, loadMusicHooks: () => null }));
vi.mock('./keepAlive', () => ({ KeepAlive: { start: vi.fn(async () => {}), stop: vi.fn() } }));
vi.mock('./geo', async original => ({ ...await original<typeof import('./geo')>(), getCurrentPositionSmart: vi.fn() }));
(globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;

const DEVICE = { longitude: 121.473712, latitude: 31.230456 };
/** 设备坐标任意精度的写法，和能反推位置的精确距离 */
const LEAK = /121\.4737|31\.2304|0\.8213|2\.4176/;
const SHOPS = [
    { deptId: 101, deptName: '人民广场店', address: '一号路', longitude: 121.4811, latitude: 31.2377, distance: 0.8213 },
    { deptId: 102, deptName: '南京路店', address: '二号路', longitude: 121.4902, latitude: 31.2411, distance: 2.4176 },
];
const PREVIEW = { discountPrice: 12.9, shopInfo: { deptName: '人民广场店' }, productInfoList: [{ productId: 7, skuCode: 'SP1', name: '拿铁', amount: 1 }] };

/** 升级前存下来的几种消息 */
const oldMessages = () => [
    { id: 1, charId: 'c', role: 'user', type: 'text', content: '来一杯', timestamp: 1 },
    { id: 2, charId: 'c', role: 'assistant', type: 'luckin_card', content: 'queryShopList', timestamp: 2, metadata: {
        luckinToolName: 'queryShopList', luckinToolArgs: { deptName: '人民广场', ...DEVICE }, luckinCardKind: 'store', luckinLoc: DEVICE,
        luckinToolResult: { request: { deptName: '人民广场', ...DEVICE }, list: SHOPS }, luckinToolRawText: JSON.stringify(SHOPS) } },
    { id: 3, charId: 'c', role: 'assistant', type: 'luckin_card', content: 'previewOrder', timestamp: 3, metadata: {
        luckinToolName: 'previewOrder', luckinToolArgs: { deptId: 101, productList: [] }, luckinToolResult: PREVIEW, luckinCardKind: 'checkout', luckinLoc: DEVICE } },
    { id: 4, charId: 'd', role: 'user', type: 'luckin_card', content: '到店自提', timestamp: 4, metadata: {
        luckinCardKind: 'cart', luckinCartItems: [{ name: '拿铁', price: '31.23', qty: 1 }], luckinOrderContext: { deptId: 101, storeName: '人民广场店', ...DEVICE } } },
    { id: 5, charId: 'd', role: 'assistant', type: 'luckin_card', content: 'queryShopList', timestamp: 5, metadata: {
        luckinToolName: 'queryShopList', luckinToolArgs: { ...DEVICE }, luckinToolError: `参数有误 longitude=${DEVICE.longitude}`, luckinLoc: DEVICE } },
    { id: 6, charId: 'e', role: 'assistant', type: 'vr_card', content: '别的卡片', timestamp: 6, metadata: { longitude: 1 } },
];
const expectClean = (messages: any[]) => {
    expect(JSON.stringify(messages)).not.toMatch(LEAK);
    const byId = new Map(messages.map(row => [row.id, row]));
    // 门店自己的坐标是公开信息，刷新后结账要用
    expect(byId.get(2).metadata.luckinToolResult.list[0]).toEqual({ ...SHOPS[0], distance: 1 });
    expect(byId.get(2).metadata.luckinToolArgs).toEqual({ deptName: '人民广场' });
    expect(byId.get(3).metadata.luckinToolResult).toEqual(PREVIEW);
    expect(byId.get(4).metadata).toEqual({ luckinCardKind: 'cart', luckinCartItems: [{ name: '拿铁', price: '31.23', qty: 1 }], luckinOrderContext: { deptId: 101, storeName: '人民广场店' } });
    expect(byId.get(5).metadata.luckinToolError).toContain('参数有误');
    for (const id of [1, 6]) expect(byId.get(id)).toEqual(oldMessages().find(row => row.id === id));
};

const mcpCalls: Array<{ name: string; arguments: any }> = [];
const modelBodies: string[] = [];
let modelReplies: any[] = [];
const toolReply = (name: string, args: unknown) => ({ role: 'assistant', content: '', tool_calls: [{ id: `call_${name}`, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
const located = { type: 'object', properties: { deptName: { type: 'string' }, longitude: { type: 'number' }, latitude: { type: 'number' } }, required: ['longitude', 'latitude'] };
const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const fetchMock = vi.fn(async (input: any, init?: any) => {
    const url = String(input?.url ?? input), body = JSON.parse(init?.body || '{}');
    if (url.includes('/chat/completions')) {
        modelBodies.push(init.body);
        return json({ choices: [{ message: modelReplies.shift() ?? { role: 'assistant', content: '好了。' } }] });
    }
    if (!url.endsWith('/mcp/luckin')) return json({});
    if (body.method !== 'tools/call') return json({ jsonrpc: '2.0', id: body.id, result: body.method === 'tools/list'
        ? { tools: [{ name: 'queryShopList', inputSchema: located }, { name: 'previewOrder', inputSchema: { type: 'object', properties: {} } }, { name: 'createOrder', inputSchema: located }] } : {} });
    mcpCalls.push(body.params);
    const data = body.params.name === 'queryShopList' ? SHOPS : body.params.name === 'previewOrder' ? PREVIEW : { orderIdStr: 'o1' };
    return json({ jsonrpc: '2.0', id: body.id, result: { content: [{ type: 'text', text: JSON.stringify({ code: 0, success: true, data }) }] } });
});

const container = document.createElement('div');
let root: Root;
beforeEach(async () => {
    localStorage.clear();
    setLuckinToken('test-token'); setLuckinEnabled(true); resetLuckinSession();
    setLuckinSessionLocation(null);
    mcpCalls.length = modelBodies.length = 0; modelReplies = [];
    vi.stubGlobal('fetch', fetchMock);
    for (const level of ['log', 'warn', 'info'] as const) vi.spyOn(console, level).mockImplementation(() => {});
    root = createRoot(container);
    await commitSpaceRows(await openDB(), { messages: [] }, true);
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const allMessages = () => DB.getRawStoreData('messages') as Promise<any[]>;
const click = async (text: string) => act(async () => {
    [...container.querySelectorAll('button')].find(button => button.textContent!.includes(text))!.click();
    await new Promise(resolve => setTimeout(resolve, 50));
});

describe('聊天点单', () => {
    it('商品卡逐页显示菜单，翻页不调用点单服务', async () => {
        const items = Array.from({ length: 7 }, (_, index) => ({ productName: '饮品' + (index + 1), skuCode: String(index + 1), price: 12 }));
        await act(async () => { root.render(createElement(LuckinCard, { toolName: 'searchProductForMcp', kind: 'menu', result: items })); });

        const names = () => [...container.querySelectorAll('.sully-chat-card-item .sully-chat-card-title')].map(element => element.textContent);
        expect(names()).toEqual(items.slice(0, 6).map(item => item.productName));
        await click('›');
        expect(names()).toEqual(['饮品7']);
        await click('‹');
        expect(names()).toEqual(items.slice(0, 6).map(item => item.productName));
        expect(mcpCalls).toEqual([]);
    });

    it('定位由宿主填进请求，模型收到的内容和存下的消息里都没有', async () => {
        const char = { id: 'luckin-chat', name: '甲' } as CharacterProfile;
        await DB.saveCharacter(char);
        // 上一次点单留下的旧记录也不能再被读进提示词
        await commitSpaceRows(await openDB(), { messages: oldMessages().map(row => ({ ...row, charId: char.id })) });
        setLuckinSessionLocation(DEVICE);
        modelReplies = [toolReply('queryShopList', { deptName: '人民广场', longitude: 1, latitude: 2 }), toolReply('previewOrder', { deptId: 101, productList: [] })];
        const luckinChatRef = { current: { active: true, cityName: '我的定位', ...DEVICE } };
        let chat!: ReturnType<typeof useChatAI>;
        function Probe() {
            chat = useChatAI({ worldbookScene: 'chat.private', char, userProfile: { name: '小明' } as any,
                apiConfig: { baseUrl: 'https://example.test/v1', apiKey: 'k', model: 'm', stream: false } as any, groups: [], emojis: [], categories: [],
                realtimeConfig: {} as any, luckinChatRef, addToast: vi.fn(), setMessages: vi.fn(), updateCharacter: vi.fn(), updateUserProfile: vi.fn() } as any);
            return null;
        }
        await act(async () => { root.render(createElement(Probe)); });
        const input = { charId: char.id, role: 'user' as const, type: 'text' as const, content: '帮我点杯拿铁', timestamp: Date.now() };
        const id = await DB.saveMessage(input);
        await act(async () => { await chat.triggerAI([...oldMessages().map(row => ({ ...row, charId: char.id })), { ...input, id }] as any); });

        expect(mcpCalls[0]).toEqual({ name: 'queryShopList', arguments: { deptName: '人民广场', ...DEVICE } });
        expect(modelBodies.length).toBeGreaterThanOrEqual(3);
        expect(modelBodies.join('\n')).toContain('人民广场店');
        expect(modelBodies.join('\n')).not.toMatch(LEAK);
        const tools = JSON.parse(modelBodies[0]).tools.find((tool: any) => tool.function.name === 'queryShopList').function.parameters;
        expect(tools).toEqual({ type: 'object', properties: { deptName: { type: 'string' } } });

        const saved = (await allMessages()).filter(row => row.id >= id && row.type === 'luckin_card');
        expect(saved.map(row => row.metadata.luckinToolName)).toEqual(['queryShopList', 'previewOrder']);
        expect(JSON.stringify(saved)).not.toMatch(LEAK);
        expect(saved[0].metadata.luckinToolArgs).toEqual({ deptName: '人民广场' });
        expect(saved[0].metadata.luckinToolResult[0]).toMatchObject({ deptId: 101, longitude: SHOPS[0].longitude });
    });
});

describe('结账', () => {
    const renderCard = () => act(async () => { root.render(createElement(LuckinCheckoutCard, { charId: 'c', deptId: 101, args: { deptId: 101 }, preview: PREVIEW } as any)); });
    it('本次定位还在时用本次定位', async () => {
        setLuckinSessionLocation(DEVICE);
        await renderCard();
        await click('下单并支付');
        expect(mcpCalls.at(-1)).toMatchObject({ name: 'createOrder', arguments: { deptId: 101, ...DEVICE } });
    });
    it('刷新后定位已丢，改用所选门店自己的坐标', async () => {
        await commitSpaceRows(await openDB(), { messages: oldMessages().map(withoutLuckinLocation) });
        await renderCard();
        await click('下单并支付');
        expect(mcpCalls.at(-1)).toMatchObject({ name: 'createOrder', arguments: { longitude: SHOPS[0].longitude, latitude: SHOPS[0].latitude } });
    });
    it('两处都没有时不发请求，说明原因', async () => {
        await renderCard();
        await click('下单并支付');
        expect(mcpCalls).toEqual([]);
        expect(container.textContent).toContain('选择位置');
    });
});

describe('隐藏地点', () => {
    const onPick = vi.fn();
    const locate = async () => {
        await act(async () => { root.render(createElement(LuckinLocationModal, { open: true, onClose: vi.fn(), onPick })); });
        await click('使用我的定位');
    };
    beforeEach(() => { onPick.mockClear(); vi.mocked(getCurrentPositionSmart).mockReset().mockResolvedValue({ ...DEVICE, accuracy: 20 }); });
    it('处在隐藏地点内不能使用定位，提示改选城市；「真实定位」没开也一样', async () => {
        localStorage.setItem(USER_LOCATION_STORAGE_KEY, JSON.stringify({ enabled: false, regions: [{ id: 'h', name: '家', ...DEVICE, radiusKm: 1 }] }));
        await locate();
        expect(container.textContent).toContain('隐藏地点');
        expect(container.textContent).toContain('请选择城市');
        expect(container.textContent).not.toMatch(LEAK);
        expect(container.textContent).not.toContain('使用此定位');
        await click('上海');
        expect(onPick).toHaveBeenCalledWith(121.473, 31.23, '上海');
    });
    it('隐藏地点设置无法读取时不取定位', async () => {
        localStorage.setItem(USER_LOCATION_STORAGE_KEY, '{');
        await locate();
        expect(getCurrentPositionSmart).not.toHaveBeenCalled();
        expect(container.textContent).toContain('请选择城市');
    });
    it('不在隐藏地点内可以使用', async () => {
        await locate();
        await click('使用此定位');
        expect(onPick).toHaveBeenCalledWith(DEVICE.longitude, DEVICE.latitude, '我的定位');
    });
});

describe('以前存下的坐标', () => {
    it('升级数据库时清掉，别的消息不动，也不逐条读聊天', async () => {
        const { IDBFactory } = await import('fake-indexeddb');
        const factory = new IDBFactory();
        vi.stubGlobal('indexedDB', factory);
        try {
            await new Promise<void>((resolve, reject) => {
                const request = factory.open('AetherOS_Data', 81);
                request.onupgradeneeded = () => {
                    const store = request.result.createObjectStore('messages', { keyPath: 'id', autoIncrement: true });
                    store.createIndex('charId', 'charId'); store.createIndex('groupId', 'groupId');
                    store.createIndex('charId_type', ['charId', 'type']);
                    for (const row of oldMessages()) store.put(row);
                };
                request.onsuccess = () => { request.result.close(); resolve(); };
                request.onerror = () => reject(request.error);
            });
            vi.resetModules();
            const reads = vi.spyOn(IDBObjectStore.prototype, 'get');
            const fresh = await import('./db'), db = await fresh.openDB();
            try {
                expectClean(await fresh.DB.getRawStoreData('messages'));
                expect(reads.mock.calls.map(([key]) => key).filter(key => typeof key === 'number')).toEqual([2, 3, 4, 5]);
            } finally { db.close(); }
        } finally { vi.resetModules(); }
    });

    it('有一条读不出来时记日志、清其余的，不中止升级事务', async () => {
        const error = vi.spyOn(console, 'error').mockImplementation(() => {});
        const db = await openDB();
        await commitSpaceRows(db, { messages: oldMessages() });
        const get = IDBObjectStore.prototype.get;
        vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementationOnce(function (this: IDBObjectStore) {
            return get.call(this, {} as any); // 同步抛错
        });
        const tx = db.transaction('messages', 'readwrite');
        clearLuckinLocations(tx.objectStore('messages'));
        await new Promise<void>((resolve, reject) => { tx.oncomplete = () => resolve(); tx.onabort = () => reject(tx.error); });
        expect(error).toHaveBeenCalledOnce();
        const rows = await allMessages();
        expect(JSON.stringify(rows.filter(row => row.id !== 2))).not.toMatch(LEAK);
    });

    it('没有清理过的库，导出和抢救导出的包里都不带', async () => {
        const db = await openSpaceDB('default');
        await commitSpaceRows(db, { messages: oldMessages() });
        for (const blob of [await exportUserSpaces('full', 'all'), (await exportDamagedDatabaseRescue()).blob]) {
            const zip = await openBackupZip(blob);
            const rows = JSON.parse(await zip.file('spaces/default/messages.0.json')!.async('string'));
            expectClean(rows);
        }
    });

    it('恢复带坐标的旧备份：多用户格式和旧单用户格式都清掉', async () => {
        const zip = await JSZip.loadAsync(await (await exportUserSpaces('full', 'all')).arrayBuffer());
        const db = await openSpaceDB('default');
        const manifest = JSON.parse(await zip.file('user-spaces.json')!.async('string'));
        for (const space of manifest.spaces) space.stores.messages = ['spaces/default/messages.0.json'];
        zip.file('user-spaces.json', JSON.stringify(manifest));
        for (const rows of [oldMessages(), oldMessages().reverse()]) { // 按编号排好的走逐条核对，乱序的走整页写
            zip.file('spaces/default/messages.0.json', JSON.stringify(rows));
            await importUserSpaces(await openBackupZip(new Blob([await zip.generateAsync({ type: 'arraybuffer' })])));
            expectClean(await readSpaceStore(db, 'messages'));
        }

        const legacy = new JSZip();
        await writeV2Backup(legacy, { characters: [], messages: oldMessages() } as any, { mode: 'full', limits: { maxItems: 2, maxLen: 4096, hardMaxLen: 65536 } });
        await DB.importFullData(await openLegacyBackup(legacy) as any);
        expectClean(await allMessages());
    });
});
