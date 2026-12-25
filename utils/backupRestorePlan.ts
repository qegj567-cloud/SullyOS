import { ActiveMsgStore, backupHasBackendConnection } from './activeMsgStore';
import { foreignBackendAddresses } from './backendAddresses';
import { BEAUTY_AUTHOR_KEY, beautyAuthorConflict, type BeautyAuthorConflict } from './beautyAuthorBackup';
import { BackupRestoreError } from './backupImportPolicy';
import { openSpaceDB } from './db';
import { BUILTIN_SULLY_ID } from './sullyIdentity';
import { createSpaceStorage, isUserSpaceDeleted, listUserSpaces, rawSpaceStorage, SESSION_SPACE_ID, spaceDisplayName, type UserSpace } from './userSpaces';

export type BackupMode = 'full' | 'text_only' | 'media_only';
/** 核对归属用的角色。旧媒体包的分片只有编号，没有名字。 */
export interface CharacterRef { id: string; name?: string }
/** 覆盖一位用户时，包里的角色与本机的差别。没有差别的项不写。 */
export interface CharacterChange {
    /** 本机有、包里没有，恢复后会清掉的角色。 */
    removed?: string[];
    /** 两边都有角色，却没有一个相同：可能不是同一位用户的备份。 */
    unrelated?: true;
}
/** 会被覆盖的用户。name 是本机现在显示的名字；backupName 是包里的名字，两者不同时才有，恢复后以它为准。 */
export interface OverwrittenUser extends CharacterChange { name: string; backupName?: string }

/** 恢复会连着清理主动消息云端：本机没有的角色，其云端任务和数据一并清除（utils/amsgAfterRestore.ts）。 */
export interface CloudCleanup { clearsCloud?: true }

/** 恢复一份备份会动到谁。读出包的格式后、写库前交给界面确认。 */
export type BackupRestorePlan =
    /** 旧的单用户格式、JSON 和救援文件：写进当前用户空间（救援文件迁入独立用户）。读不出样式的按整合备份说明。 */
    | { kind: 'current'; mode?: BackupMode; /** 媒体备份带不带补丁，不带的由旧规则恢复，会替换已有图片。 */ patched?: boolean;
        /** 媒体备份里有、本机没有的角色，不知道名字的为空串。 */ missing?: string[] } & CharacterChange & CloudCleanup
    /** 多用户格式的整合或文字备份：按包里的用户编号写。 */
    | { kind: 'spaces'; mode: BackupMode; overwrite: OverwrittenUser[]; create: string[]; sharedSettings: boolean;
        /** 本机多出来的共用设置会清掉。 */
        clearsSettings?: true;
        /** 当前用户不在包里时，它的名字和恢复后切换到的用户。 */
        leaves?: { current: string; next: string } } & CloudCleanup
    /** 多用户格式的媒体备份：只补本机已有的用户。 */
    | { kind: 'media'; fill: string[]; skip: string[]; patched: boolean; untouched?: string; missing?: string[] };

type ReadText = (path: string) => Promise<string | null>;
type Manifest = { mode?: BackupMode; backend?: Parameters<typeof backupHasBackendConnection>[0]; settingsComplete?: unknown; settings?: Record<string, unknown>;
    spaces?: Array<UserSpace & { imagePatches?: unknown; characters?: unknown; stores?: Record<string, unknown>; local?: Record<string, unknown> }> };

/** 本机连着主动消息后端，或备份带着后端连接：同意连接后清理的是备份里那一个。 */
async function cloudCleanup(backend?: Manifest['backend']): Promise<CloudCleanup> {
    const connected = backupHasBackendConnection(backend) || await ActiveMsgStore.getGlobalConfig().then(config => !!config.workerUrl?.trim(), error => {
        console.warn('[backup] 无法读取主动消息连接，确认框不提示云端清理', error);
        return false;
    });
    return connected ? { clearsCloud: true } : {};
}

const localUsers = () => listUserSpaces().filter(space => !isUserSpaceDeleted(space.id));
/** 本机的用户是不是全在包里。各用户共用的设置只有这时才整套替换。 */
export const coversEveryUser = (spaces: readonly Pick<UserSpace, 'id'>[]): boolean =>
    localUsers().every(({ id }) => spaces.some(space => space.id === id));

