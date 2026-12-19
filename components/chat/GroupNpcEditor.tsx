import React, { useEffect, useRef, useState } from 'react';
import { Trash, X } from '@phosphor-icons/react';
import type { CharacterProfile, GroupNpc } from '../../types';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import TokenImg from '../os/TokenImg';
import { processImage } from '../../utils/file';
import { migrateDataUrlToRef } from '../../utils/blobRef';
import { safeFetchJson } from '../../utils/safeApi';
import { isRunnableLlmApi, resolveGlobalMainApi } from '../../utils/apiSlots';
import { readAssistantMessage } from '../../utils/assistantThinking';
import { isOutputLimitError, isTruncatedCompletionAtOutputLimit, outputLimitIncompleteMessage, outputLimitShortMessage } from '../../utils/outputLimit';
import { trackEvent } from '../../utils/analytics';
import { chatCharacterDisplayName } from '../../utils/characterRemark';
import { buildGroupLlmParams } from '../../utils/groupChat/requestPipeline';
import {
    GROUP_NPC_GENERATE_MAX,
    GROUP_NPC_MAX_ACTIVE,
    GROUP_NPC_NAME_MAX,
    GROUP_NPC_PERSONA_MAX,
    buildGroupNpcGenerationPrompt,
    createGroupNpc,
    groupNpcAvatar,
    parseGeneratedGroupNpcs,
    reservedGroupNpcNames,
} from '../../utils/groupChat/npc';

/**
 * 群友列表的编辑器：建群弹窗和群设置共用。改动只进父组件的草稿，点保存时才落库
 * （保存前由 finalizeGroupNpcs 整理重名、墓碑和上限）。
 */
