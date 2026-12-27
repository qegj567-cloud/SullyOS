import { spliceJsonText } from './backupExport';
import { createLocalId } from './localId';
import { collectBlobRefs } from './backupBlobs';
import { isSharedSpaceKey } from './userSpaces';
import { isCanaryDeviceStorageKey } from './releaseChannel';
import { NAV_APPEARANCE_KEY } from './floatingSettings';
import { RECALL_RECEIPT_PREFIX } from './memoryPalace/recallReceipts';
import { PET_STATE_KEY } from './desktopPet/petRecord';
import { isSelfPet } from './desktopPet/self';
import type { PetState } from './desktopPet/state';
import { MARKET_RECORD_ID } from './vrWorld/marketStore';
import { isCloudGenStorageKey } from './cloudGen/types';
import { SCHEDULE_STOPPED_KEY } from './scheduleFeature';
import { isDisposableLocalKey, parseLegacyCreatorDraftKey } from './localDocumentKeys';
import { isChatDraft } from './localDocumentBackup';
import { isPrivateLocationKey } from './userLocationPrivacy';
import { CHAT_UNREAD_KEY } from './chatUnread';

// 「迁入为新用户」改编号规则的唯一一份。整份数据一次改完的 remapIndependentUser（independentUserImport.ts）也调用这里。
export const newImportedBlobId = () => `b_${Date.now().toString(36)}_${createLocalId().replace(/-/g, '')}`;

/** Connections and pending deliveries belong to the original installation, not the copied history. */
export const canMigrateLocalKey = (key: string) => !isSharedSpaceKey(key) && !isCanaryDeviceStorageKey(key)
    && !isDisposableLocalKey(key) && !parseLegacyCreatorDraftKey(key)
    && key !== CHAT_UNREAD_KEY && key !== NAV_APPEARANCE_KEY && key !== SCHEDULE_STOPPED_KEY && !isCloudGenStorageKey(key)
    && !isPrivateLocationKey(key) && !/user_spaces_catalog|import.*progress|^sully_(?:user_spaces|active_user_space|space_)|amsg|active.?msg|push_|notification_target|pending.*(?:job|result)/i.test(key);

const referenceField = (key: string) => /(?:Ids?|_ids?)$/.test(key)
    || ['id', 'key', 'sender', 'author', 'owner', 'speaker', 'target', 'from', 'to', 'members', 'participants', 'deliveredTo', 'romanticPairs', 'relatedTo', 'bubbleStyle', 'recordedBy'].includes(key);
const opaque = (value: unknown) => value instanceof Blob || value instanceof Date || value instanceof ArrayBuffer || ArrayBuffer.isView(value);
const proseFields = new Set(['name', 'title', 'description', 'systemPrompt', 'prompt', 'instructions', 'text', 'content', 'summary', 'capsuleNote', 'witnessNote', 'body', 'reason', 'thought', 'storyDate', 'openingDate', 'theaterStoryDate', 'theaterFollowingAnchor',
    'novelTitle', 'readingSummary', 'readingExcerpt', 'segmentExcerpt', 'sourceQuote', 'annotationExcerpts']);
const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export type IndependentUserRemap = ReturnType<typeof createIndependentUserRemap>;

/**
 * 「迁入为新用户」的逐页改编号，分两遍：
 * 1. 扫描：noteCharacter / noteMemory 只记角色、记忆节点、向量的旧编号；
 * 2. finish() 分配新编号，之后 row / collabRow / local 逐页改写。
 * 表按名字排序写入，memory_links 会排在 memory_nodes 前面，所以映射必须在写第一页之前建完。映射只含编号。
 */
