import React, { useCallback, useEffect, useRef, useState } from 'react';
import { eighthSeconds, phrases } from '../../../experiments/silent-night/score';

const MUTED_STORAGE_KEY = 'sullyos_christmas_2026_muted';

// D major / B natural minor winter modal pitches (Hz)
// Voice A: warm low felt-register (hearth & candle)
const VOICE_A_NOTES = [293.66, 329.63, 369.99, 440.0, 392.0, 246.94]; // D4, E4, F#4, A4, G4, B3
// Voice B: crystalline high celesta register (snow & window frost) — independent voice, never forced unison
const VOICE_B_NOTES = [587.33, 659.25, 739.99, 880.0, 987.77]; // D5, E5, F#5, A5, B5

// One soft bass note per 6/8 bar of the existing Silent Night score, relative to D3.
const BASS = [0, 0, 7, 0, 5, 0, 5, 0, 7, 0, 7, 0];

export interface ChristmasSoundscapeController {
    muted: boolean;
    toggleMute: () => void;
    musicPlaying: boolean;
    toggleMusic: () => void;
    unlock: () => void;
    triggerFrostBrush: (intensity?: number) => void;
    triggerKeepsakeGlow: (index?: number) => void;
    triggerCandleTurbulence: () => void;
    triggerCandleHarmony: () => void;
    triggerPrayerEcho: () => void;
}

