import type { ZipFileWriter } from './backupFormat';
import type { NativeBackupFileTarget } from './backupArchiveWriter';

export interface BackupMissingAsset {
    id: string;
    /** 最多保留五处引用，不保留聊天正文、配置值或图片内容。 */
    locations: string[];
    moreLocations?: boolean;
    /** 不写就是原文件缺失；damaged 是文件在，但内容读出来校验不过。 */
    reason?: 'damaged';
}

/** 文件导出沿用备份偏好；个人云端备份显式携带完整后台连接和 API 密钥。 */
export interface BackupExportOptions {
    signal?: AbortSignal;
    userScope?: 'current' | 'all';
    includeBackendConnection?: boolean;
    includeApiKeys?: boolean;
    onMissingAssets?: (items: BackupMissingAsset[]) => void;
    /** 写进 App 的 Documents（iOS 自动备份）。给了就不出声：不弹进度和提示、不申请常亮、不留中断留痕。 */
    nativeFile?: NativeBackupFileTarget;
}

const names: Record<string, string> = {
    songs: '写歌', albumPic: '专辑封面', sully_music_state_v1: '音乐队列', sully_music_local_album_v1: '一起写的歌',
    characters: '角色', user_profile: '个人档案', messages: '聊天记录', themes: '聊天装扮',
    emojis: '表情包', gallery: '相册', journal_stickers: '日记贴纸', cc_custom_parts: '捏人自绘部件',
    assets: '应用素材', collab_assets: '协同工作附件', collab_messages: '协同工作消息',
    tracker_entries: '手账打卡', story_theater_masks: '剧场人物',
    daily_schedule: '日程', bank_data: '银行', local: '本地设置',
    avatar: '头像', perCharAvatars: '角色专属用户头像', sprites: '立绘', chibi: 'Chibi',
    chibiStudio: '手办柜', home3D: '3D 家园', vrState: '彼方', like520: '520 形象', room: '小小窝', vr: '彼方形象',
    image: '图片', img: '图片', images: '图片', thumbnail: '缩略图', coverImage: '封面',
    wallpaper: '壁纸', backgroundImage: '背景图', background: '背景', dateBackground: '见面背景', dateEntryBackground: '入口背景',
    companionBackground: '陪伴背景', companionAvatar: '陪伴形象', videoAvatar: '视频模型',
    videoAvatarWardrobe: '视频模型衣柜', chatTheme: '聊天装扮', chatBackground: '聊天背景',
    customCss: '自定义样式', customIcons: '自定义图标', os_theme: '桌面外观',
    cameraSnapshotRef: '聊天拍照', metadata: '附加信息', content: '内容', data: '数据', assetId: '素材文件',
};
const shortLabel = (value: unknown) => String(value ?? '').replace(/[\r\n\t]/g, ' ').slice(0, 100);
export const backupAssetField = (key: string): string => Object.prototype.hasOwnProperty.call(names, key) ? names[key] : shortLabel(key);

export function backupAssetSource(spaceName: string, store: string, row?: any, characterNames: ReadonlyMap<string, string> = new Map()): string {
    const parts = [`用户「${shortLabel(spaceName)}」`, backupAssetField(store)];
    const owner = store === 'songs' ? row?.collaboratorId : row?.charId;
    const character = owner && characterNames.get(owner);
    if (character) parts.push(`角色「${shortLabel(character)}」`);
    if (row) {
        if (store === 'messages' && typeof row.timestamp === 'number' && Number.isFinite(new Date(row.timestamp).getTime())) {
            // 这是用户设备中的真实记录时间，与角色设定的时区无关。
            parts.push(new Date(row.timestamp).toLocaleString());
        }
        let name = store === 'songs' ? row.title : row.name;
        if (store === 'assets' && typeof row.id === 'string' && row.id.startsWith('appearance_preset_')) {
            parts.push('外观预设');
            try { name = JSON.parse(row.data)?.name; } catch { /* 保留记录编号 */ }
        }
        if (name) parts.push(`「${shortLabel(name)}」`);
        if (row.id !== undefined) parts.push(`记录 ${shortLabel(row.id)}`);
    }
    return parts.join(' → ');
}

export function recordMissingBackupAsset(items: Map<string, BackupMissingAsset>, id: string, location?: string): void {
    const item = items.get(id) || { id, locations: [] };
    if (location && !item.locations.includes(location)) {
        if (item.locations.length < 5) item.locations.push(location);
        else item.moreLocations = true;
    }
    items.set(id, item);
}

export const missingBackupAssetsSummary = (items: readonly BackupMissingAsset[]): string =>
    `备份已生成，但有 ${items.length} 份素材原文件缺失；其余数据已打包，缺失项见包内「缺失素材清单.txt」。`;

/** 恢复时跳过了备份包里已损坏的素材，其余数据照常恢复。 */
export const damagedBackupAssetsSummary = (items: readonly BackupMissingAsset[], total = items.length): string =>
    `恢复已完成，但备份包里有 ${total} 份图片或素材文件已损坏、已跳过；其余数据已恢复，这些位置会显示为空。`;

/** 缺失素材清单的两个文件（名字、内容）；没有缺失时为空。顺序写入的归档按项 await 加入。 */
export function missingBackupAssetFiles(items: readonly BackupMissingAsset[]): Array<[name: string, text: string]> {
    if (!items.length) return [];
    return [
        ['diagnostics/missing-assets.json', JSON.stringify({ version: 1, items }, null, 2)],
        ['缺失素材清单.txt', [
            missingBackupAssetsSummary(items),
            '原存档与素材引用未修改。缺失的文件无法从此备份还原，可从原图或较早的完整备份补回。',
            ...items.map(item => `\n素材：${item.id}${item.reason === 'damaged' ? '（文件损坏）' : ''}\n${item.locations.length ? item.locations.map(location => `  ${location}`).join('\n') : '  此导出路径未记录具体位置'}${item.moreLocations ? '\n  另有其他引用（最多列出五处）' : ''}`),
        ].join('\n')],
    ];
}

export function writeMissingBackupAssets(zip: ZipFileWriter, items: readonly BackupMissingAsset[]): void {
    for (const [name, text] of missingBackupAssetFiles(items)) zip.file(name, text);
}