export function createIndependentUserRemap(blobIds: Map<string, string>) {
    const sourceChars = new Set<string>(), sourceMemories = new Set<string>();
    const ids = new Map<string, string>(), charIds = new Map<string, string>();
    const storyIds = new Map<string, string>();
    let pattern: RegExp | null = null;

    const remapKey = (key: string) => {
        if (isSelfPet(key)) return key;
        if (ids.has(key)) return ids.get(key)!;
        // World-home DM IDs sort the two participants; new UUID ordering can be different.
        if (key.startsWith('dm_')) for (const [a, nextA] of charIds) {
            const prefix = `dm_${a}_`;
            if (key.startsWith(prefix) && charIds.has(key.slice(prefix.length))) return `dm_${[nextA, charIds.get(key.slice(prefix.length))!].sort().join('_')}`;
        }
        return pattern ? key.replace(pattern, (_all, prefix, id) => prefix + ids.get(id)) : key;
    };
    const assetId = (id: string) => {
        if (!blobIds.has(id)) blobIds.set(id, newImportedBlobId());
        return blobIds.get(id)!;
    };
    /** 引用字段里的一个编号迁入后变成什么。 */
    const reference = (value: string) => blobIds.get(value) || remapKey(value);
    // 桌宠阵容和合影里有几处用短字段记参与者，通用的 ...Id / ...Ids 规则认不出。
    const participant = (id: string) => isSelfPet(id) ? id : charIds.get(id) ?? id;
    const remapPetParticipants = (state: PetState) => {
        if (Array.isArray(state.active)) state.active = state.active.map(participant);
        if (Array.isArray(state.cards)) for (const card of state.cards) {
            if (Array.isArray(card?.c)) card.c = card.c.map(participant);
        }
        for (const pet of Object.values(state.pets ?? {})) {
            if (pet?.outing?.lead) pet.outing.lead = participant(pet.outing.lead);
            if (pet?.outing?.mate) pet.outing.mate = participant(pet.outing.mate);
        }
        if (Array.isArray(state.journal)) for (const entry of state.journal) {
            if (entry?.experience?.companion) entry.experience.companion = participant(entry.experience.companion);
        }
    };
    const walk = (value: any, key = ''): any => {
        // World keys are authored names. An object called "char_1" is not an ID.
        if (['initialWorld', 'theaterWorld', 'theaterWorldManual'].includes(key) && Array.isArray(value)) return structuredClone(value);
        if (key === 'storyOrigin' && typeof value?.theaterId === 'string') {
            return { ...value, theaterId: storyIds.get(value.theaterId) ?? value.theaterId };
        }
        if (typeof value === 'string') {
            if (proseFields.has(key)) return value;
            if (key === 'theaterId' && storyIds.has(value)) return storyIds.get(value);
            if (/^\s*[\[{]/.test(value)) {
                let parsed: any;
                try { parsed = JSON.parse(value); } catch { /* Not serialized data. */ }
                if (parsed && typeof parsed === 'object') {
                    return spliceJsonText(value, parsed, walk(parsed, key));
                }
            }
            const refs = new Set<string>(); collectBlobRefs(value, refs);
            if (refs.size) return value.replace(/blobref:([A-Za-z0-9_]+)/g, (_all, id) => `blobref:${assetId(id)}`);
            if (referenceField(key)) return reference(value);
            return value;
        }
        if (!value || typeof value !== 'object' || opaque(value)) return value;
        if (Array.isArray(value)) return value.map(item => walk(item, key));
        if ((value.format === 'live2d' || value.format === 'vrm') && value.assetId && !value.builtIn) assetId(value.assetId);
        const result: Record<string, any> = Object.create(null);
        for (const [field, item] of Object.entries(value)) {
            if (field === 'data' && value.id === PET_STATE_KEY) {
                result.data = walk(item, PET_STATE_KEY);
                continue;
            }
            // Cubism IDs and hand-drawn region IDs refer only to this model, even when they contain a character ID.
            if (value.format === 'live2d' && ['touchGroups', 'touchBindings', 'touchRegions', 'actions', 'activeWardrobeActionId', 'lipSyncParameterIds'].includes(field)) {
                result[field] = structuredClone(item);
                continue;
            }
            // Image messages and structured cards carry references in content; ordinary prose does not.
            const isLibraryCard = value.type === 'vr_card' && value.metadata?.room === 'library';
            const dataContent = field === 'content' && value.type && !isLibraryCard && !['text', 'system', 'voice'].includes(value.type);
            const creatorSelection = ['selected', 'itemColor', 'flipped', 'activeItemFocus'].includes(key);
            const receiptIds = field === 'ids' && key.startsWith(RECALL_RECEIPT_PREFIX);
            result[remapKey(field)] = walk(item, dataContent ? 'data' : creatorSelection || receiptIds ? 'id' : field);
        }
        if (key.split('#')[0] === 'widget:calendar' && charIds.has(value.config?.scope)) {
            result.config.scope = charIds.get(value.config.scope);
        }
        if (key === PET_STATE_KEY && value.version === 1) remapPetParticipants(result as PetState);
        if (value.type === 'pet_postcard' && Array.isArray(result.recipe?.c)) {
            result.recipe.c = result.recipe.c.map(participant);
        }
        return result;
    };
    const cleanLocal = (values: Record<string, any>) => Object.fromEntries(Object.entries(values)
        .filter(([key]) => canMigrateLocalKey(key))
        .map(([key, value]) => [remapKey(key), isChatDraft(key) ? value : walk(value, key)]));

    return {
        noteCharacter(id: unknown) {
            if (typeof id !== 'string' || !id || sourceChars.has(id)) throw new Error('备份中的角色编号无效或重复');
            sourceChars.add(id);
        },
        noteMemory(row: any) {
            const id = row?.memoryId || row?.id;
            if (typeof id === 'string') sourceMemories.add(id);
        },
        noteStory(row: any) {
            // Parent or root can have been deleted while their independent children survive.
            for (const id of [row?.id, row?.branch?.rootId, row?.branch?.parentId]) {
                if (typeof id === 'string' && id && !storyIds.has(id)) storyIds.set(id, createLocalId());
            }
        },
        /** 扫描结束后调用一次。角色先分配，记忆编号和角色编号相同时沿用角色的新编号。 */
        finish() {
            for (const id of sourceChars) { const next = createLocalId(); ids.set(id, next); charIds.set(id, next); }
            // Vector storage also exists remotely: reusing a memory ID can overwrite another user's vector.
            for (const id of sourceMemories) if (!ids.has(id)) ids.set(id, createLocalId());
            // A copied story needs its own remote vector partition as well as fresh memory IDs.
            const composite = [...charIds.keys()];
            for (const [oldId, newId] of storyIds) {
                const thread = 'story-theater:' + oldId;
                ids.set(thread, 'story-theater:' + newId);
                composite.push(thread);
            }
            // Keep the (potentially huge) memory map out of the composite-key regex.
            pattern = composite.length ? new RegExp(`(^|[_:/#-])(${composite.sort((a, b) => b.length - a.length).map(escape).join('|')})(?=$|[_:/#-])`, 'g') : null;
        },
        newId: (id: string) => ids.get(id),
        /** 和行里的引用字段同一套改法。给不经通用改写、原样进出的表（自定义 App 的写入记录）单独改它们记着的编号。 */
        reference,
        /** 主库一行；返回 null 表示这行属于原来那台设备，不迁入。 */
        row(store: string, row: any): any {
            if (store === 'vr_settings' && row.id === MARKET_RECORD_ID) return { id: MARKET_RECORD_ID, raw: walk(row.raw) };
            if (store === 'assets' && /user_spaces_catalog|amsg|active.?msg|pending.*(?:job|result)/i.test(row.id)) return null;
            const copy = walk(row);
            if (store === 'story_theaters') {
                copy.id = storyIds.get(row.id) ?? row.id;
                if (row.branch) {
                    copy.branch.parentId = storyIds.get(row.branch.parentId) ?? row.branch.parentId;
                    copy.branch.rootId = storyIds.get(row.branch.rootId) ?? row.branch.rootId;
                }
            }
            if (store === 'characters') {
                copy.activeMsg2Config = { ...copy.activeMsg2Config, enabled: false, instantChatEnabled: false, tasks: [] };
                delete copy.activeMsg2Config.lastSyncedAt; delete copy.activeMsg2Config.lastError;
                // Imported history must not trigger catch-up replies on the first reload.
                if (copy.awayMessage) copy.awayMessage = { ...copy.awayMessage, enabled: false };
                if (copy.dateLeaveReminder) copy.dateLeaveReminder = { ...copy.dateLeaveReminder, enabled: false };
            }
            // 两份存档可能连着同一台 Worker，照搬会让同一件事响两次；迁入后由用户重新打开。
            if (store === 'med_plans') delete copy.reminder;
            if (store === 'life_record_settings' && copy.waterReminder) copy.waterReminder = { ...copy.waterReminder, enabled: false, sender: 'app' };
            if (store === 'assets' && row.id === 'ls_mirror_v1') {
                // The mirror can repopulate localStorage at startup. Filter it just like live settings.
                let mirror = typeof row.data === 'string' ? JSON.parse(row.data) : row.data;
                mirror = { ...mirror, data: cleanLocal(mirror?.data || {}) };
                copy.data = typeof row.data === 'string' ? JSON.stringify(mirror) : mirror;
            }
            return copy;
        },
        /** 协同库一行；也可以整份传入 { 表名: 行[] }，结果相同。 */
        collabRow: (row: any) => walk(row),
        local: (local: Record<string, string>) => cleanLocal(local),
    };
}