export default function GroupNpcEditor({ npcs, onChange, groupName, members }: {
    /** 含已删除的墓碑；列表只显示在场的。 */
    npcs: GroupNpc[];
    onChange: React.Dispatch<React.SetStateAction<GroupNpc[]>>;
    groupName: string;
    members: CharacterProfile[];
}) {
    const { apiConfig, userProfile, addToast } = useOS();
    // 编辑器在 Modal 里，确认框要挂到 body 才不被 Modal 的 transform 裁掉
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [count, setCount] = useState(3);
    const [direction, setDirection] = useState('');
    const [generating, setGenerating] = useState(false);
    // 编辑器卸载（弹窗关掉、换了群）时撤掉还在跑的生成：迟到的结果不能塞进别的群的草稿
    const generationRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; generationRef.current?.abort(); };
    }, []);
    const avatarInputRef = useRef<HTMLInputElement>(null);
    const avatarTargetRef = useRef<string | null>(null);

    // 和群头像同一条路：压缩成 data URL，再存成令牌（转不动时原样留 data URL，图不会丢）。
    // 换图不删旧图：令牌可能和别处共用，没人引用的交给孤儿清理。
    const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        const targetId = avatarTargetRef.current;
        e.target.value = '';
        if (!file || !targetId) return;
        try {
            const avatar = await migrateDataUrlToRef(await processImage(file));
            // 处理期间编辑器关掉了：草稿可能已经换成别的群，不再写入
            if (mountedRef.current) patch(targetId, { avatar });
        } catch {
            addToast('图片处理失败', 'error');
        }
    };

    const active = npcs.filter(npc => !npc.removedAt);
    const remaining = GROUP_NPC_MAX_ACTIVE - active.length;
    const patch = (id: string, changes: Partial<GroupNpc>) =>
        onChange(prev => prev.map(npc => npc.id === id ? { ...npc, ...changes } : npc));

    const remove = async (npc: GroupNpc) => {
        // 空白的一行直接删；写过内容的照删除规范先确认
        if ((npc.name.trim() || npc.persona.trim()) && !(await requestConfirm({
            title: `删除群友「${npc.name.trim() || '未命名'}」？`,
            message: 'TA 不再在群里发言，已经发过的消息保留。',
            confirmText: '删除',
        }))) return;
        patch(npc.id, { removedAt: Date.now() });
    };

    const generate = async () => {
        const api = resolveGlobalMainApi(apiConfig);
        if (!isRunnableLlmApi(api)) {
            addToast('请先在设置里填好 API', 'error');
            return;
        }
        const want = Math.min(count, remaining);
        if (want <= 0 || generating) return;
        const mode = direction.trim() ? 'guided' : 'random';
        const controller = new AbortController();
        generationRef.current = controller;
        setGenerating(true);
        try {
            const existingNames = active.map(npc => npc.name.trim()).filter(Boolean);
            const taken = new Set([
                ...reservedGroupNpcNames(members.map(m => ({ name: m.name, displayName: chatCharacterDisplayName(m) })), userProfile.name || ''),
                ...existingNames,
            ]);
            const prompt = buildGroupNpcGenerationPrompt({
                groupName: groupName.trim() || '群聊',
                userName: userProfile.name || '用户',
                members: members.map(m => ({ name: m.name, hint: (m.description || '').split('\n')[0].trim().slice(0, 40) })),
                existingNames,
                count: want,
                direction,
            });
            const data = await safeFetchJson(`${api.baseUrl.replace(/\/+$/, '')}/chat/completions`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${api.apiKey || 'sk-none'}` },
                body: JSON.stringify({ ...buildGroupLlmParams(api, 'director'), messages: [{ role: 'user', content: prompt }] }),
                signal: controller.signal,
            }, 0, 0, { appId: 'groupchat', appName: '群聊', purpose: '生成群友' });
            if (controller.signal.aborted) return;
            const parsed = parseGeneratedGroupNpcs(readAssistantMessage(data.choices?.[0]?.message).content);
            const fresh = parsed.filter(item => !taken.has(item.name)).slice(0, want);
            if (!fresh.length) {
                trackEvent('生成群友', { mode, result: 'empty' });
                // 被截断导致解析不出来时直接说原因，「请重试」没用
                addToast(parsed.length
                    ? '生成的群友都和现有的人重名了，换个方向再试试'
                    : isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : '没有生成出群友，请重试', 'info');
                return;
            }
            onChange(prev => [...prev, ...fresh.map(item => createGroupNpc(item.name, item.persona))]);
            trackEvent('生成群友', { mode, result: 'ok' });
            const duplicated = parsed.filter(item => taken.has(item.name)).length;
            if (duplicated) addToast(`跳过了 ${duplicated} 位重名的群友`, 'info');
        } catch (error: any) {
            // 编辑器已经关掉：这次生成作废，不提示也不计数
            if (controller.signal.aborted) return;
            console.error('[GroupChat] 生成群友失败', error);
            trackEvent('生成群友', { mode, result: 'failed' });
            addToast(isOutputLimitError(error) ? outputLimitShortMessage(error.fixedLimit) : `生成群友失败：${error?.message || error}`, 'error');
        } finally {
            if (generationRef.current === controller) generationRef.current = null;
            if (!controller.signal.aborted) setGenerating(false);
        }
    };

    return (
        <div className="space-y-3">
            {active.length > 0 && (
                <div className="space-y-2">
                    {active.map(npc => {
                        const avatar = groupNpcAvatar(npc);
                        return (
                            <div key={npc.id} className="flex gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5">
                                <div className="relative h-9 w-9 shrink-0">
                                    <button type="button" aria-label={`更换${npc.name || '群友'}的头像`}
                                        onClick={() => { avatarTargetRef.current = npc.id; avatarInputRef.current?.click(); }}
                                        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white" style={{ backgroundColor: avatar.color }}>
                                        {npc.avatar ? <TokenImg value={npc.avatar} alt="" className="h-full w-full object-cover" /> : avatar.letter}
                                    </button>
                                    {npc.avatar && (
                                        <button type="button" aria-label="换回首字头像" onClick={() => patch(npc.id, { avatar: undefined })}
                                            className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-slate-500 text-white">
                                            <X size={9} weight="bold" />
                                        </button>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                    <input value={npc.name} maxLength={GROUP_NPC_NAME_MAX} placeholder="名字" aria-label="群友名字"
                                        onChange={e => patch(npc.id, { name: e.target.value })}
                                        className="w-full bg-transparent text-xs font-bold text-slate-700 outline-none placeholder:text-slate-300" />
                                    <textarea value={npc.persona} maxLength={GROUP_NPC_PERSONA_MAX} rows={2} placeholder="人设" aria-label="群友人设"
                                        onChange={e => patch(npc.id, { persona: e.target.value })}
                                        className="w-full resize-none bg-transparent text-[11px] leading-snug text-slate-500 outline-none placeholder:text-slate-300" />
                                </div>
                                <button type="button" aria-label={`删除群友${npc.name}`} onClick={() => void remove(npc)}
                                    className="self-start rounded-lg p-1 text-red-400 hover:bg-red-50 hover:text-red-500">
                                    <Trash size={16} weight="bold" />
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}
            <div className="space-y-2 rounded-xl bg-slate-50 p-3">
                <input value={direction} onChange={e => setDirection(e.target.value)} placeholder="方向，留空随机" aria-label="生成方向"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none placeholder:text-slate-400 focus:border-primary/40" />
                <div className="flex items-center gap-1.5">
                    {Array.from({ length: GROUP_NPC_GENERATE_MAX }, (_, i) => i + 1).map(n => (
                        <button key={n} type="button" disabled={n > remaining} onClick={() => setCount(n)} aria-pressed={count === n}
                            className={`h-7 w-7 rounded-lg text-[11px] font-bold disabled:opacity-30 ${count === n ? 'bg-primary-fill text-on-primary' : 'border border-slate-200 bg-white text-slate-500'}`}>
                            {n}
                        </button>
                    ))}
                    <span className="text-[10px] text-slate-400">位</span>
                    <div className="flex-1" />
                    <button type="button" disabled={remaining <= 0} onClick={() => onChange(prev => [...prev, createGroupNpc()])}
                        className="rounded-lg bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-600 disabled:opacity-40">
                        添加
                    </button>
                    <button type="button" disabled={remaining <= 0 || generating} onClick={() => void generate()}
                        className="rounded-lg bg-primary-fill px-3 py-1.5 text-[11px] font-bold text-on-primary disabled:opacity-40">
                        {generating ? '生成中…' : '生成'}
                    </button>
                </div>
            </div>
            <input ref={avatarInputRef} type="file" accept="image/*" className="hidden" onChange={e => void handleAvatarFile(e)} />
            {confirmDialog}
        </div>
    );
}