/** 包里这位用户有哪些角色：包里列了就用列的，旧包从角色分片里取编号和名字。读不出来时返回 undefined，恢复前的校验会报出原因。 */
export async function packagedCharacters(listed: unknown, paths: unknown, readText: ReadText): Promise<CharacterRef[] | undefined> {
    const refs: CharacterRef[] = [];
    const add = (rows: unknown) => {
        for (const row of Array.isArray(rows) ? rows : []) {
            const id = row?.id ?? row?.charId; // 单用户媒体包的角色条目叫 charId
            if (typeof id === 'string') refs.push({ id, ...(typeof row.name === 'string' && { name: row.name }) });
        }
    };
    if (Array.isArray(listed)) { add(listed); return refs; }
    try {
        for (const path of Array.isArray(paths) ? paths : []) add(JSON.parse(await readText(path) ?? '[]'));
    } catch (error) {
        console.warn('[backup] 无法读取备份中的角色列表，跳过归属核对', error);
        return undefined;
    }
    return refs;
}
const localCharacters = async (spaceId: string): Promise<CharacterRef[]> => {
    const db = await openSpaceDB(spaceId);
    return new Promise((resolve, reject) => {
        const refs: CharacterRef[] = [], request = db.transaction('characters').objectStore('characters').openCursor();
        request.onsuccess = () => {
            const cursor = request.result;
            if (!cursor) { resolve(refs); return; }
            refs.push({ id: cursor.value.id, name: cursor.value.name });
            cursor.continue();
        };
        request.onerror = () => reject(request.error);
    });
};
const missingFrom = (refs: readonly CharacterRef[], others: readonly CharacterRef[]) => {
    const ids = new Set(others.map(ref => ref.id));
    return refs.filter(ref => !ids.has(ref.id));
};
const names = (refs: readonly CharacterRef[]) => refs.map(ref => ref.name?.trim() ?? '');
/** 能说明归属的角色。内置的 Sully 在每台设备上编号都一样，相同也说明不了是同一位用户。 */
const own = (refs: readonly CharacterRef[]) => refs.filter(ref => ref.id !== BUILTIN_SULLY_ID);
const related = (packed: readonly CharacterRef[], local: readonly CharacterRef[]) => missingFrom(own(packed), local).length < own(packed).length;
/** 两边都有角色，却没有一个相同。只有一边有的说明不了什么。 */
const unrelated = (packed: readonly CharacterRef[], local: readonly CharacterRef[]) => own(packed).length > 0 && own(local).length > 0 && !related(packed, local);

function characterChange(packed: CharacterRef[] | undefined, local: CharacterRef[]): CharacterChange {
    if (!packed) return {};
    const removed = names(missingFrom(local, packed));
    return { ...(removed.length && { removed }), ...(unrelated(packed, local) && { unrelated: true as const }) };
}
const missingCharacters = (missing: CharacterRef[]) => missing.length ? { missing: names(missing) } : {};

const MEDIA_MISMATCH = '媒体备份中的角色与本机对应用户的角色没有相同的，未导入任何内容。通过「从其他网址 / App 迁入独立用户」新建的用户，角色编号已更换，不能用原来的媒体备份补图。请导入同一时间导出的文字备份或整合备份。';

/**
 * 媒体包在要补的用户里一个角色都对不上，而本机已有用户在用：再补就是把图片写给另一个人（迁入独立用户之后，包里的 default 指向的是空着的默认用户）。
 * 整台设备都还没有自己的角色时不算，新设备上先导入媒体备份，是搬壁纸、图标这些素材的用法。
 */
const mediaMismatch = async (targets: ReadonlyArray<{ packed: CharacterRef[]; characters: CharacterRef[] }>): Promise<boolean> => {
    if (!targets.some(({ packed }) => own(packed).length) || targets.some(({ packed, characters }) => related(packed, characters))) return false;
    for (const space of localUsers()) if (own(await localCharacters(space.id)).length) return true;
    return false;
};

