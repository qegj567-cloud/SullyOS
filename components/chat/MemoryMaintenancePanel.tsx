import React, { useState } from 'react';
import type { APIConfig, CharacterProfile } from '../../types';
import Switch from '../os/Switch';
import GenerationStatus from '../os/GenerationStatus';
import MemoryTidyPausedNotice from '../MemoryTidyPausedNotice';
import { useGeneration } from '../../hooks/useGeneration';
import { memoryRunKey, recallRunInput, rememberRunInput } from '../../utils/memoryRuns';
import { assertVectorizeSucceeded } from '../../utils/vectorizeFailure';
import type { MemoryPalaceGlobalConfig } from '../../context/OSContext';
import { processNewMessagesWithAutoArchive } from '../../utils/memoryPalace/autoArchive';
import { EventBoxDB } from '../../utils/memoryPalace/db';
import { hasRunnableMemoryPalaceLlm, resolveMemoryPalaceLlm } from '../../utils/memoryPalace/pipeline';
import { EVENT_BOX_COMPRESSION_THRESHOLD } from '../../utils/memoryPalace/types';
import { maybeCompressEventBoxes } from '../../utils/memoryPalace/eventBoxCompression';
import { CLOUD_WAIT_LABEL } from '../../utils/memoryPalace/cloudWork';
import { takeCloudCompression } from '../../utils/memoryPalace/compressionCloud';
import { waitForCloudPlates } from '../../utils/memoryPalace/roomPlateCloud';
import { consolidateAllPlates } from '../../utils/memoryPalace/roomPlates';

