import React, { useEffect, useRef, useState } from 'react';
import type { WorkoutRoutine } from '../../types';
import { formatSecondsClock, getMoveThumbs } from '../../utils/videoRoutineExtractor';
import TokenImg from '../os/TokenImg';
import { useImageViewer } from '../os/ImageViewer';
import { CompassStarIcon, FourPointStar, WaxSealStamp } from './OrnatePrimitives';

export interface RoutineIntervalPlayerProps {
    routine: WorkoutRoutine;
    onClose: () => void;
    onCompleteWorkout: (routine: WorkoutRoutine, elapsedMinutes: number) => Promise<void>;
}

function playGentleChime(kind: 'tick' | 'switch' | 'done') {
    try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        const now = ctx.currentTime;
        if (kind === 'tick') {
            osc.frequency.setValueAtTime(528, now);
            gain.gain.setValueAtTime(0.06, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.13);
        } else if (kind === 'switch') {
            osc.frequency.setValueAtTime(660, now);
            osc.frequency.setValueAtTime(880, now + 0.11);
            gain.gain.setValueAtTime(0.09, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.3);
        } else {
            osc.frequency.setValueAtTime(523.25, now);
            osc.frequency.setValueAtTime(659.25, now + 0.12);
            osc.frequency.setValueAtTime(783.99, now + 0.24);
            gain.gain.setValueAtTime(0.1, now);
            gain.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
            osc.connect(gain);
            gain.connect(ctx.destination);
            osc.start(now);
            osc.stop(now + 0.46);
        }
        window.setTimeout(() => { ctx.close().catch(() => {}); }, 600);
    } catch {
        // 静音或浏览器限制时静默跳过
    }
}