/** currentName 是当前用户个人档案里的名字：目录里那份只在打开用户空间面板时同步，可能还是旧的。媒体包与本机一个角色都对不上时抛出原因。 */
export async function planSpaceRestore(manifest: Manifest, currentName: string, readText: ReadText): Promise<BackupRestorePlan> {
    const local = new Map(localUsers().map(space => [space.id, spaceDisplayName(space, space.id === SESSION_SPACE_ID && currentName)]));
    const spaces = Array.isArray(manifest.spaces) ? manifest.spaces.filter(space => space && typeof space.name === 'string').map(space => ({ ...space, name: spaceDisplayName(space) })) : [];
    const present = await Promise.all(spaces.filter(space => local.has(space.id)).map(async space => ({ space,
        packed: await packagedCharacters(space.characters, space.stores?.characters, readText), characters: await localCharacters(space.id) })));
    const absent = spaces.filter(space => !local.has(space.id)).map(space => space.name);
    const current = spaces.some(space => space.id === SESSION_SPACE_ID) ? undefined : local.get(SESSION_SPACE_ID) ?? currentName;
    if (manifest.mode === 'media_only') {
        const known = present.flatMap(({ packed, characters }) => packed ? [{ packed, characters }] : []);
        if (await mediaMismatch(known)) throw new BackupRestoreError('media_mismatch', MEDIA_MISMATCH);
        return {
            kind: 'media', fill: present.map(({ space }) => local.get(space.id)!), skip: absent,
            patched: present.every(({ space }) => space.imagePatches !== undefined), ...(current !== undefined && { untouched: current }),
            ...missingCharacters(known.flatMap(({ packed, characters }) => missingFrom(packed, characters))),
        };
    }
    const sharedSettings = Object.keys(manifest.settings ?? {}).length > 0;
    return {
        kind: 'spaces', mode: manifest.mode ?? 'full', create: absent, sharedSettings, ...await cloudCleanup(manifest.backend),
        ...(sharedSettings && manifest.settingsComplete === true && coversEveryUser(spaces) && { clearsSettings: true as const }),
        overwrite: present.map(({ space, packed, characters }) => ({ name: local.get(space.id)!, ...(local.get(space.id) !== space.name && { backupName: space.name }),
            ...characterChange(packed, characters) })),
        ...(current !== undefined && spaces.length && { leaves: { current, next: spaces[0].name } }),
    };
}

/**
 * 单用户格式没有写归属，一律恢复到当前用户，所以拿角色编号核对：媒体包和当前用户一个都对不上时抛出原因，另一位用户对得上就说出是谁。
 * characters 是已经读入的角色（JSON 备份）；characterPaths 是清单里登记的角色分片。都没有的（很早的单文件 ZIP）不核对。
 */
export async function planSingleRestore({ mode, patched, characterPaths, characters }: { mode?: BackupMode; patched?: boolean; characterPaths?: string[]; characters?: unknown }, readText: ReadText): Promise<BackupRestorePlan> {
    const plan = { kind: 'current' as const, ...(mode && { mode }), ...(patched !== undefined && { patched }), ...(mode !== 'media_only' && await cloudCleanup()) };
    const packed = characterPaths || Array.isArray(characters) ? await packagedCharacters(characters, characterPaths, readText) : undefined;
    if (!packed) return plan;
    const local = await localCharacters(SESSION_SPACE_ID);
    if (mode !== 'media_only') return { ...plan, ...characterChange(packed, local) };
    if (!related(packed, local)) {
        for (const space of localUsers()) {
            if (space.id === SESSION_SPACE_ID || !related(packed, await localCharacters(space.id))) continue;
            const name = spaceDisplayName(space);
            const reason = (owner: string) => `媒体备份中的角色属于用户「${owner}」，与当前用户的角色没有相同的，未导入任何内容。请切换到「${owner}」后再导入。`;
            throw new BackupRestoreError('media_mismatch', reason(name), reason(space.id));
        }
        if (await mediaMismatch([{ packed, characters: local }])) throw new BackupRestoreError('media_mismatch', MEDIA_MISMATCH);
    }
    return { ...plan, ...missingCharacters(missingFrom(packed, local)) };
}

/** 多用户备份里要先问过才能连接的后端地址。每位用户自己的设置与本机同一位用户的比较，本机没有这位用户时都算不同。 */
export const spaceBackendAddresses = (manifest: Manifest): string[] => manifest.mode === 'media_only' || !rawSpaceStorage ? [] : [
    ...foreignBackendAddresses(manifest.settings ?? {}, rawSpaceStorage),
    ...(Array.isArray(manifest.spaces) ? manifest.spaces : []).flatMap(space => typeof space?.id === 'string'
        ? foreignBackendAddresses(space.local ?? {}, createSpaceStorage(rawSpaceStorage!, space.id)) : []),
];

/** 多用户备份里的美化作者身份与本机的不同时，两边的作者码。 */
export const spaceAuthorConflict = (manifest: Manifest): BeautyAuthorConflict | null => manifest.mode === 'media_only' || !rawSpaceStorage ? null
    : beautyAuthorConflict(manifest.settings?.[BEAUTY_AUTHOR_KEY], rawSpaceStorage.getItem(BEAUTY_AUTHOR_KEY));

/** 整合或文字备份恢复后停在哪个用户：当前用户在包里就不动，否则到包里的第一个。 */
export const spaceAfterRestore = (restored: readonly UserSpace[]): string =>
    restored.some(space => space.id === SESSION_SPACE_ID) || !restored.length ? SESSION_SPACE_ID : restored[0].id;