const labels = ['提取记忆', '压缩事件盒', '整理门牌', '本轮完成'];
function readStep(id: string): number {
    try { return Math.max(0, Math.min(3, Number(localStorage.getItem('mp_manualStep_' + id)) || 0)); } catch { return 0; }
}
export default function MemoryMaintenancePanel({ config, update, char, userName, apiConfig }: {
    config: MemoryPalaceGlobalConfig; update: (patch: Partial<MemoryPalaceGlobalConfig>) => void;
    char?: CharacterProfile | null; userName: string; apiConfig?: Partial<APIConfig> | null;
}) {
    const [open, setOpen] = useState(false);
    const [step, setStep] = useState(() => readStep(char?.id || ''));
    const key = memoryRunKey.maintenance(char?.id || '');
    const [message, setMessage] = useState<string>(() => recallRunInput(key) ?? '');
    const generation = useGeneration(key, { onSettled: () => { setStep(readStep(char?.id || '')); setMessage(recallRunInput(key) ?? ''); } });
    const busy = generation.running;
    const advance = (next: number) => { localStorage.setItem('mp_manualStep_' + char!.id, String(next)); setStep(next); };
    const run = async () => {
        if (!char || busy || !config.manualMaintenance) return;
        if (!char.memoryPalaceEnabled) { setMessage('请先为该角色开启记忆宫殿。'); return; }
        const resolvedLlm = resolveMemoryPalaceLlm(config.lightLLM, apiConfig);
        if (!hasRunnableMemoryPalaceLlm(resolvedLlm)) { setMessage('请先在设置中配置主 API 或在记忆宫殿设置中配置副 API。'); return; }
        if (!config.embedding?.baseUrl || !config.embedding?.apiKey) { setMessage('请先在全局配置中填写 Embedding API。'); return; }
        setMessage('');
        rememberRunInput(key, undefined);
        const done = (next: number, text: string) => { localStorage.setItem('mp_manualStep_' + char.id, String(next)); rememberRunInput(key, text); };
        await generation.run(`正在${labels[step]}`, async gen => {
            const llm = { ...resolvedLlm, deferPlateMaintenance: true, signal: gen.signal };
            const emb = config.embedding;
            // 自动整理交出去的那一份还在云端跑时先等它
            const waiting = { signal: gen.signal, onWait: () => gen.progress(CLOUD_WAIT_LABEL) };
            if (step === 0) {
                let thrown: unknown;
                const result = await processNewMessagesWithAutoArchive([], char.id, char.name, emb, llm, userName, false, stage => gen.progress(stage), { manualMaintenanceStep: true, requireAllBatches: true, signal: gen.signal, onError: error => { thrown = error; } });
                const failed = result?.batches.find(batch => !batch.ok);
                if (result?.cloudPart && (failed || thrown)) assertVectorizeSucceeded(result, thrown); // 云端那份已经存入，和其余的失败一起说明
                if (failed) throw failed.cause ?? new Error(failed.error);
                if (!result) throw thrown ?? new Error('提取未完成，原文仍保留。请稍后重试。');
                if (result.skipReason === 'lock') throw new Error('已有提取任务正在运行。请稍后再试。');
                done(1, result.skipReason ? '原文尚未达到整理阈值，可继续检查已有事件盒。' : result.stored ? '记忆已提取并保存。下一步仅压缩一个达到条件的事件盒。' : '本批未提取到新记忆，原文仍保留。可继续检查已有事件盒。');
            } else if (step === 1) {
                const boxes = await EventBoxDB.getByCharId(char.id);
                const eligible = boxes.filter(box => box.liveMemoryIds.length >= EVENT_BOX_COMPRESSION_THRESHOLD);
                if (!eligible.length) done(2, '暂无待压缩的事件盒。下一步整理门牌。');
                else {
                    const byCloud = await takeCloudCompression(eligible[0], waiting);
                    gen.progress(`正在${labels[step]}`);
                    const result: { compressed: number; error?: unknown } = byCloud ? { compressed: 1 } : await maybeCompressEventBoxes([eligible[0].id], llm, emb, char.name, userName);
                    if (!result.compressed) throw result.error ?? new Error('该事件盒未完成压缩。原内容已保留，请稍后重试。');
                    const remaining = (await EventBoxDB.getByCharId(char.id)).filter(box => box.liveMemoryIds.length >= EVENT_BOX_COMPRESSION_THRESHOLD).length;
                    done(remaining ? 1 : 2, '已压缩 1 个事件盒。' + (remaining ? '还有 ' + remaining + ' 个，点击下一步继续压缩。' : '下一步整理门牌。'));
                }
            } else if (step === 2) {
                await waitForCloudPlates(char.id, waiting);
                gen.progress(`正在${labels[step]}`);
                const result = await consolidateAllPlates(char.id, char.name, userName, llm);
                done(3, '本轮完成，更新了 ' + result.updated.length + ' 块门牌。');
            }
        });
    };
    return <>
    {/* 手动分步维护本来就不自动整理，暂停与连接无关 */}
    {!config.manualMaintenance && <MemoryTidyPausedNotice charId={char?.id} />}
    <details style={{ marginTop: 24, fontSize: 12, color: '#64748b' }}>
        <summary style={{ cursor: 'pointer' }}>低频维护 · API 有频率限制时使用</summary>
        <div style={{ padding: 12, background: '#f8fafc', borderRadius: 12, marginTop: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}><Switch size="sm" checked={config.manualMaintenance === true} disabled={busy}
                onChange={next => update({ manualMaintenance: next })} />手动分步维护（所有角色）</label>
            <p>默认关闭。开启后暂停聊天后的自动提取和认知消化，需在角色记忆设置中手动推进。已启动的任务会继续结束。聊天召回照常使用已有记忆；待提取原文会继续保留。</p>
            <label>宫殿请求最小间隔（秒） <input type="number" min={1} max={3600} value={config.maintenanceIntervalSeconds || 60} disabled={busy}
                onChange={event => update({ maintenanceIntervalSeconds: Math.max(1, Math.min(3600, Number(event.target.value) || 60)) })}
                style={{ width: 70, color: '#1e293b', background: 'white', border: '1px solid #cbd5e1' }} /></label>
            <p>默认 60 秒。包括本页宫殿副 API 与向量请求；一步可能包含多个请求，逐个等待。其它设备、主聊天与已提交的云端任务不受此间隔限制。</p>
            {char && config.manualMaintenance && <button onClick={() => { setStep(readStep(char.id)); setOpen(true); }} style={{ padding: '8px 14px', color: '#fff', background: '#64748b', borderRadius: 8 }}>开始 / 继续维护</button>}
        </div>
        {open && char && <div role="dialog" aria-modal="true" aria-label="低频维护" style={{ position: 'fixed', inset: 0, zIndex: 200, background: '#0008', display: 'grid', placeItems: 'center', padding: 24 }}>
            <div style={{ background: 'white', color: '#334155', padding: 24, borderRadius: 20, maxWidth: 360, width: '100%' }}>
                <h3>{char.name} · {labels[step]}</h3>
                <p>提取记忆 → 逐盒压缩 → 整理门牌。每次点击仅推进当前步骤，完成后暂停。认知消化仍可在原入口单独手动运行。</p>
                {!busy && !generation.failure && <p role="status" style={{ whiteSpace: 'pre-wrap' }}>{message || '请点击下一步开始。关闭弹窗会保留步骤。'}</p>}
                <GenerationStatus layout="inline" className="mb-3" generation={generation} onRetry={() => void run()} />
                <div style={{ display: 'flex', gap: 12 }}>
                    <button style={{ minHeight: 40 }} onClick={() => setOpen(false)}>{busy ? '关闭' : '稍后继续'}</button>
                    {step === 3 ? <button className="min-h-10" disabled={busy} onClick={() => { advance(0); setMessage('准备开始下一轮。'); }}>新一轮</button> : <button style={{ minHeight: 40 }} disabled={busy} onClick={() => void run()}>下一步</button>}
                </div>
            </div>
        </div>}
    </details>
    </>;
}