export const RoutineIntervalPlayer: React.FC<RoutineIntervalPlayerProps> = ({
    routine,
    onClose,
    onCompleteWorkout,
}) => {
    const moves = routine.moves;
    const [index, setIndex] = useState(0);
    const [secondsLeft, setSecondsLeft] = useState(() => moves[0]?.durationSec || 40);
    const [running, setRunning] = useState(true);
    const [soundOn, setSoundOn] = useState(true);
    const [finished, setFinished] = useState(false);
    const startedAtRef = useRef(Date.now());
    const { show, viewer } = useImageViewer();

    useEffect(() => {
        if (!running || finished) return;
        let sentinel: any = null;
        const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<any> } };
        nav.wakeLock?.request('screen').then(s => { sentinel = s; }).catch(() => {});
        return () => { sentinel?.release?.().catch?.(() => {}); };
    }, [running, finished]);

    useEffect(() => {
        if (!running || finished) return;
        const timer = window.setInterval(() => {
            setSecondsLeft(prev => {
                if (prev > 1) {
                    if (soundOn && prev <= 4) playGentleChime('tick');
                    return prev - 1;
                }
                setIndex(curIdx => {
                    if (curIdx + 1 < moves.length) {
                        const nextIdx = curIdx + 1;
                        if (soundOn) playGentleChime('switch');
                        setSecondsLeft(moves[nextIdx].durationSec || 30);
                        return nextIdx;
                    }
                    if (soundOn) playGentleChime('done');
                    setRunning(false);
                    setFinished(true);
                    return curIdx;
                });
                return 0;
            });
        }, 1000);
        return () => window.clearInterval(timer);
    }, [running, finished, moves, soundOn]);

    const current = moves[index] || moves[0];
    const currentThumbs = getMoveThumbs(current);
    const nextMove = moves[index + 1];
    const viewThumb = (at: number) => show(currentThumbs.map(value => ({ sources: [value], name: current.name })), at);
    const progressPct = current?.durationSec
        ? Math.min(100, Math.max(0, ((current.durationSec - secondsLeft) / current.durationSec) * 100))
        : 0;

    const jumpTo = (nextIdx: number) => {
        const clamped = Math.max(0, Math.min(moves.length - 1, nextIdx));
        setFinished(false);
        setIndex(clamped);
        setSecondsLeft(moves[clamped]?.durationSec || 30);
    };

    const handleFinishCheckIn = async () => {
        const elapsedMin = Math.max(
            1,
            Math.round((finished ? routine.totalDurationSec : (Date.now() - startedAtRef.current) / 1000) / 60) || Math.round(routine.totalDurationSec / 60) || 5,
        );
        await onCompleteWorkout(routine, elapsedMin);
    };

    return (
        <div
            role="dialog"
            aria-label={`正在跟练：${routine.title}`}
            className="absolute inset-0 z-[120] flex flex-col justify-between p-4 pl-[max(1rem,var(--safe-left,0px))] pr-[max(1rem,var(--safe-right,0px))] select-none overflow-y-auto short:overflow-hidden"
            style={{
                background: 'linear-gradient(180deg, var(--lf-desk-top) 0%, var(--lf-desk-bot) 100%)',
                color: 'var(--lf-ink)',
                paddingTop: 'calc(var(--safe-top, 0px) + 14px)',
                paddingBottom: 'calc(var(--safe-bottom, 0px) + 16px)',
            }}
        >
            {/* 顶栏 */}
            <div className="flex items-center justify-between gap-2 pb-2 shrink-0">
                <button
                    type="button"
                    onClick={onClose}
                    className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] px-3 py-1.5 text-xs font-semibold lf-btn-brass bg-white/85"
                >
                    ✕ 退出
                </button>
                <div className="text-center min-w-0 flex-1">
                    <div className="text-xs font-bold truncate" style={{ color: 'var(--lf-crimson)' }}>
                        {routine.title}
                    </div>
                    <div className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                        动作 {index + 1} / {moves.length}
                    </div>
                </div>
                <button
                    type="button"
                    onClick={() => setSoundOn(v => !v)}
                    className="px-3 py-1.5 text-xs font-semibold lf-btn-brass bg-white/85"
                >
                    {soundOn ? '✦ 报时开' : '静音'}
                </button>
            </div>

            {/* 中央白纸焦点卡片（支持 0~4 张动作分解图同屏展示） */}
            <div className="lf-hero-note my-auto flex flex-col items-center text-center space-y-3 py-5 short:min-h-0 short:overflow-y-auto short:space-y-1.5 short:py-2.5 short:[&>*]:shrink-0">
                <span aria-hidden className="lf-washi-tape" />

                {finished ? (
                    <div className="space-y-3 py-4 flex flex-col items-center">
                        <CompassStarIcon size={34} color="var(--lf-chip-active-bg)" />
                        <WaxSealStamp text="整套完成" active />
                        <h3 className="text-xl font-bold" style={{ color: 'var(--lf-ink)' }}>
                            跟练打卡完成啦！
                        </h3>
                        <p className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                            共完成 {moves.length} 组动作 · 约 {Math.max(1, Math.round(routine.totalDurationSec / 60))} 分钟
                        </p>
                    </div>
                ) : (
                    <>
                        <span
                            className="px-3 py-1 rounded-full text-xs font-bold"
                            style={{
                                background: 'var(--lf-chip-bg)',
                                color: 'var(--lf-crimson)',
                                border: '1px solid var(--lf-rule-strong)',
                            }}
                        >
                            {current.isRest ? '组间休息' : (current.tag || '动作进行中')}
                        </span>

                        <h3 className="text-lg font-bold px-2 leading-snug short:max-w-[60%]" style={{ color: 'var(--lf-ink)' }}>
                            {current.name}
                        </h3>

                        {/* 1 张大图 / 2~4 张分步动作记忆宫格 */}
                        {currentThumbs.length === 1 && (
                            <button
                                type="button"
                                aria-label="查看大图"
                                onClick={() => viewThumb(0)}
                                className="w-52 h-36 short:w-36 short:h-24 rounded-2xl overflow-hidden p-1 bg-white cursor-zoom-in"
                                style={{ border: '1px solid var(--lf-rule-strong)', boxShadow: 'var(--lf-card-shadow)' }}
                            >
                                <TokenImg value={currentThumbs[0]} alt={current.name} className="w-full h-full object-cover rounded-xl" />
                            </button>
                        )}
                        {currentThumbs.length >= 2 && (
                            <div className="grid grid-cols-2 gap-2 w-full max-w-[300px]">
                                {currentThumbs.map((ref, ti) => (
                                    <button
                                        type="button"
                                        key={`${ref}-${ti}`}
                                        aria-label={`查看大图，步骤 ${ti + 1}`}
                                        onClick={() => viewThumb(ti)}
                                        className="relative h-24 short:h-16 rounded-xl overflow-hidden p-0.5 bg-white cursor-zoom-in"
                                        style={{ border: '1px solid var(--lf-rule-strong)' }}
                                    >
                                        <TokenImg value={ref} alt={`${current.name} 步骤${ti + 1}`} className="w-full h-full object-cover rounded-[10px]" />
                                        <span className="absolute top-1 left-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-black/50 text-white tabular-nums">
                                            步骤 {ti + 1}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        )}

                        {/* 横屏把读秒圆环移到卡片右上角，有分解图时也不用滚动就能看到 */}
                        <div
                            className="relative w-28 h-28 short:absolute short:right-5 short:top-4 short:w-20 short:h-20 rounded-full flex flex-col items-center justify-center bg-white"
                            style={{
                                border: '2px solid var(--lf-rule)',
                                boxShadow: 'var(--lf-card-shadow)',
                            }}
                        >
                            <div
                                aria-hidden
                                className="absolute inset-0 rounded-full pointer-events-none"
                                style={{
                                    background: `conic-gradient(var(--lf-chip-active-bg) ${progressPct}%, transparent ${progressPct}%)`,
                                    WebkitMask: 'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4px))',
                                    mask: 'radial-gradient(farthest-side, transparent calc(100% - 5px), #000 calc(100% - 4px))',
                                }}
                            />
                            <span className="text-3xl short:text-2xl font-bold tabular-nums tracking-tight" style={{ color: 'var(--lf-crimson)' }}>
                                {formatSecondsClock(secondsLeft)}
                            </span>
                            <span className="text-[11px] mt-0.5 tabular-nums" style={{ color: 'var(--lf-muted)' }}>
                                本组 {current.durationSec}s
                            </span>
                        </div>

                        <div className="w-full max-w-[240px] lf-harlequin-track">
                            <div className="lf-harlequin-fill" style={{ width: `${progressPct}%` }} />
                        </div>

                        {current.cue && (
                            <p
                                className="text-xs leading-relaxed max-w-[290px] px-3.5 py-2 rounded-2xl"
                                style={{ background: 'var(--lf-card-alt)', color: 'var(--lf-muted)' }}
                            >
                                <FourPointStar size={7} color="var(--lf-chip-active-bg)" className="inline mr-1 -mt-0.5" />
                                {current.cue}
                            </p>
                        )}

                        <div className="text-xs" style={{ color: 'var(--lf-muted)' }}>
                            {nextMove
                                ? `下一组：${nextMove.name}（${nextMove.durationSec}s）`
                                : '已是最后一组动作'}
                        </div>
                    </>
                )}
            </div>

            {/* 底部控制栏 */}
            <div className="space-y-2 shrink-0 pt-2 short:flex short:gap-2 short:space-y-0">
                {!finished && (
                    <div className="grid grid-cols-3 gap-2 short:flex-1">
                        <button
                            type="button"
                            disabled={index === 0}
                            onClick={() => jumpTo(index - 1)}
                            className="py-2.5 text-xs font-semibold lf-btn-brass bg-white/85 disabled:opacity-35"
                        >
                            ‹ 上一组
                        </button>
                        <button
                            type="button"
                            onClick={() => setRunning(r => !r)}
                            className="py-2.5 text-xs font-bold lf-btn-primary"
                        >
                            {running ? '暂停读秒' : '继续读秒'}
                        </button>
                        <button
                            type="button"
                            disabled={index + 1 >= moves.length}
                            onClick={() => jumpTo(index + 1)}
                            className="py-2.5 text-xs font-semibold lf-btn-brass bg-white/85 disabled:opacity-35"
                        >
                            下一组 ›
                        </button>
                    </div>
                )}

                <button
                    type="button"
                    onClick={handleFinishCheckIn}
                    className={`w-full py-3 short:flex-1 text-xs font-bold ${finished ? 'lf-btn-primary' : 'lf-btn-brass bg-white/90'}`}
                >
                    {finished ? '✦ 记入今日锻炼并退出' : '提前完成并记入打卡 ✓'}
                </button>
            </div>
            {viewer}
        </div>
    );
};

export default RoutineIntervalPlayer;
