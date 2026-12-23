import { useCallback, useEffect, useRef } from 'react';
import { attachAudioMirrorFallback } from '../../../../utils/assetUrl';
import type { Stage } from '../../../../utils/christmas2026/fifthBook';
import type { Phase } from './Finale';

export type FifthBGMGroup = 'hearth' | 'gaming' | 'fireworks';

// 仓库相对路径，经 attachAudioMirrorFallback 走多 CDN 镜像兜底（见 utils/assetUrl.ts）。
// hearth (01/02): 进场等待加载时随机抽定一首，进咖啡馆写信/读信/画窗切回同一首；
// gaming: 进入第一家已生成的店后暂停 hearth 并开始播放，逛完夜市五家店期间保持；
// 黑屏及复明倒数静默；fireworks (03): 00:00 放烟花时播放。
export const FIFTH_BGM_GROUPS: Record<FifthBGMGroup, readonly string[]> = {
    hearth: [
        'bgm/圣诞节/01Silent Hearth on Holy Eve.mp3',
        'bgm/圣诞节/02_Silent Hearth on Holy Eve.mp3',
    ],
    gaming: [
        'bgm/圣诞节/gaming1_0_暖冬夜市漫步.mp3',
    ],
    fireworks: [
        'bgm/圣诞节/03_Silent Eve, Two Lanterns.mp3',
    ],
};

const TARGET_VOLUME = 0.32;
const FADE_MS = 1100;

export type FifthAudioTrack = Pick<HTMLAudioElement, 'currentTime' | 'pause' | 'volume'>;

export type FifthBGMContext = {
    active: boolean;
    stage?: Stage;
    phase?: Phase;
    inMarketPlay?: boolean;
    inReplayMarket?: boolean;
};

// Keep one module-wide owner so a backgrounded FifthSession and a chat replay
// instance can never play overlapping tracks.
let activeFifthBGMTrack: FifthAudioTrack | null = null;

export const encodeAssetPath = (path: string): string => encodeURI(path);

export const stopFifthBGMTrack = (audio: FifthAudioTrack, rewind = true): void => {
    audio.pause();
    audio.volume = 0;
    if (rewind) {
        try { audio.currentTime = 0; } catch { /* unloaded audio may not be seekable yet */ }
    }
};

export const claimFifthBGMTrack = (audio: FifthAudioTrack): void => {
    if (activeFifthBGMTrack && activeFifthBGMTrack !== audio) stopFifthBGMTrack(activeFifthBGMTrack, true);
    activeFifthBGMTrack = audio;
};

export const releaseFifthBGMTrack = (audio: FifthAudioTrack): void => {
    if (activeFifthBGMTrack === audio) activeFifthBGMTrack = null;
};

const ownsFifthBGM = (audio: FifthAudioTrack): boolean => activeFifthBGMTrack === audio;

export const prepareFifthBGMFadeIn = (audio: Pick<HTMLAudioElement, 'volume'>): void => {
    audio.volume = 0;
};

export const fifthStageToBGMGroup = ({
    active,
    stage,
    phase,
    inMarketPlay = false,
    inReplayMarket = false,
}: FifthBGMContext): FifthBGMGroup | null => {
    if (!active) return null;
    if (phase === 'black' || phase === 'return') return null;
    if (phase === 'fireworks') return 'fireworks';
    if (phase === 'draw' || phase === 'count') return 'hearth';
    if (stage === 'album') return inReplayMarket ? 'gaming' : 'hearth';
    if (stage === 'street') return inMarketPlay ? 'gaming' : 'hearth';
    return 'hearth';
};

const pickOne = <T,>(items: readonly T[]): T | undefined =>
    items.length ? items[Math.floor(Math.random() * items.length)] : undefined;

const safePlay = (audio: HTMLAudioElement): Promise<void> | undefined => {
    try {
        const result = audio.play();
        return result && typeof result.then === 'function' ? result : undefined;
    } catch {
        return undefined;
    }
};

