// 备份测试的样本：库里每一张表一条，各种位置各放一张图。由 utils/backupMediaComplete.test.ts 和 utils/backupSnapshot.test.ts 共用。
import { putSharedImage } from '../../utils/spaceAssets';
import { createFishingMarketState } from '../../utils/vrWorld/fishingMarket';
import { MARKET_RECORD_ID } from '../../utils/vrWorld/marketStore';

let serial = 0;
/** 每次不同的序号，保证各处的图片内容互不相同。 */
export const nextSerial = () => ++serial;
export const inline = () => `data:image/png;base64,${btoa(`图片`.length + `inline-${++serial}`)}`;
export const stored = () => putSharedImage(new Blob([`stored-${++serial}`], { type: 'image/png' }));

/** 各种位置各放一张图：对象里、带 id 的数组里、纯图片数组里、内嵌 JSON 里、正文中间。 */
export const pictures = async () => ({
    cover: inline(), token: await stored(),
    nested: { deeper: { image: await stored(), inline: inline(), caption: '说明' } },
    list: [{ id: 'a', image: inline() }, { id: 'b', image: '' }, { id: 'c', image: await stored(), note: '备注' }],
    plain: [inline(), '普通文字', await stored()],
    // 身份字段不叫 id 的元素
    works: [{ _libraryId: 'w1', name: '说明一', image: inline() }, { _libraryId: 'w2', name: '说明二', image: await stored() }],
    // 名字像身份、存的却是图片的字段
    frames: [{ imageId: await stored(), title: '第一帧' }, { imageId: inline(), title: '第二帧' }],
    stickers: [{ hash: 'h1', label: '说明', url: await stored() }, { hash: 'h2', label: '说明', url: inline() }],
    json: JSON.stringify({ photo: await stored(), items: [{ id: 1, photo: inline() }] }),
    text: `正文里夹着 <img src="${await stored()}"> 的一段`,
});

/** 记录里还可以直接存二进制；JSON 文本里放不了。 */
export const record = async () => ({ ...await pictures(), file: new Blob([`file-${++serial}`], { type: 'audio/mpeg' }) });

const customApp = {
    id: 'demo.probe', source: 'file', installedAt: 1, updatedAt: 2, disabled: false, storageQuotaBytes: 2 * 1024 * 1024, icon: 'data:image/png;base64,SUNPTg==',
    code: 'const note = "data:image/png;base64,AAAA";',
    manifest: { id: 'demo.probe', name: '样例', version: '1.0.0', author: '小明', description: '', api: 1, permissions: [], requiredPermissions: [], modelPurposes: [] },
};

/** 只有对形状有要求的表才在这里写明，其余的表用通用样本。豁免补丁的表也在内：豁免的是机制，不是「文字加媒体等于整合」。 */
export const SHAPES: Record<string, () => Promise<any[]>> = {
    messages: async () => [{ id: 7, charId: 'probe', role: 'assistant', type: 'vr_card', timestamp: 7, content: JSON.stringify({ charAvatar: await stored() }), metadata: await record() }],
    // 应用数据表按编号分流，每一类放一行：活动记录、咨询记录、聊天收藏、界面设置，以及文字包不带的素材。
    assets: async () => [
        { id: 'home_visits_v1', data: JSON.stringify(await pictures()) },
        { id: 'sully-11-history-v1', data: [{ id: 'h', role: 'user', text: '附图', attachment: { kind: 'image', name: '图', url: inline() } }] },
        { id: 'content_favorites_index_v1', data: { version: 1, items: [{ id: 'f', snapshot: await pictures() }] } },
        { id: 'appearance_preset_probe', data: JSON.stringify({ id: 'probe', name: '预设', createdAt: 1, theme: await pictures() }) },
        { id: 'icon_probe', data: await stored() }, { id: 'spark_user_bg', data: await stored() },
        { id: 'spark_social_profile', data: JSON.stringify({ name: '我', avatar: await stored() }) },
        { id: 'room_custom_assets_list', data: JSON.stringify([{ id: 'r', name: '素材', image: await stored(), visibility: 'public' }]) },
        { id: 'probe_picture', data: await stored() }, { id: 'probe_text', data: '普通文字记录' },
        { id: 'ace_step_song_probe', data: { ...await pictures(), blob: new Blob([`song-${++serial}`], { type: 'audio/mpeg' }), mimeType: 'audio/mpeg' } },
    ],
    memory_nodes: async () => [{ id: 'probe', charId: 'c', content: 'data: 一段记忆', room: 'r', createdAt: 1 }],
    memory_links: async () => [{ id: 'probe', sourceId: 'a', targetId: 'b', weight: 1 }],
    memory_vectors: async () => [{ memoryId: 'probe', charId: 'c', dimensions: 2, model: 'm', vector: [1, 2] }],
    custom_apps: async () => [customApp],
    custom_app_data: async () => [{ appId: customApp.id, key: 'k', value: JSON.stringify('data:image/png;base64,AAAA'), size: 1, updatedAt: 1 }],
    custom_app_writes: async () => [{ id: 'w', appId: customApp.id, appName: '样例', content: 'data:image/png;base64,AAAA', effects: [] }],
    collab_assets: async () => [{ id: 'probe', createdAt: 1, blob: new Blob([`附件-${++serial}`], { type: 'text/plain' }) }],
    vr_settings: async () => [{ id: 'probe', ...await record() },
        { id: MARKET_RECORD_ID, raw: JSON.stringify({ ...createFishingMarketState(17), probe: await pictures() }) }],
    user_profile: async () => [{ id: 'me', name: '小明', ...await record() }],
    life_sim: async () => [{ id: 'main', ...await record() }],
    vr_music: async () => [{ id: 'state', ...await record() }],
    vr_guestbook: async () => [{ id: 'board', ...await record() }],
    bank_data: async () => [{ id: 'main_state', ...await record() }, { id: 'dollhouse_state', data: await record() }],
    collab_settings: async () => [{ id: 'main', ...await record() }],
};

/** 二进制换成可比较的内容，键排好序。 */
export async function plain(value: any): Promise<any> {
    if (value instanceof Blob) return `二进制 ${value.type} ${await value.text()}`;
    if (ArrayBuffer.isView(value)) return Array.from(new Float32Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength))); // 只有记忆向量，恢复后统一成字节
    if (Array.isArray(value)) return Promise.all(value.map(plain));
    return value && typeof value === 'object' ? Object.fromEntries(await Promise.all(Object.keys(value).sort().map(async key => [key, await plain(value[key])]))) : value;
}