export function useChristmasSoundscape(active: boolean): ChristmasSoundscapeController {
    const [muted, setMuted] = useState<boolean>(() => {
        try {
            return localStorage.getItem(MUTED_STORAGE_KEY) === '1';
        } catch {
            return false;
        }
    });

    const ctxRef = useRef<AudioContext | null>(null);
    const masterRef = useRef<GainNode | null>(null);
    const [musicPlaying, setMusicPlaying] = useState(false);
    const songRef = useRef<OscillatorNode[] | null>(null);
    const mutedRef = useRef(muted);
    mutedRef.current = muted;
    const lastBrushAtRef = useRef(0);
    const lastTurbAtRef = useRef(0);
    const stepRef = useRef(0);

    const ensureContext = useCallback((): AudioContext | null => {
        if (mutedRef.current || typeof window === 'undefined') return null;
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return null;
        if (!ctxRef.current) {
            try {
                const ctx = new AudioCtx();
                const master = ctx.createGain();
                master.gain.value = 0.24;
                master.connect(ctx.destination);
                ctxRef.current = ctx;
                masterRef.current = master;
            } catch {
                return null;
            }
        }
        if (ctxRef.current.state === 'suspended') {
            ctxRef.current.resume().catch(() => {});
        }
        return ctxRef.current;
    }, []);

    const unlock = useCallback(() => {
        ensureContext();
    }, [ensureContext]);

    const playFeltNote = useCallback((freq: number, gainPeak: number, durationSec: number, voice: 'warm' | 'glass', delaySec = 0, song?: OscillatorNode[]) => {
        const ctx = ctxRef.current;
        const master = masterRef.current;
        // Scheduling on the audio clock also works during the first tap's asynchronous resume.
        if (!ctx || !master || mutedRef.current || ctx.state === 'closed' || (!song && ctx.state !== 'running')) return;

        const now = ctx.currentTime + delaySec;
        const osc = ctx.createOscillator();
        const overtone = ctx.createOscillator();
        const filter = ctx.createBiquadFilter();
        const env = ctx.createGain();
        const overtoneGain = ctx.createGain();

        if (voice === 'warm') {
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(freq, now);
            overtone.type = 'sine';
            overtone.frequency.setValueAtTime(freq * 2, now);
            overtoneGain.gain.setValueAtTime(0.14, now);
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(760, now);
        } else {
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, now);
            overtone.type = 'sine';
            overtone.frequency.setValueAtTime(freq * 2.003, now);
            overtoneGain.gain.setValueAtTime(0.18, now);
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(2200, now);
        }

        env.gain.setValueAtTime(0.0001, now);
        env.gain.linearRampToValueAtTime(gainPeak, now + 0.045);
        env.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

        osc.connect(filter);
        overtone.connect(overtoneGain);
        overtoneGain.connect(filter);
        filter.connect(env);
        env.connect(master);

        osc.start(now);
        overtone.start(now);
        osc.stop(now + durationSec + 0.06);
        overtone.stop(now + durationSec + 0.06);
        song?.push(osc, overtone);
    }, []);

    // Ambient generative two-voice winter vigil loop
    useEffect(() => {
        if (!active || muted || musicPlaying) return;
        const timer = window.setInterval(() => {
            const ctx = ctxRef.current;
            if (!ctx || ctx.state !== 'running' || mutedRef.current) return;
            const step = stepRef.current++;
            // Voice A plays gently on even phrases
            if (step % 2 === 0) {
                const noteA = VOICE_A_NOTES[(step / 2) % VOICE_A_NOTES.length];
                playFeltNote(noteA, 0.14, 3.1, 'warm', 0);
            } else {
                // Voice B answers independently after a slight breath offset
                const noteB = VOICE_B_NOTES[((step - 1) / 2) % VOICE_B_NOTES.length];
                playFeltNote(noteB, 0.085, 2.6, 'glass', 0.28);
            }
        }, 2900);
        return () => window.clearInterval(timer);
    }, [active, muted, musicPlaying, playFeltNote]);

    const stopMusic = useCallback(() => {
        const song = songRef.current;
        if (!song) return;
        songRef.current = null;
        for (const osc of song) osc.stop();
        setMusicPlaying(false);
    }, []);

    const closeAudio = useCallback(() => {
        songRef.current = null;
        ctxRef.current?.close().catch(() => {});
        ctxRef.current = null;
        masterRef.current = null;
    }, []);

    useEffect(() => closeAudio, [closeAudio]);
    useEffect(() => {
        if (!active) stopMusic();
    }, [active, stopMusic]);

    const toggleMute = useCallback(() => {
        const next = !mutedRef.current;
        mutedRef.current = next;
        setMuted(next);
        try {
            localStorage.setItem(MUTED_STORAGE_KEY, next ? '1' : '0');
        } catch {
            /* ignore */
        }
        if (next) {
            stopMusic();
            closeAudio();
        } else {
            ensureContext();
        }
    }, [closeAudio, ensureContext, stopMusic]);

    const toggleMusic = useCallback(() => {
        if (songRef.current) return stopMusic();
        if (!active) return;
        if (mutedRef.current) toggleMute();
        const ctx = ensureContext();
        if (!ctx || ctx.state === 'closed') return;

        // A single pass, scheduled ahead so an idle screen or slow frame cannot break the tune.
        const song: OscillatorNode[] = [];
        const start = ctx.currentTime + 0.05;
        BASS.forEach((step, bar) => {
            playFeltNote(146.83 * 2 ** (step / 12), 0.115, 2.8, 'warm',
                start + bar * 6 * eighthSeconds - ctx.currentTime, song);
        });
        let at = start;
        for (const [step, beats] of phrases.flat()) {
            const length = beats * eighthSeconds;
            playFeltNote(293.66 * 2 ** (step / 12), beats >= 2 ? 0.19 : 0.155,
                length + 1.15, 'glass', at - ctx.currentTime, song);
            at += length;
        }
        songRef.current = song;
        setMusicPlaying(true);
        song[song.length - 1].onended = () => {
            if (songRef.current !== song) return;
            songRef.current = null;
            setMusicPlaying(false);
        };
    }, [active, ensureContext, playFeltNote, stopMusic, toggleMute]);

    const triggerFrostBrush = useCallback((intensity = 0.6) => {
        const perfNow = performance.now();
        if (perfNow - lastBrushAtRef.current < 58) return;
        lastBrushAtRef.current = perfNow;

        const ctx = ensureContext();
        const master = masterRef.current;
        if (!ctx || !master || mutedRef.current || ctx.state !== 'running') return;

        const duration = 0.065;
        const sampleCount = Math.floor(ctx.sampleRate * duration);
        const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
        const data = buffer.getChannelData(0);
        for (let i = 0; i < sampleCount; i++) {
            data[i] = (Math.random() * 2 - 1) * (1 - i / sampleCount);
        }

        const src = ctx.createBufferSource();
        src.buffer = buffer;
        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 2200 + Math.random() * 750;
        bp.Q.value = 2.4;

        const gain = ctx.createGain();
        const peak = Math.min(0.055, Math.max(0.015, intensity * 0.045));
        gain.gain.setValueAtTime(peak, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);

        src.connect(bp);
        bp.connect(gain);
        gain.connect(master);
        src.start();
    }, [ensureContext]);

    const triggerKeepsakeGlow = useCallback((index = 0) => {
        ensureContext();
        const base = [369.99, 440.0, 493.88][index % 3];
        playFeltNote(base, 0.16, 1.8, 'warm', 0);
        playFeltNote(base * 1.5, 0.09, 2.1, 'glass', 0.12);
    }, [ensureContext, playFeltNote]);

    const triggerCandleTurbulence = useCallback(() => {
        const perfNow = performance.now();
        if (perfNow - lastTurbAtRef.current < 360) return;
        lastTurbAtRef.current = perfNow;
        ensureContext();
        // Slight unsettled close second interval
        playFeltNote(293.66, 0.08, 0.55, 'warm', 0);
        playFeltNote(311.13, 0.06, 0.5, 'warm', 0.05);
    }, [ensureContext, playFeltNote]);

    const triggerCandleHarmony = useCallback(() => {
        ensureContext();
        // Open spacious D5th + 9th warm settlement — two distinct steady voices
        playFeltNote(293.66, 0.18, 3.2, 'warm', 0);
        playFeltNote(440.0, 0.15, 3.2, 'warm', 0.14);
        playFeltNote(659.25, 0.11, 3.4, 'glass', 0.3);
    }, [ensureContext, playFeltNote]);

    const triggerPrayerEcho = useCallback(() => {
        ensureContext();
        playFeltNote(587.33, 0.12, 2.4, 'glass', 0);
        playFeltNote(739.99, 0.11, 2.6, 'glass', 0.22);
        playFeltNote(880.0, 0.1, 3.0, 'glass', 0.46);
    }, [ensureContext, playFeltNote]);

    return {
        muted,
        toggleMute,
        musicPlaying,
        toggleMusic,
        unlock,
        triggerFrostBrush,
        triggerKeepsakeGlow,
        triggerCandleTurbulence,
        triggerCandleHarmony,
        triggerPrayerEcho,
    };
}

export const ChristmasSoundToggle: React.FC<{
    muted: boolean;
    onToggle: () => void;
}> = ({ muted, onToggle }) => (
    <button
        type="button"
        className="xmas-vigil__icon-btn"
        onClick={onToggle}
        aria-label={muted ? '开启冬夜声景' : '静音冬夜声景'}
        title={muted ? '开启冬夜声景' : '静音冬夜声景'}
    >
        {muted ? (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5L6 9H3v6h3l5 4V5z" />
                <line x1="22" y1="9" x2="16" y2="15" />
                <line x1="16" y1="9" x2="22" y2="15" />
            </svg>
        ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M11 5L6 9H3v6h3l5 4V5z" />
                <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                <path d="M18.8 5.8a9 9 0 0 1 0 12.4" />
            </svg>
        )}
    </button>
);