export function useFifthBGM(
    group: FifthBGMGroup | null,
    muted: boolean,
    preload: { gaming?: boolean; fireworks?: boolean } = {},
) {
    const pickedPathsRef = useRef<Record<FifthBGMGroup, string> | null>(null);
    if (!pickedPathsRef.current) {
        pickedPathsRef.current = {
            hearth: pickOne(FIFTH_BGM_GROUPS.hearth) ?? FIFTH_BGM_GROUPS.hearth[0],
            gaming: pickOne(FIFTH_BGM_GROUPS.gaming) ?? FIFTH_BGM_GROUPS.gaming[0],
            fireworks: pickOne(FIFTH_BGM_GROUPS.fireworks) ?? FIFTH_BGM_GROUPS.fireworks[0],
        };
    }

    const audiosRef = useRef<Partial<Record<FifthBGMGroup, HTMLAudioElement>>>({});
    const cleanupRef = useRef<Array<() => void>>([]);
    const fadeTimersRef = useRef<Map<HTMLAudioElement, number>>(new Map());
    const primedRef = useRef<Set<FifthBGMGroup>>(new Set());
    const activeGroupRef = useRef<FifthBGMGroup | null>(group);
    const mutedRef = useRef(muted);
    mutedRef.current = muted;

    const clearFade = useCallback((audio: HTMLAudioElement) => {
        const timer = fadeTimersRef.current.get(audio);
        if (!timer) return;
        window.clearInterval(timer);
        fadeTimersRef.current.delete(audio);
    }, []);

    const stopImmediately = useCallback((audio: HTMLAudioElement, rewind = true) => {
        clearFade(audio);
        stopFifthBGMTrack(audio, rewind);
        releaseFifthBGMTrack(audio);
    }, [clearFade]);

    const fade = useCallback((audio: HTMLAudioElement, target: number, duration = FADE_MS) => {
        clearFade(audio);
        const steps = 14;
        const start = audio.volume;
        let step = 0;
        const timer = window.setInterval(() => {
            if (target > 0 && !ownsFifthBGM(audio)) {
                window.clearInterval(timer);
                fadeTimersRef.current.delete(audio);
                stopFifthBGMTrack(audio, true);
                return;
            }
            step += 1;
            audio.volume = Math.max(0, Math.min(1, start + (target - start) * (step / steps)));
            if (step < steps) return;
            window.clearInterval(timer);
            fadeTimersRef.current.delete(audio);
            if (target === 0) audio.pause();
        }, duration / steps);
        fadeTimersRef.current.set(audio, timer);
    }, [clearFade]);

    const ensureTrack = useCallback((key: FifthBGMGroup): HTMLAudioElement | undefined => {
        const existing = audiosRef.current[key];
        if (existing) return existing;
        if (typeof Audio === 'undefined') return undefined;
        const path = pickedPathsRef.current?.[key];
        if (!path) return undefined;
        const audio = new Audio();
        audio.loop = true;
        audio.preload = 'auto';
        audio.volume = 0;
        cleanupRef.current.push(attachAudioMirrorFallback(audio, encodeAssetPath(path)));
        try { audio.load(); } catch { /* ignore in test stubs */ }
        audiosRef.current[key] = audio;
        return audio;
    }, []);

    const playTrack = useCallback((key: FifthBGMGroup, duration = FADE_MS): (() => void) | undefined => {
        if (mutedRef.current || activeGroupRef.current !== key || document.hidden) return undefined;
        const audio = ensureTrack(key);
        if (!audio) return undefined;
        let retry: (() => void) | undefined;

        const attempt = () => {
            if (mutedRef.current || activeGroupRef.current !== key || document.hidden) return;
            claimFifthBGMTrack(audio);
            audio.muted = false;
            prepareFifthBGMFadeIn(audio);
            const promise = safePlay(audio);
            if (!promise) {
                if (activeGroupRef.current === key && !mutedRef.current && ownsFifthBGM(audio)) {
                    fade(audio, TARGET_VOLUME, duration);
                } else {
                    stopImmediately(audio, key === 'fireworks');
                }
                return;
            }
            promise.then(() => {
                if (activeGroupRef.current !== key || mutedRef.current || document.hidden || !ownsFifthBGM(audio)) {
                    stopImmediately(audio, key === 'fireworks' || activeGroupRef.current === null);
                    return;
                }
                primedRef.current.add(key);
                fade(audio, TARGET_VOLUME, duration);
            }).catch((error: { name?: string } | undefined) => {
                if (error?.name !== 'NotAllowedError') return;
                retry = () => {
                    if (activeGroupRef.current !== key || mutedRef.current || document.hidden) return;
                    claimFifthBGMTrack(audio);
                    audio.muted = false;
                    prepareFifthBGMFadeIn(audio);
                    const retryPromise = safePlay(audio);
                    retryPromise?.then(() => {
                        if (activeGroupRef.current === key && !mutedRef.current && !document.hidden && ownsFifthBGM(audio)) {
                            primedRef.current.add(key);
                            fade(audio, TARGET_VOLUME, duration);
                        } else {
                            stopImmediately(audio, key === 'fireworks' || activeGroupRef.current === null);
                        }
                    }).catch(() => undefined);
                };
                document.addEventListener('pointerdown', retry, { once: true, passive: true });
                document.addEventListener('keydown', retry, { once: true });
            });
        };

        attempt();
        return () => {
            if (!retry) return;
            document.removeEventListener('pointerdown', retry);
            document.removeEventListener('keydown', retry);
        };
    }, [ensureTrack, fade, stopImmediately]);

    const prime = useCallback((key: FifthBGMGroup) => {
        if (mutedRef.current || primedRef.current.has(key) || activeGroupRef.current === key) return;
        const audio = ensureTrack(key);
        if (!audio) return;
        audio.muted = true;
        audio.volume = 0;
        const promise = safePlay(audio);
        if (!promise) return;
        promise.then(() => {
            primedRef.current.add(key);
            if (activeGroupRef.current !== key || mutedRef.current) {
                stopFifthBGMTrack(audio, true);
                audio.muted = true;
            }
        }).catch(() => {
            if (activeGroupRef.current !== key) audio.muted = false;
        });
    }, [ensureTrack]);

    // Preload gaming / fireworks tracks only when approaching their phase while unmuted.
    useEffect(() => {
        if (muted) return;
        if (preload.gaming) ensureTrack('gaming');
        if (preload.fireworks) ensureTrack('fireworks');
    }, [preload.gaming, preload.fireworks, muted, ensureTrack]);

    // Route group changes and mute state. Entering blackout/return (null) stops immediately.
    useEffect(() => {
        const previousGroup = activeGroupRef.current;
        activeGroupRef.current = group;

        (Object.keys(audiosRef.current) as FifthBGMGroup[]).forEach(key => {
            const audio = audiosRef.current[key];
            if (!audio) return;
            if (muted || key !== group) {
                // Keep hearth position when pausing for gaming; rewind on blackout/cover or fireworks switch.
                const keepPosition = (muted && key === group && previousGroup === group)
                    || (key === 'hearth' && group === 'gaming');
                stopImmediately(audio, !keepPosition);
            }
        });

        if (!group || muted) return;
        const current = ensureTrack(group);
        if (!current) return;
        // Start fireworks (03) from the beginning whenever fireworks begins; hearth resumes where paused.
        if (previousGroup !== group && group === 'fireworks') {
            try { current.currentTime = 0; } catch { /* ignore */ }
        }
        return playTrack(group, previousGroup === group ? 450 : FADE_MS);
    }, [group, muted, ensureTrack, playTrack, stopImmediately]);

    // Pause while the browser tab is hidden and resume when returning.
    useEffect(() => {
        let cancelRetry: (() => void) | undefined;
        const onVisibility = () => {
            cancelRetry?.();
            cancelRetry = undefined;
            const currentGroup = activeGroupRef.current;
            const current = currentGroup ? audiosRef.current[currentGroup] : undefined;
            if (document.hidden) {
                if (current) stopImmediately(current, false);
                return;
            }
            if (currentGroup && !mutedRef.current) {
                cancelRetry = playTrack(currentGroup, 450);
            }
        };
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            cancelRetry?.();
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [playTrack, stopImmediately]);

    // Tear down all created audio elements on unmount.
    useEffect(() => () => {
        fadeTimersRef.current.forEach(timer => window.clearInterval(timer));
        fadeTimersRef.current.clear();
        cleanupRef.current.forEach(cleanup => cleanup());
        cleanupRef.current = [];
        Object.values(audiosRef.current).forEach(audio => {
            if (!audio) return;
            stopImmediately(audio, true);
            audio.removeAttribute('src');
            try { audio.load(); } catch { /* ignore */ }
        });
        audiosRef.current = {};
        primedRef.current.clear();
    }, [stopImmediately]);

    return { prime };
}
