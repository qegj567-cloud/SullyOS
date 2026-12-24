import { isUserSpaceDeleted, listUserSpaces, SESSION_SPACE_ID, spaceDisplayName, type UserSpace } from './userSpaces';

export type BackupMode = 'full' | 'text_only' | 'media_only';
/** 会被覆盖的用户。name 是本机现在显示的名字；backupName 是包里的名字，两者不同时才有，恢复后以它为准。 */
export interface OverwrittenUser { name: string; backupName?: string }

/** 恢复一份备份会动到谁。读出包的格式后、写库前交给界面确认。 */
export type BackupRestorePlan =
    /** 单用户格式、JSON 和救援文件：写进当前用户空间（救援文件迁入独立用户）。读不出样式的按整合备份说明。 */
    | { kind: 'current'; mode?: BackupMode; /** 媒体备份带不带补丁，不带的由旧规则恢复，会替换已有图片。 */ patched?: boolean }
    /** 多用户格式的整合或文字备份：按包里的用户编号写。 */
    | { kind: 'spaces'; mode: BackupMode; overwrite: OverwrittenUser[]; create: string[]; sharedSettings: boolean;
        /** 当前用户不在包里时，它的名字和恢复后切换到的用户。 */
        leaves?: { current: string; next: string } }
    /** 多用户格式的媒体备份：只补本机已有的用户。 */
    | { kind: 'media'; fill: string[]; skip: string[]; patched: boolean; untouched?: string };

type Manifest = { mode?: BackupMode; spaces?: Array<UserSpace & { imagePatches?: unknown }>; settings?: Record<string, unknown> };

/** currentName 是当前用户个人档案里的名字：目录里那份只在打开用户空间面板时同步，可能还是旧的。 */
export function planSpaceRestore(manifest: Manifest, currentName: string): BackupRestorePlan {
    const local = new Map(listUserSpaces().filter(space => !isUserSpaceDeleted(space.id))
        .map(space => [space.id, spaceDisplayName(space.id === SESSION_SPACE_ID && currentName, space.name)]));
    const spaces = Array.isArray(manifest.spaces) ? manifest.spaces.filter(space => space && typeof space.name === 'string').map(space => ({ ...space, name: spaceDisplayName(space.name) })) : [];
    const present = spaces.filter(space => local.has(space.id));
    const absent = spaces.filter(space => !local.has(space.id)).map(space => space.name);
    const current = spaces.some(space => space.id === SESSION_SPACE_ID) ? undefined : local.get(SESSION_SPACE_ID) ?? currentName;
    if (manifest.mode === 'media_only') return {
        kind: 'media', fill: present.map(space => local.get(space.id)!), skip: absent,
        patched: present.every(space => space.imagePatches !== undefined), ...(current !== undefined && { untouched: current }),
    };
    return {
        kind: 'spaces', mode: manifest.mode ?? 'full', create: absent, sharedSettings: Object.keys(manifest.settings ?? {}).length > 0,
        overwrite: present.map(space => ({ name: local.get(space.id)!, ...(local.get(space.id) !== space.name && { backupName: space.name }) })),
        ...(current !== undefined && spaces.length && { leaves: { current, next: spaces[0].name } }),
    };
}

/** 整合或文字备份恢复后停在哪个用户：当前用户在包里就不动，否则到包里的第一个。 */
export const spaceAfterRestore = (restored: readonly UserSpace[]): string =>
    restored.some(space => space.id === SESSION_SPACE_ID) || !restored.length ? SESSION_SPACE_ID : restored[0].id;
