import { isUserSpaceDeleted, listUserSpaces, SESSION_SPACE_ID, type UserSpace } from './userSpaces';

/** 恢复一份备份会动到谁。读出包的格式后、写库前交给界面确认。 */
export type BackupRestorePlan =
    /** 单用户格式、JSON 和救援文件：写进当前用户空间（救援文件迁入独立用户）。 */
    | { kind: 'current' }
    /** 多用户格式的整合或文字备份：按包里的用户编号写。名字取本机现在的，本机没有的取包里的。 */
    | { kind: 'spaces'; overwrite: string[]; create: string[]; sharedSettings: boolean;
        /** 当前用户不在包里时，它的名字和恢复后切换到的用户。 */
        leaves?: { current: string; next: string } }
    /** 多用户格式的媒体备份：只补本机已有的用户。 */
    | { kind: 'media'; fill: string[]; skip: string[]; untouched?: string };

export function planSpaceRestore(manifest: { mode?: string; spaces?: UserSpace[]; settings?: Record<string, unknown> }): BackupRestorePlan {
    const local = new Map(listUserSpaces().filter(space => !isUserSpaceDeleted(space.id)).map(space => [space.id, space.name]));
    const spaces = Array.isArray(manifest.spaces) ? manifest.spaces.filter(space => space && typeof space.name === 'string') : [];
    const present = spaces.filter(space => local.has(space.id)).map(space => local.get(space.id)!);
    const absent = spaces.filter(space => !local.has(space.id)).map(space => space.name);
    const current = spaces.some(space => space.id === SESSION_SPACE_ID) ? undefined : local.get(SESSION_SPACE_ID) ?? '当前用户';
    if (manifest.mode === 'media_only') return { kind: 'media', fill: present, skip: absent, ...(current !== undefined && { untouched: current }) };
    return {
        kind: 'spaces', overwrite: present, create: absent, sharedSettings: Object.keys(manifest.settings ?? {}).length > 0,
        ...(current !== undefined && spaces.length && { leaves: { current, next: local.get(spaces[0].id) ?? spaces[0].name } }),
    };
}

/** 整合或文字备份恢复后停在哪个用户：当前用户在包里就不动，否则到包里的第一个。 */
export const spaceAfterRestore = (restored: readonly UserSpace[]): string =>
    restored.some(space => space.id === SESSION_SPACE_ID) || !restored.length ? SESSION_SPACE_ID : restored[0].id;
