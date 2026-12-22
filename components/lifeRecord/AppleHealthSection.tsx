import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useOS } from '../../context/OSContext';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import { markAmsgStateDirtyForAll } from '../../utils/amsgStateSync';
import { trackDiaryEvent } from '../../utils/analytics';
import {
    APPLE_HEALTH_SHARING_AVAILABLE, formatHealthMinutes, readAppleHealthDay, readAppleHealthSettings,
    requestAppleHealthAccess, writeAppleHealthSettings, type AppleHealthDay, type AppleHealthSettings,
} from '../../utils/appleHealth';
import { ROW_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import Modal from '../os/Modal';
import Switch from '../os/Switch';
import { LifeIcons, OrnateFanCard, OrnateSectionTitle } from './OrnatePrimitives';

/** 系统不告知读取权限是否被拒，只表现为没有数据，所以没数据时一律指到系统里查看权限的位置。 */
const PERMISSION_PATH = '「健康」App 的「个人资料 › 隐私 › App」';

type DayState = { status: 'loading' } | { status: 'failed' } | { status: 'ready'; day: AppleHealthDay };

/** 生活记录里的 Apple 健康：开关、当前这一天的数据和设置弹窗。数据只在这份组件状态里，离开页面就没了。 */
export function useAppleHealth(date: string) {
    const { addToast, apiConfig, characters, userProfile, groups, realtimeConfig } = useOS();
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const [settings, setSettings] = useState(readAppleHealthSettings);
    const [state, setState] = useState<DayState>({ status: 'loading' });
    const [refresh, setRefresh] = useState(0);
    const [showSettings, setShowSettings] = useState(false);
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        if (!settings.connected) return;
        const onVisible = () => { if (document.visibilityState === 'visible') setRefresh(n => n + 1); };
        document.addEventListener('visibilitychange', onVisible);
        return () => document.removeEventListener('visibilitychange', onVisible);
    }, [settings.connected]);

    useEffect(() => { setState({ status: 'loading' }); }, [date, settings.connected]);
    useEffect(() => {
        if (!settings.connected) return;
        let current = true;
        readAppleHealthDay(date).then(
            day => { if (current) setState({ status: 'ready', day }); },
            error => {
                console.warn('[AppleHealth] 生活记录读取失败', error);
                if (current) setState({ status: 'failed' });
            },
        );
        return () => { current = false; };
    }, [date, settings.connected, refresh]);

    /** 存下开关，并让云端那份角色上下文跟上：关掉任何一项都要让 Worker 上带着旧数据的那份作废。 */
    const save = (next: AppleHealthSettings): boolean => {
        const before = readAppleHealthSettings();
        try {
            writeAppleHealthSettings(next);
        } catch (error) {
            console.error('[AppleHealth] 开关保存失败', error);
            addToast('无法保存设置，请检查存储空间', 'error');
            return false;
        }
        const after = readAppleHealthSettings();
        setSettings(after);
        if (before.shareInCloud !== after.shareInCloud) {
            markAmsgStateDirtyForAll({ characters, userProfile, groups, realtimeConfig }, after.shareInCloud ? 'refresh' : 'invalidate');
        }
        return true;
    };

    /** 失败后的「重试」也走这里：换过手机或重装后系统会重新询问，已经选过时不再弹出。 */
    const connect = async () => {
        if (busy) return;
        setBusy(true);
        try {
            await requestAppleHealthAccess();
            if (!settings.connected) {
                if (!save({ connected: true, shareWithCharacters: false, shareInCloud: false })) return;
                trackDiaryEvent('切换Apple健康', { 项目: '读取', 结果: 'on' });
            }
            setRefresh(n => n + 1);
        } catch (error) {
            console.error('[AppleHealth] 请求读取失败', error);
            trackDiaryEvent('切换Apple健康', { 项目: '读取', 结果: '失败' });
            addToast((error as { code?: string })?.code === 'unavailable' ? '此设备不支持 Apple 健康' : '无法连接 Apple 健康，请重试', 'error');
        } finally {
            setBusy(false);
        }
    };

    const disconnect = () => {
        if (!save({ connected: false, shareWithCharacters: false, shareInCloud: false })) return;
        trackDiaryEvent('切换Apple健康', { 项目: '读取', 结果: 'off' });
        setShowSettings(false);
    };

    const toggleShare = async (on: boolean) => {
        if (on) {
            let host = '';
            try { host = new URL(apiConfig.baseUrl).host; } catch { /* 没填或填得不完整，只写去哪里看 */ }
            const agreed = await requestConfirm({
                title: '将健康数据发给角色？',
                variant: 'info',
                confirmText: '同意并开启',
                cancelText: '不同意',
                message: (
                    <div className="space-y-2 text-left">
                        <p>发送内容：当天的睡眠、步数、活动消耗和体能训练的摘要，不含原始记录。</p>
                        <p>接收方：你在「设置 → API 配置」和角色独立 API 中配置的模型服务商{host ? `（当前为 ${host}）` : ''}。数据送达后由该服务商按其规则处理。</p>
                        <p>开启主动消息 2.0 时，摘要还会保存在你自己的 Worker 中，可单独关闭。</p>
                        <p>仅已开启「生活记录注入」的角色可以看到，并受「锻炼」「睡眠」分项开关限制。可随时关闭。</p>
                    </div>
                ),
            });
            if (!agreed) {
                trackDiaryEvent('切换Apple健康', { 项目: '发给角色', 结果: '不同意' });
                return;
            }
        }
        if (save({ connected: true, shareWithCharacters: on, shareInCloud: on })) {
            trackDiaryEvent('切换Apple健康', { 项目: '发给角色', 结果: on ? 'on' : 'off' });
        }
    };

    const toggleCloud = (on: boolean) => {
        if (save({ connected: true, shareWithCharacters: true, shareInCloud: on })) {
            trackDiaryEvent('切换Apple健康', { 项目: '云端生成也带', 结果: on ? 'on' : 'off' });
        }
    };

    const dialogs = (
        <>
            {showSettings && createPortal(
                <Modal isOpen title="Apple 健康" onClose={() => setShowSettings(false)}>
                    <div className={ROW_CLASS}>
                        <span className="min-w-0 flex-1">
                            <span className={ROW_TITLE_CLASS}>读取并显示</span>
                            <span className={ROW_SUB_CLASS}>读取权限可在{PERMISSION_PATH}中更改。</span>
                        </span>
                        <Switch aria-label="读取并显示" checked onChange={disconnect} />
                    </div>
                    {APPLE_HEALTH_SHARING_AVAILABLE && (
                        <div className={ROW_CLASS}>
                            <span className="min-w-0 flex-1">
                                <span className={ROW_TITLE_CLASS}>发给角色</span>
                                <span className={ROW_SUB_CLASS}>摘要会发送给你配置的模型服务商。</span>
                            </span>
                            <Switch aria-label="发给角色" checked={settings.shareWithCharacters} onChange={on => void toggleShare(on)} />
                        </div>
                    )}
                    {settings.shareWithCharacters && (
                        <div className={ROW_CLASS}>
                            <span className="min-w-0 flex-1">
                                <span className={ROW_TITLE_CLASS}>云端生成也带健康数据</span>
                                <span className={ROW_SUB_CLASS}>用于即时对话和主动消息，摘要会保存在你自己的 Worker 中。</span>
                            </span>
                            <Switch aria-label="云端生成也带健康数据" checked={settings.shareInCloud} onChange={toggleCloud} />
                        </div>
                    )}
                </Modal>,
                document.body,
            )}
            {confirmDialog}
        </>
    );

    return { connected: settings.connected, state, busy, connect, openSettings: () => setShowSettings(true), dialogs };
}

