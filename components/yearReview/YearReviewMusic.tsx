import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { MusicNotes } from '@phosphor-icons/react';
import { attachAudioMirrorFallback } from '../../utils/assetUrl';

const TRACKS = [
    'bgm/新年总结/01_0_A Letter by the Winter Hearth.mp3',
    'bgm/新年总结/02_0_A Letter by the Winter Hearth.mp3',
] as const;
export const YEAR_REVIEW_MUTED_KEY = 'year_review_bgm_muted_v1';
const Music = createContext<{ muted: boolean; toggle: () => void } | null>(null);

function getMuted() {
    try { return localStorage.getItem(YEAR_REVIEW_MUTED_KEY) === '1'; }
    catch (error) {
        console.warn('[年度报告] 读取配乐静音设置失败', error);
        return false;
    }
}

/** 只在进入年度报告时选一次。选人、合影、翻页与回看共享播放器，开场提醒和聊天卡片不挂载。 */
export function YearReviewMusic({ children }: { children: React.ReactNode }) {
    const [track] = useState(() => TRACKS[Math.floor(Math.random() * TRACKS.length)]);
    const [muted, setMuted] = useState(getMuted);
    const player = useRef<{ audio: HTMLAudioElement; detach: () => void } | null>(null);

    useEffect(() => {
        if (muted || typeof Audio === 'undefined') return;
        let closed = false;
        let fade: number | undefined;

        function cancelRetry() {
            document.removeEventListener('click', play);
            document.removeEventListener('keydown', play);
        }
        function pause() {
            cancelRetry();
            window.clearInterval(fade);
            const audio = player.current?.audio;
            if (!audio) return;
            audio.pause();
            audio.volume = 0;
        }
        function fadeIn() {
            const audio = player.current?.audio;
            if (!audio || closed || document.hidden || audio.paused) return;
            cancelRetry();
            window.clearInterval(fade);
            let step = 0;
            fade = window.setInterval(() => {
                audio.volume = 0.32 * (++step / 14);
                if (step >= 14) window.clearInterval(fade);
            }, 80);
        }
        async function play() {
            cancelRetry();
            if (closed || document.hidden) return;
            try {
                if (!player.current) {
                    const audio = new Audio();
                    audio.volume = 0;
                    audio.loop = true;
                    player.current = { audio, detach: attachAudioMirrorFallback(audio, encodeURI(track)) };
                }
                const { audio } = player.current;
                audio.addEventListener('playing', fadeIn);
                audio.addEventListener('error', onMirrorChange);
                if (audio.paused) await audio.play();
            } catch (error) {
                const name = (error as { name?: string } | null)?.name;
                if (closed || document.hidden || name === 'AbortError') return;
                if (name === 'NotAllowedError') {
                    // 浏览器要求用户手势，下一次点击或按键时重试，两个监听一起撤销。
                    document.addEventListener('click', play);
                    document.addEventListener('keydown', play);
                } else {
                    console.warn('[年度报告] 配乐播放失败', error);
                }
            }
        }
        // 镜像工具先处理 error。部分浏览器会在派发 error 前先暂停，换源后需主动续播。
        function onMirrorChange() {
            const audio = player.current?.audio;
            if (!audio) return;
            if (audio.error) console.warn('[年度报告] 配乐镜像均不可用', audio.error);
            else if (audio.paused) void play();
        }
        const visibility = () => document.hidden ? pause() : play();
        document.addEventListener('visibilitychange', visibility);
        window.addEventListener('pagehide', pause);
        window.addEventListener('pageshow', play);
        play();
        return () => {
            closed = true;
            document.removeEventListener('visibilitychange', visibility);
            window.removeEventListener('pagehide', pause);
            window.removeEventListener('pageshow', play);
            player.current?.audio.removeEventListener('playing', fadeIn);
            player.current?.audio.removeEventListener('error', onMirrorChange);
            pause();
        };
    }, [track, muted]);

    useEffect(() => () => {
        if (!player.current) return;
        const { audio, detach } = player.current;
        player.current = null;
        detach();
        audio.removeAttribute('src');
        audio.load();
    }, []);

    const toggle = () => {
        setMuted(!muted);
        try { localStorage.setItem(YEAR_REVIEW_MUTED_KEY, muted ? '0' : '1'); }
        catch (error) { console.warn('[年度报告] 保存配乐静音设置失败', error); }
    };
    return <Music.Provider value={{ muted, toggle }}>{children}</Music.Provider>;
}

export function YearReviewMusicButton() {
    const music = useContext(Music);
    if (!music) return null;
    return <button type="button" aria-label={music.muted ? '开启年度报告配乐' : '关闭年度报告配乐'}
        onClick={music.toggle} className="grid h-11 w-11 shrink-0 place-items-center rounded-full text-slate-600 active:bg-black/5">
        <span className="relative" aria-hidden="true">
            <MusicNotes size={20} weight="fill" className={music.muted ? 'opacity-50' : undefined} />
            {music.muted && <span className="absolute inset-x-[-2px] top-1/2 h-0.5 -translate-y-1/2 rotate-45 rounded-full bg-current" />}
        </span>
    </button>;
}
