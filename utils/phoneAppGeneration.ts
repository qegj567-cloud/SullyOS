/**
 * 查手机「刷新数据」：模型回复怎么变成手机里的记录和联系人。本机生成和云端代跑（cloudGen/landers/checkPhone.ts）共用。
 */
import type { CharacterProfile, PhoneContact, PhoneEvidence } from '../types';
import { DB } from './db';
import { PHONE_GENERATION_COMMITTED, type PhoneGeneration } from './phoneGeneration';
import { PHONE_EVIDENCE_UNTITLED, phoneFieldToText } from './phoneEvidence';
import { matchRealChar, normName, upsertContact } from './relationshipChat';
import { extractContent, extractJson } from './safeApi';

export interface PhoneAppGenerationTask {
    /** 内置 App 的类型，或自定义 App 的编号。 */
    type: string;
    /** 私聊卡片上写的 App 名。 */
    logPrefix: string;
    /** 发请求那一刻的通讯录：等待期间用户删掉的不再加回来，改过的不被盖掉。 */
    baseContacts: PhoneContact[];
    /** 记录编号的前缀。云端那份固定用任务编号，同一份结果落地两次也只留一条。 */
    recordIdPrefix?: string;
}

/** 解析并写库，返回给用户看的结果。beforeSave 在写库前一刻调用。 */
export const landPhoneAppGeneration = async (
    data: unknown, char: CharacterProfile, characters: CharacterProfile[], userName: string | undefined,
    { type, logPrefix, baseContacts, recordIdPrefix }: PhoneAppGenerationTask, beforeSave: () => unknown,
): Promise<string> => {
    // extractContent + extractJson：兼容 Claude 返回格式（正文在 reasoning_content、
    // 包 ```json 代码块、夹散文、尾逗号、内层未转义引号…），裸 JSON.parse 解不出来会丢空。
    const json = extractJson(extractContent(data));
    if (!Array.isArray(json)) throw new Error('模型返回的内容格式有误。请重试。');

    const roster = characters.filter(c => c.id !== char.id).map(c => ({ id: c.id, name: c.name }));
    const allowFictional = char.phoneState?.allowFictionalContacts !== false;
    const records: PhoneEvidence[] = [];

    // 人际关系：累积本轮甄别出的联系人（chat / contacts 两种生成都会喂这里）
    let contacts: PhoneContact[] = [...baseContacts];
    const isContactBearing = type === 'chat' || type === 'contacts';
    // 关掉虚构联系人又没有认识的真实角色时，提示词要求返回空数组；其他情况的空数组是没生成出来
    if (!json.length && !(isContactBearing && !allowFictional)) throw new Error('模型未返回内容。请重试。');

    for (const item of json) {
        if (!item || typeof item !== 'object') continue;
        const recordTitle = phoneFieldToText(item.title, PHONE_EVIDENCE_UNTITLED);
        const recordDetail = phoneFieldToText(item.detail, '...');
        const recordValue = phoneFieldToText(item.value);

        // ---- 真假甄别 + 联系人 upsert ----
        let contactId: string | undefined;
        if (isContactBearing) {
            // 名字可能带「(身份)」后缀，剥出纯名字
            const pureName = recordTitle.replace(/[（(].*?[）)]/g, '').trim() || recordTitle;
            // 人际关系里不收录用户自己：机主的社交圈不该把 user 当成一个联系人
            if (userName && normName(pureName) === normName(userName)) continue;
            const linkedId = item.kind === 'real'
                ? (matchRealChar(item.linkedName || pureName, roster) || matchRealChar(pureName, roster))
                : matchRealChar(pureName, roster); // npc 也兜底匹配一次，防 LLM 漏标
            // 约束开启时丢弃所有非真实角色，确保 TA 只和神经链接里的角色来往
            if (!allowFictional && !linkedId) continue;
            // 真实角色统一用「原名」当联系人名（稳定去重 + 显示靠 identity 做备注名）；
            // 已有该真人的联系人则复用其名字，避免同一真人因别名生成出两条。
            const realChar = linkedId ? characters.find(c => c.id === linkedId) : undefined;
            const existingByLink = linkedId ? contacts.find(c => c.linkedCharId === linkedId) : undefined;
            const contactName = existingByLink?.name || realChar?.name || pureName;
            contacts = upsertContact(contacts, {
                name: contactName,
                identity: item.identity,
                kind: linkedId ? 'real' : 'npc',
                linkedCharId: linkedId,
                avatar: linkedId ? realChar?.avatar : undefined,
                affinity: typeof item.affinity === 'number' ? item.affinity : undefined,
                note: type === 'contacts' ? recordDetail : undefined,
                lastInteraction: Date.now(),
            });
            contactId = contacts.find(c => (linkedId && c.linkedCharId === linkedId) || normName(c.name) === normName(contactName))?.id;
        }

        // contacts 模式只建联系人，不落聊天卡片/记录。通讯录按最近往来排序，隔开一点才有先后
        if (type === 'contacts') {
            await new Promise(r => setTimeout(r, 30));
            continue;
        }

        records.push({
            id: `${recordIdPrefix ?? `rec-${Date.now()}-${Math.random()}`}-${records.length}`,
            type,
            title: recordTitle,
            detail: recordDetail,
            value: recordValue || undefined,
            timestamp: Date.now(),
            contactId,
        });
        // 记录按时间排序，隔开一点才保得住模型给的先后
        await new Promise(r => setTimeout(r, 50));
    }

    // Phone records and their chat cards commit together, even after this page unmounts.
    beforeSave();
    await DB.savePhoneGeneration(char.id, { records, ...(isContactBearing ? { contacts, baseContacts } : {}) }, logPrefix);
    return type === 'contacts' ? `已扫描 ${contacts.length} 位联系人` : `已刷新 ${records.length} 条数据`;
};

/**
 * 云端那份可能是另一个标签页写进库的，这一页内存里没有：看不到新内容，之后整份保存角色时还会把它盖掉。
 * 从库里读出来并回内存，已经有的不会重复。
 */
export const syncLandedPhoneGeneration = async (charId: string, type: string): Promise<void> => {
    const state = (await DB.getCharacter(charId))?.phoneState;
    if (!state) return;
    const generation: PhoneGeneration = type === 'contacts'
        ? { records: [], contacts: state.contacts || [] } : { records: (state.records || []).filter(r => r.type === type) };
    window.dispatchEvent(new CustomEvent(PHONE_GENERATION_COMMITTED, { detail: { charId, generation } }));
};