const clock = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

const Stat: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div className="rounded-xl px-2.5 py-2 min-w-0" style={{ background: 'var(--lf-card-alt)', border: '1px solid var(--lf-rule)' }}>
        <div className="text-[10.5px]" style={{ color: 'var(--lf-muted)' }}>{label}</div>
        <div className="text-[13px] font-bold tabular-nums mt-0.5" style={{ color: 'var(--lf-ink)' }}>{value}</div>
    </div>
);

/** 「今日」「锻炼」「睡眠」三处共用的小卡片，show 决定列哪几类。没连接时显示连接入口。 */
export const AppleHealthCard: React.FC<{
    health: ReturnType<typeof useAppleHealth>;
    dateLabel: string;
    show: { sleep?: boolean; activity?: boolean };
}> = ({ health, dateLabel, show }) => {
    const { connected, state, busy, connect, openSettings } = health;
    const action = (label: string, onClick: () => void) => (
        <button type="button" disabled={busy} onClick={onClick} className="px-3 py-1.5 rounded-xl text-xs font-bold lf-btn-brass disabled:opacity-60">
            {label}
        </button>
    );
    if (!connected) {
        return (
            <OrnateFanCard className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-2 min-w-0 text-[13px] font-bold" style={{ color: 'var(--lf-ink)' }}>
                    {LifeIcons.watch('var(--lf-crimson)')}
                    <span>Apple 健康</span>
                </span>
                {action('连接', () => void connect())}
            </OrnateFanCard>
        );
    }

    const day = state.status === 'ready' ? state.day : null;
    const sleep = show.sleep ? day?.sleep ?? null : null;
    const steps = show.activity ? day?.steps ?? null : null;
    const kcal = show.activity ? day?.activeKcal ?? null : null;
    const workouts = show.activity ? day?.workouts ?? [] : [];
    const hasData = !!sleep || steps !== null || kcal !== null || workouts.length > 0;
    return (
        <OrnateFanCard>
            <OrnateSectionTitle title={`${dateLabel} Apple 健康`} rightSlot={action('设置', openSettings)} />
            {state.status === 'loading' && <p className="text-xs" style={{ color: 'var(--lf-muted)' }}>正在读取…</p>}
            {state.status === 'failed' && (
                <div className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--lf-muted)' }}>
                    <span>无法读取 Apple 健康数据</span>
                    {action('重试', () => void connect())}
                </div>
            )}
            {day && !hasData && (
                <p className="text-xs leading-relaxed" style={{ color: 'var(--lf-muted)' }}>
                    暂无数据。可在{PERMISSION_PATH}中查看读取权限。
                </p>
            )}
            {hasData && (
                <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                        {sleep && <Stat label={sleep.inBedOnly ? '卧床' : '睡眠'} value={formatHealthMinutes(sleep.minutes)} />}
                        {sleep && <Stat label={sleep.inBedOnly ? '上床～起床' : '入睡～醒来'} value={`${clock(sleep.start)}～${clock(sleep.end)}`} />}
                        {steps !== null && <Stat label="步数" value={steps.toLocaleString()} />}
                        {kcal !== null && <Stat label="活动消耗" value={`${kcal} 千卡`} />}
                    </div>
                    {!!sleep?.otherMinutes && (
                        <p className="text-xs" style={{ color: 'var(--lf-muted)' }}>其他时段睡眠 {formatHealthMinutes(sleep.otherMinutes)}</p>
                    )}
                    {workouts.map((w, i) => (
                        <div key={i} className="flex items-center justify-between gap-2 text-xs" style={{ color: 'var(--lf-ink)' }}>
                            <span className="min-w-0 truncate">{w.name}</span>
                            <span className="shrink-0 tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                                {formatHealthMinutes(w.minutes)}{w.kcal ? ` · ${w.kcal} 千卡` : ''}
                            </span>
                        </div>
                    ))}
                </div>
            )}
        </OrnateFanCard>
    );
};
