import React, { useEffect, useRef, useState } from 'react';
import { Trash, X } from '@phosphor-icons/react';
import type { CharacterProfile, GroupNpc } from '../../types';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import TokenImg from '../os/TokenImg';
import { useCropPicker } from '../os/ImageCropDialog';
import { putImageBlobDeduped } from '../../utils/blobRef';
import { safeFetchJson } from '../../utils/safeApi';
import { isRunnableLlmApi, resolveGlobalMainApi } from '../../utils/apiSlots';
import { readAssistantMessage } from '../../utils/assistantThinking';
import { isTruncatedCompletionAtOutputLimit, outputLimitIncompleteMessage } from '../../utils/outputLimit';
import { describeGenerationError } from '../../utils/generationRuns';
import { logShownInPlace, readFailureAdvice } from '../../utils/requestFailure';
import type { ErrorAdvice } from '../../utils/errorSelfCheck';
import GenerationStatus from '../os/GenerationStatus';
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
    const [failure, setFailure] = useState<ErrorAdvice | null>(null);
    // 编辑器卸载（弹窗关掉、换了群）时撤掉还在跑的生成：迟到的结果不能塞进别的群的草稿
    const generationRef = useRef<AbortController | null>(null);
    const mountedRef = useRef(true);
    useEffect(() => {
        mountedRef.current = true;
        return () => { mountedRef.current = false; generationRef.current?.abort(); };
    }, []);
    const avatarTargetRef = useRef<string | null>(null);

    // 换图不删旧图：令牌可能和别处共用，没人引用的交给孤儿清理。
    const avatarPicker = useCropPicker('群友头像', async blob => {
        const targetId = avatarTargetRef.current;
        if (!targetId) return;
        const { token: avatar } = await putImageBlobDeduped(blob);
        // 处理期间编辑器关掉了：草稿可能已经换成别的群，不再写入
        if (mountedRef.current) patch(targetId, { avatar });
    }, { round: true });

    const active = npcs.filter(npc => !npc.removedAt);
    const remaining = GROUP_NPC_MAX_ACTIVE - active.length;
    const patch = (id: string, changes: Partial<GroupNpc>) =>
        onChange(prev => prev.map(npc => npc.id === id ? { ...npc, ...changes } : npc));

    const remove = async (npc: GroupNpc) => {
        // 空白的一行直接删；写过内容的照删除规范先确认
        if ((npc.name.trim() || npc.persona.trim()) && !(await requestConfirm({
            title: `删除群友「${npc.name.trim() || '未命名'}」？`,
            message: 'TA 将不再在群内发言，已发送的消息会保留。',
            confirmText: '删除',
        }))) return;
        patch(npc.id, { removedAt: Date.now() });
    };

    const generate = async () => {
        const api = resolveGlobalMainApi(apiConfig);
        if (!isRunnableLlmApi(api)) {
            setFailure({ title: '尚未配置 API', action: '请在「设置」中填写 API 地址和模型。' });
            return;
        }
        const want = Math.min(count, remaining);
        if (want <= 0 || generating) return;
        const mode = direction.trim() ? 'guided' : 'random';
        const controller = new AbortController();
        generationRef.current = controller;
        setGenerating(true);
        setFailure(null);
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
                body: JSON.stringify({ ...buildGroupLlmParams({ ...api, reasoningEffort: undefined }, 'director'), messages: [{ role: 'user', content: prompt }] }),
                signal: controller.signal,
                __sullyShownInPlace: true,
            }, 0, 0, { appId: 'groupchat', appName: '群聊', purpose: '生成群友' });
            if (controller.signal.aborted) return;
            const parsed = parseGeneratedGroupNpcs(readAssistantMessage(data.choices?.[0]?.message).content);
            const fresh = parsed.filter(item => !taken.has(item.name)).slice(0, want);
            if (!fresh.length) {
                trackEvent('生成群友', { mode, result: 'empty' });
                // 被截断导致解析不出来时直接说原因，「请重试」没用
                setFailure(describeGenerationError(new Error(parsed.length
                    ? '生成的群友均与现有成员重名。请更换方向后重试。'
                    : isTruncatedCompletionAtOutputLimit(data) ? outputLimitIncompleteMessage() : '模型返回的内容格式有误。请重新生成。')));
                return;
            }
            onChange(prev => [...prev, ...fresh.map(item => createGroupNpc(item.name, item.persona))]);
            trackEvent('生成群友', { mode, result: 'ok' });
            const duplicated = parsed.filter(item => taken.has(item.name)).length;
            if (duplicated) addToast(`已跳过 ${duplicated} 位重名的群友`, 'info');
        } catch (error: any) {
            // 点了停止或编辑器已经关掉：这次生成作废，不提示也不计数
            if (controller.signal.aborted) return;
            if (!readFailureAdvice(error)) logShownInPlace('[GroupChat] 生成群友失败', error);
            trackEvent('生成群友', { mode, result: 'failed' });
            setFailure(describeGenerationError(error));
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
                            <div key={npc.id} className="flex gap-2.5 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 sully-chat-dialog-item">
                                <div className="relative h-9 w-9 shrink-0">
                                    <button type="button" aria-label={`更换${npc.name || '群友'}的头像`}
                                        onClick={() => { avatarTargetRef.current = npc.id; avatarPicker.open(); }}
                                        className="flex h-9 w-9 items-center justify-center overflow-hidden rounded-full text-sm font-bold text-white sully-chat-dialog-avatar" style={{ backgroundColor: avatar.color }}>
                                        {npc.avatar ? <TokenImg value={npc.avatar} alt="" className="h-full w-full object-cover" /> : avatar.letter}
                                    </button>
                                    {npc.avatar && (
                                        <button type="button" aria-label="恢复首字头像" onClick={() => patch(npc.id, { avatar: undefined })}
                                            className="before:absolute before:-top-2.5 before:-right-1.5 before:-bottom-2 before:-left-1 before:content-[''] absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full border border-white bg-slate-500 text-white sully-chat-dialog-action">
                                            <X size={9} weight="bold" />
                                        </button>
                                    )}
                                </div>
                                <div className="min-w-0 flex-1 space-y-1">
                                    <input value={npc.name} maxLength={GROUP_NPC_NAME_MAX} placeholder="名字" aria-label="群友名字"
                                        onChange={e => patch(npc.id, { name: e.target.value })}
                                        className="w-full bg-transparent text-xs font-bold text-slate-700 outline-none placeholder:text-slate-300 sully-chat-dialog-input" />
                                    <textarea value={npc.persona} maxLength={GROUP_NPC_PERSONA_MAX} rows={2} placeholder="人设" aria-label="群友人设"
                                        onChange={e => patch(npc.id, { persona: e.target.value })}
                                        className="w-full resize-none bg-transparent text-xs leading-snug text-slate-500 outline-none placeholder:text-slate-300 sully-chat-dialog-input" />
                                </div>
                                <button type="button" aria-label={`删除群友${npc.name}`} onClick={() => void remove(npc)}
                                    className="relative before:absolute before:-inset-2 before:content-[''] self-start rounded-lg p-1 text-red-500 hover:bg-red-50 hover:text-red-500 sully-chat-dialog-danger">
                                    <Trash size={16} weight="bold" />
                                </button>
                            </div>
                        );
                    })}
                </div>
            )}
            <div className="space-y-2 rounded-xl bg-slate-50 p-3 sully-chat-dialog-section">
                <input value={direction} onChange={e => setDirection(e.target.value)} placeholder="方向，留空随机" aria-label="生成方向"
                    className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 outline-none placeholder:text-slate-400 focus:border-primary/40 sully-chat-dialog-input" />
                <div className="flex flex-wrap items-center gap-1.5">
                    {Array.from({ length: GROUP_NPC_GENERATE_MAX }, (_, i) => i + 1).map(n => (
                        <button key={n} type="button" disabled={n > remaining} onClick={() => setCount(n)} aria-pressed={count === n}
                            data-selected={count === n || undefined} className={`relative before:absolute before:-inset-x-[3px] before:-inset-y-1.5 before:content-[''] h-7 w-7 rounded-lg text-xs font-bold disabled:opacity-30 ${count === n ? 'bg-primary-fill text-on-primary' : 'border border-slate-200 bg-white text-slate-500'} sully-chat-dialog-choice`}>
                            {n}
                        </button>
                    ))}
                    <span className="text-[11px] text-slate-500 sully-chat-dialog-note">位</span>
                    {/* 窄屏放不下时两颗按钮一起换到下一行 */}
                    <div className="ml-auto flex shrink-0 gap-1.5 whitespace-nowrap">
                        <button type="button" disabled={remaining <= 0} onClick={() => onChange(prev => [...prev, createGroupNpc()])}
                            className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 disabled:opacity-40 sully-chat-dialog-secondary">
                            添加
                        </button>
                        <button type="button" disabled={remaining <= 0 || generating} onClick={() => void generate()}
                            className="rounded-lg bg-primary-fill px-3 py-1.5 text-xs font-bold text-on-primary disabled:opacity-40 sully-chat-dialog-primary">
                            生成
                        </button>
                    </div>
                </div>
                <GenerationStatus className="sully-chat-generation" layout="inline" onRetry={() => void generate()} generation={{
                    running: generating, label: '正在生成群友', failure, dismiss: () => setFailure(null),
                    stop: () => { generationRef.current?.abort(); setGenerating(false); },
                }} />
            </div>
            {avatarPicker.element}
            {confirmDialog}
        </div>
    );
}
