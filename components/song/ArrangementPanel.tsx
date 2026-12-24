/**
 * ArrangementPanel.tsx — Professional DAW-inspired arrangement editor.
 * Dark theme with interactive piano-roll editor, mixer controls, and transport bar.
 */

import React, { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { SongSheet, SongArrangement, ChordInfo, SongLine, MelodyNote } from '../../types';
import { generateArrangement, getChordAlternatives, getAllRoots, getScaleTones } from '../../utils/chordEngine';
import { getPlayer, PlaybackState } from '../../utils/audioEngine';
import { SECTION_LABELS } from '../../utils/songPrompts';
import { useConfirmDialog } from '../../hooks/useConfirmDialog';
import BackButton from '../os/BackButton';

interface ArrangementPanelProps {
    song: SongSheet;
    onUpdateArrangement: (arrangement: SongArrangement) => void;
    onRequestAIArrange?: () => Promise<void>;
    isAILoading?: boolean;
    onClose: () => void;
}

// --- MIDI helpers ---
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function midiToName(midi: number): string {
    const name = NOTE_NAMES[midi % 12];
    const octave = Math.floor(midi / 12) - 1;
    return `${name}${octave}`;
}

// --- Section pitch ranges (match chordEngine) ---
function sectionRange(section: string): [number, number] {
    switch (section) {
        case 'chorus': return [64, 79];
        case 'bridge': return [62, 81];
        case 'intro': case 'outro': return [57, 72];
        default: return [60, 76];
    }
}

// --- Section accent colors for dark theme ---
interface SectionAccent { border: string; text: string; glow: string; solid: string; hex: string }
const SECTION_ACCENTS: Record<string, SectionAccent> = {
    'intro':      { border: 'border-l-purple-400',  text: 'text-purple-300',  glow: 'shadow-purple-500/20',  solid: 'bg-purple-400',  hex: '#c084fc' },
    'verse':      { border: 'border-l-blue-400',    text: 'text-blue-300',    glow: 'shadow-blue-500/20',    solid: 'bg-blue-400',    hex: '#93c5fd' },
    'pre-chorus': { border: 'border-l-cyan-400',    text: 'text-cyan-300',    glow: 'shadow-cyan-500/20',    solid: 'bg-cyan-400',    hex: '#67e8f9' },
    'chorus':     { border: 'border-l-rose-400',    text: 'text-rose-300',    glow: 'shadow-rose-500/20',    solid: 'bg-rose-400',    hex: '#fda4af' },
    'bridge':     { border: 'border-l-amber-400',   text: 'text-amber-300',   glow: 'shadow-amber-500/20',   solid: 'bg-amber-400',   hex: '#fcd34d' },
    'outro':      { border: 'border-l-slate-400',   text: 'text-slate-300',   glow: 'shadow-slate-500/20',   solid: 'bg-slate-400',   hex: '#cbd5e1' },
    'free':       { border: 'border-l-emerald-400', text: 'text-emerald-300', glow: 'shadow-emerald-500/20', solid: 'bg-emerald-400', hex: '#6ee7b7' },
};

const INSTRUMENTS: { key: keyof SongArrangement['instruments']; label: string; color: string; activeColor: string }[] = [
    { key: 'melody', label: '旋律', color: 'bg-emerald-400', activeColor: 'text-emerald-400' },
    { key: 'piano',  label: '钢琴', color: 'bg-cyan-400',    activeColor: 'text-cyan-400' },
    { key: 'bass',   label: '贝斯', color: 'bg-amber-400',   activeColor: 'text-amber-400' },
    { key: 'drums',  label: '鼓',   color: 'bg-rose-400',    activeColor: 'text-rose-400' },
];

const DRUM_PATTERNS: { key: SongArrangement['drumPattern']; label: string }[] = [
    { key: 'basic', label: '基础' },
    { key: 'upbeat', label: '轻快' },
    { key: 'halftime', label: '半速' },
    { key: 'shuffle', label: '摇摆' },
];

function formatBeats(beats: number, bpm: number): string {
    const totalSeconds = Math.round((beats / bpm) * 60);
    return `${Math.floor(totalSeconds / 60)}:${(totalSeconds % 60).toString().padStart(2, '0')}`;
}

// --- Mini Piano Roll (read-only thumbnail) ---
const MiniPianoRoll: React.FC<{ notes: MelodyNote[]; color: string }> = ({ notes, color }) => {
    const minMidi = Math.min(...notes.map(n => n.midi));
    const maxMidi = Math.max(...notes.map(n => n.midi));
    const range = Math.max(maxMidi - minMidi, 1);
    const totalBeats = notes.reduce((sum, n) => sum + n.duration, 0);

    let beatOffset = 0;
    return (
        <svg className="w-full h-full" viewBox={`0 0 ${totalBeats * 20} ${range * 4 + 8}`} preserveAspectRatio="none">
            {Array.from({ length: Math.ceil(totalBeats) }, (_, i) => (
                <line key={`g${i}`} x1={i * 20} y1={0} x2={i * 20} y2={range * 4 + 8} stroke="#334155" strokeWidth={0.5} />
            ))}
            {notes.map((note, i) => {
                const x = beatOffset * 20;
                const y = (maxMidi - note.midi) * 4 + 2;
                const w = Math.max(note.duration * 20 - 1.5, 2);
                beatOffset += note.duration;
                return <rect key={i} x={x + 0.75} y={y} width={w} height={3.5} rx={1} fill={color} />;
            })}
        </svg>
    );
};

// --- Interactive Piano Roll Editor ---
// Step-sequencer style: 8 columns (eighth notes), rows = scale pitches
const STEPS = 8;
const STEP_DURATION = 0.5; // each step = half a beat

interface PianoRollEditorProps {
    melody: MelodyNote[];
    sectionName: string;
    rootNote: string;
    scale: 'major' | 'minor';
    cellColor: string;
    onChange: (newMelody: MelodyNote[]) => void;
    onClose: () => void;
}

// Convert MelodyNote[] to a grid: grid[step] = midi | null
function melodyToGrid(notes: MelodyNote[]): (number | null)[] {
    const grid: (number | null)[] = new Array(STEPS).fill(null);
    let beatPos = 0;
    for (const note of notes) {
        // How many steps does this note span?
        const noteSteps = Math.max(1, Math.round(note.duration / STEP_DURATION));
        const startStep = Math.round(beatPos / STEP_DURATION);
        for (let s = 0; s < noteSteps && startStep + s < STEPS; s++) {
            grid[startStep + s] = note.midi;
        }
        beatPos += note.duration;
    }
    return grid;
}

// Convert grid back to MelodyNote[]
function gridToMelody(grid: (number | null)[]): MelodyNote[] {
    const notes: MelodyNote[] = [];
    let i = 0;
    while (i < grid.length) {
        if (grid[i] !== null) {
            const midi = grid[i]!;
            let duration = STEP_DURATION;
            let j = i + 1;
            // Merge consecutive same-pitch steps
            while (j < grid.length && grid[j] === midi) {
                duration += STEP_DURATION;
                j++;
            }
            notes.push({ midi, duration, vowel: 0 });
            i = j;
        } else {
            i++;
        }
    }
    return notes;
}

const PianoRollEditor: React.FC<PianoRollEditorProps> = ({ melody, sectionName, rootNote, scale, cellColor, onChange, onClose }) => {
    const [lowMidi, highMidi] = sectionRange(sectionName);
    const pitches = useMemo(() => {
        const tones = getScaleTones(rootNote, scale, lowMidi, highMidi);
        return [...tones].reverse(); // high to low for display
    }, [rootNote, scale, lowMidi, highMidi]);

    const [grid, setGrid] = useState<(number | null)[]>(() => melodyToGrid(melody));

    const handleCellTap = useCallback((step: number, midi: number) => {
        setGrid(prev => {
            const next = [...prev];
            if (next[step] === midi) {
                // Toggle off
                next[step] = null;
            } else {
                // Set this pitch (monophonic — one note per step)
                next[step] = midi;
            }
            return next;
        });
    }, []);

    const handleSave = useCallback(() => {
        const newMelody = gridToMelody(grid);
        onChange(newMelody);
        onClose();
    }, [grid, onChange, onClose]);

    const handleClear = useCallback(() => {
        setGrid(new Array(STEPS).fill(null));
    }, []);

    // 32px 高，加上标题栏上下各 6px 的留白，点按范围 44px，不伸到下面的音符格
    const headerButton = "relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] h-8 px-3.5 rounded text-xs font-bold active:scale-95 transition-all";

    return (
        <div className="bg-slate-900 border border-slate-700 rounded-lg mx-2 mb-2 overflow-hidden">
            {/* Editor header */}
            <div className="flex items-center justify-between px-3 py-1.5 bg-slate-800 border-b border-slate-700">
                <span className="text-xs font-bold text-slate-300">旋律编辑</span>
                <div className="flex gap-3">
                    <button onClick={handleClear} className={`${headerButton} bg-slate-700 text-slate-200`}>清空</button>
                    <button onClick={onClose} className={`${headerButton} bg-slate-700 text-slate-200`}>取消</button>
                    <button onClick={handleSave} className={`${headerButton} bg-cyan-700 text-white`}>保存</button>
                </div>
            </div>

            {/* Beat markers */}
            <div className="flex pl-10">
                {Array.from({ length: STEPS }, (_, s) => (
                    <div key={s} className={`flex-1 text-center text-[11px] leading-5 border-r border-slate-800 text-slate-400 ${s % 2 === 0 ? 'font-bold' : ''}`}>
                        {s % 2 === 0 ? s / 2 + 1 : '.'}
                    </div>
                ))}
            </div>

            {/* Grid */}
            <div className="max-h-60 short:max-h-40 overflow-y-auto no-scrollbar">
                {pitches.map((midi) => {
                    const name = midiToName(midi);
                    const isC = midi % 12 === 0;
                    const isRoot = NOTE_NAMES[midi % 12] === rootNote;
                    return (
                        <div key={midi} className={`flex items-stretch ${isC ? 'border-t border-slate-600' : ''}`}>
                            {/* Pitch label */}
                            <div className={`w-10 shrink-0 flex items-center justify-end pr-1.5 text-[11px] tabular-nums ${
                                isRoot ? 'text-cyan-400 font-bold' : isC ? 'text-slate-300' : 'text-slate-400'
                            }`}>
                                {name}
                            </div>
                            {/* Step cells */}
                            {Array.from({ length: STEPS }, (_, s) => {
                                const filled = grid[s] === midi;
                                return (
                                    <button
                                        key={s}
                                        onClick={() => handleCellTap(s, midi)}
                                        aria-label={`${name} 第 ${s + 1} 格`}
                                        aria-pressed={filled}
                                        className={`flex-1 h-7 border-r border-b transition-all ${
                                            s % 2 === 0 ? 'border-r-slate-700/50 border-b-slate-800/50' : 'border-r-slate-800/30 border-b-slate-800/30'
                                        } ${filled ? `${cellColor} opacity-90` : ''}`}
                                    />
                                );
                            })}
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

const ArrangementPanel: React.FC<ArrangementPanelProps> = ({ song, onUpdateArrangement, onRequestAIArrange, isAILoading, onClose }) => {
    const [arrangement, setArrangement] = useState<SongArrangement | null>(song.arrangement || null);
    const [playbackState, setPlaybackState] = useState<PlaybackState>({ isPlaying: false, currentSection: 0, currentLine: 0, progress: 0 });
    const [editingChord, setEditingChord] = useState<{ sectionIdx: number; chordIdx: number } | null>(null);
    const [editingMelody, setEditingMelody] = useState<{ sectionIdx: number; lineIdx: number } | null>(null);
    const { requestConfirm, confirmDialog } = useConfirmDialog({ portal: true });
    const player = useRef(getPlayer());
    const activeLineRef = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (playbackState.isPlaying && activeLineRef.current) {
            activeLineRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
        }
    }, [playbackState.currentSection, playbackState.currentLine, playbackState.isPlaying]);

    useEffect(() => {
        return () => { player.current.stop(); };
    }, []);

    useEffect(() => {
        if (song.arrangement) setArrangement(song.arrangement);
    }, [song.arrangement]);

    const applyArrangement = useCallback((next: SongArrangement) => {
        setArrangement(next);
        onUpdateArrangement(next);
    }, [onUpdateArrangement]);

    const handleGenerate = useCallback(() => {
        if (song.lines.length === 0) return;
        applyArrangement(generateArrangement(song.lines, song.genre, song.mood, song.key, song.bpm));
    }, [song, applyArrangement]);

    useEffect(() => {
        if (!arrangement && song.lines.length > 0) handleGenerate();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    // 编曲数据里没有记录是否手改过，整份替换前一律先问
    const confirmReplace = async (replace: () => void) => {
        const confirmed = await requestConfirm({
            title: '重新生成编曲？',
            message: '当前编曲将被替换，手动修改的内容会被覆盖。',
            confirmText: '重新生成',
            variant: 'warning',
        });
        if (!confirmed) return;
        setEditingChord(null);
        setEditingMelody(null);
        replace();
    };

    const handlePlayStop = useCallback(() => {
        if (!arrangement) return;
        if (player.current.isPlaying) {
            player.current.stop();
            setPlaybackState({ isPlaying: false, currentSection: 0, currentLine: 0, progress: 0 });
        } else {
            player.current.play(arrangement, setPlaybackState);
        }
    }, [arrangement]);

    const toggleInstrument = (key: keyof SongArrangement['instruments']) => {
        if (!arrangement) return;
        applyArrangement({ ...arrangement, instruments: { ...arrangement.instruments, [key]: !arrangement.instruments[key] } });
    };

    const changeBpm = (delta: number) => {
        if (!arrangement) return;
        applyArrangement({ ...arrangement, bpm: Math.max(40, Math.min(200, arrangement.bpm + delta)) });
    };

    const cycleDrumPattern = () => {
        if (!arrangement) return;
        const idx = DRUM_PATTERNS.findIndex(p => p.key === arrangement.drumPattern);
        applyArrangement({ ...arrangement, drumPattern: DRUM_PATTERNS[(idx + 1) % DRUM_PATTERNS.length].key });
    };

    const replaceChord = (sectionIdx: number, chordIdx: number, newChord: ChordInfo) => {
        if (!arrangement) return;
        const sections = arrangement.sections.map((sec, si) =>
            si === sectionIdx ? { ...sec, chords: sec.chords.map((c, ci) => ci === chordIdx ? newChord : c) } : sec);
        applyArrangement({ ...arrangement, sections });
        setEditingChord(null);
    };

    // Update melody for a specific line
    const updateMelody = (sectionIdx: number, lineIdx: number, newMelody: MelodyNote[]) => {
        if (!arrangement) return;
        const sections = arrangement.sections.map((sec, si) => {
            if (si !== sectionIdx) return sec;
            const melodies = [...(sec.melodies || [])];
            melodies[lineIdx] = newMelody;
            return { ...sec, melodies };
        });
        applyArrangement({ ...arrangement, sections });
    };

    // Build flat line list
    const flatLines = useMemo(() => {
        const result: { line: SongLine; sectionIdx: number; lineIdx: number; chord: ChordInfo | null; melody: MelodyNote[] | null; sectionName: string; isFirstInSection: boolean; measureNumber: number }[] = [];
        if (!arrangement) return result;

        const sectionLines: Record<string, SongLine[]> = {};
        for (const line of song.lines) {
            if (!sectionLines[line.section]) sectionLines[line.section] = [];
            sectionLines[line.section].push(line);
        }

        let measure = 1;
        for (let si = 0; si < arrangement.sections.length; si++) {
            const sec = arrangement.sections[si];
            const secLines = sectionLines[sec.section] || [];
            for (let li = 0; li < secLines.length; li++) {
                result.push({
                    line: secLines[li],
                    sectionIdx: si,
                    lineIdx: li,
                    chord: sec.chords[li] || null,
                    melody: sec.melodies?.[li] || null,
                    sectionName: sec.section,
                    isFirstInSection: li === 0,
                    measureNumber: measure,
                });
                measure++;
            }
        }
        return result;
    }, [arrangement, song.lines]);

    const totalBeats = flatLines.length * 4;
    const { isPlaying, progress } = playbackState;

    return (
        <div className="h-full w-full bg-slate-950 flex flex-col font-mono selection:bg-cyan-500/30">
            {/* 横过来的手机上顶栏和走带栏并成一行，把高度让给编曲 */}
            <div className="sully-side-bleed shrink-0 bg-slate-900 border-b border-slate-800 short:flex" data-statusbar-tone="light" style={{ paddingTop: 'var(--chrome-top)' }}>
                {/* ═══ Header Bar ═══ */}
                <div className="h-11 min-w-0 flex items-center gap-2 px-3 text-slate-300 short:flex-1">
                    <BackButton onClick={onClose} />
                    <span className="shrink-0 text-xs font-bold">编曲</span>
                    <span className="flex-1 min-w-0 truncate text-[11px] text-slate-400">{song.title}</span>
                    {arrangement && (<>
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-cyan-400 border border-slate-700">
                            {arrangement.rootNote}{arrangement.scale === 'minor' ? 'm' : ''}
                        </span>
                        <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-slate-800 text-slate-300 border border-slate-700">
                            4/4
                        </span>
                    </>)}
                </div>

                {/* ═══ Transport Bar ═══ */}
                {arrangement && song.lines.length > 0 && (
                    <div className="flex items-center gap-3 px-3 pb-2 short:flex-1 short:pb-0">
                        <div className="flex items-baseline gap-1 tabular-nums">
                            <span className={`text-sm font-bold ${isPlaying ? 'text-cyan-400' : 'text-slate-300'}`}>
                                {formatBeats(isPlaying ? progress * totalBeats : 0, arrangement.bpm)}
                            </span>
                            <span className="text-[11px] text-slate-400">/ {formatBeats(totalBeats, arrangement.bpm)}</span>
                        </div>

                        <div className="flex-1 h-1.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700/50">
                            <div
                                className="h-full rounded-full transition-all duration-100 bg-gradient-to-r from-cyan-500 to-cyan-400"
                                style={{ width: isPlaying ? `${progress * 100}%` : 0 }}
                            />
                        </div>

                        <div className="h-8 flex items-stretch rounded border border-slate-700 bg-slate-800 text-xs font-bold">
                            <button onClick={() => changeBpm(-5)} aria-label="降低速度" className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] w-9 text-slate-300 active:scale-95">-</button>
                            <span className="px-2 flex items-center gap-1 border-x border-slate-700 text-amber-400 tabular-nums">
                                {arrangement.bpm}
                                <span className="text-[10px] font-normal text-slate-400">BPM</span>
                            </span>
                            <button onClick={() => changeBpm(5)} aria-label="提高速度" className="relative before:absolute before:-inset-y-1.5 before:inset-x-0 before:content-[''] w-9 text-slate-300 active:scale-95">+</button>
                        </div>
                    </div>
                )}
            </div>

            {song.lines.length === 0 && (
                <div className="flex-1 flex flex-col items-center justify-center px-6 pb-16 text-center text-slate-400">
                    <p className="text-sm font-bold">暂无编曲</p>
                    <p className="text-xs mt-2">请先写歌词，编曲会自动生成。</p>
                </div>
            )}

            {arrangement && song.lines.length > 0 && (<>
                {/* ═══ Mixer Strip ═══ */}
                <div className="sully-side-bleed shrink-0 bg-slate-900/60 border-b border-slate-800 px-3 py-2 flex flex-col gap-2 short:flex-row short:gap-3 short:py-1.5">
                    <div className="grid grid-cols-4 gap-2 short:flex-1">
                        {INSTRUMENTS.map(inst => {
                            // 旧编曲没有旋律开关这一项，按打开算
                            const active = arrangement.instruments[inst.key] ?? inst.key === 'melody';
                            return (
                                <button
                                    key={inst.key}
                                    onClick={() => toggleInstrument(inst.key)}
                                    aria-pressed={active}
                                    className={`h-9 flex items-center justify-center gap-1.5 rounded border text-xs font-bold transition-all active:scale-95 ${
                                        active
                                            ? `bg-slate-800/80 border-slate-600 ${inst.activeColor}`
                                            : 'bg-slate-900 border-slate-800 text-slate-400'
                                    }`}
                                >
                                    <span className={`w-1.5 h-1.5 rounded-full ${active ? inst.color : 'bg-slate-600'}`} />
                                    {inst.label}
                                </button>
                            );
                        })}
                    </div>
                    <div className="flex items-center justify-between gap-3">
                        <button
                            onClick={cycleDrumPattern}
                            className="h-9 px-3 flex items-center gap-2 rounded border border-slate-700 bg-slate-800/50 text-xs text-slate-400 active:scale-95 transition-all"
                        >
                            鼓型
                            <span className="font-bold text-amber-400">{DRUM_PATTERNS.find(p => p.key === arrangement.drumPattern)?.label}</span>
                        </button>
                        <span className="text-[11px] text-slate-400">{arrangement.sections.length} 段 / {flatLines.length} 小节</span>
                    </div>
                </div>

                {/* ═══ Main Arrangement View ═══ */}
                <div className="flex-1 min-h-0 overflow-y-auto no-scrollbar pb-4">
                    {flatLines.map(item => {
                        const isActive = isPlaying && playbackState.currentSection === item.sectionIdx && playbackState.currentLine === item.lineIdx;
                        const accent = SECTION_ACCENTS[item.sectionName] || SECTION_ACCENTS.free;
                        const isEditingThisChord = editingChord?.sectionIdx === item.sectionIdx && editingChord?.chordIdx === item.lineIdx;
                        const isEditingThisMelody = editingMelody?.sectionIdx === item.sectionIdx && editingMelody?.lineIdx === item.lineIdx;

                        return (
                            <div key={item.line.id}>
                                {/* Section header */}
                                {item.isFirstInSection && (
                                    <div className="flex items-center gap-2 px-3 pt-4 pb-1.5 short:pt-2.5">
                                        <div className={`w-1 h-3 rounded-full ${accent.solid}`} />
                                        <span className={`text-[11px] font-bold ${accent.text}`}>
                                            {SECTION_LABELS[item.sectionName]?.label || item.sectionName}
                                        </span>
                                        <div className="flex-1 border-t border-slate-800/80" />
                                        <span className="text-[11px] text-slate-400">
                                            {arrangement.sections[item.sectionIdx].chords.length} 个和弦
                                        </span>
                                    </div>
                                )}

                                {/* Track line */}
                                <div
                                    ref={isActive ? activeLineRef : null}
                                    className={`mx-2 mb-0.5 rounded-md border-l-2 transition-all ${accent.border} ${
                                        isActive ? `bg-slate-800/80 shadow-lg ${accent.glow}` : 'bg-slate-900/40'
                                    }`}
                                >
                                    <div className="flex items-stretch min-h-[40px]">
                                        {/* Measure number */}
                                        <div className={`w-8 shrink-0 flex items-center justify-center text-[11px] tabular-nums ${isActive ? 'text-slate-200' : 'text-slate-400'}`}>
                                            {item.measureNumber}
                                        </div>

                                        {/* Chord (tap to open picker)：按钮占满整格，点按范围就是格子 */}
                                        <div className="w-14 shrink-0 flex">
                                            {item.chord && (
                                                <button
                                                    className="flex-1 flex items-center justify-center"
                                                    aria-label={`更换和弦 ${item.chord.display}`}
                                                    aria-expanded={isEditingThisChord}
                                                    onClick={() => {
                                                        setEditingMelody(null);
                                                        setEditingChord(isEditingThisChord ? null : { sectionIdx: item.sectionIdx, chordIdx: item.lineIdx });
                                                    }}
                                                >
                                                    <span className={`text-xs font-bold px-1 py-0.5 rounded border transition-all ${
                                                        isActive || isEditingThisChord
                                                            ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/30'
                                                            : 'text-cyan-400 border-transparent'
                                                    }`}>
                                                        {item.chord.display}
                                                    </span>
                                                </button>
                                            )}
                                        </div>

                                        {/* Mini piano roll (tap to open editor) */}
                                        <button
                                            className="w-20 shrink-0 px-0.5 flex items-center"
                                            aria-label="编辑旋律"
                                            aria-expanded={isEditingThisMelody}
                                            onClick={() => {
                                                setEditingChord(null);
                                                setEditingMelody(isEditingThisMelody ? null : { sectionIdx: item.sectionIdx, lineIdx: item.lineIdx });
                                            }}
                                        >
                                            <div className={`w-full h-6 rounded-sm bg-slate-800/60 overflow-hidden border flex items-center justify-center transition-all ${
                                                isEditingThisMelody ? 'border-emerald-500/60' : 'border-slate-700/50'
                                            }`}>
                                                {item.melody && item.melody.length > 0
                                                    ? <MiniPianoRoll notes={item.melody} color={isActive ? accent.hex : `${accent.hex}80`} />
                                                    : <span className="text-xs text-slate-400">编辑</span>}
                                            </div>
                                        </button>

                                        {/* Lyric */}
                                        <div className="flex-1 flex items-center px-2 min-w-0">
                                            <p className={`text-xs leading-relaxed font-sans truncate ${
                                                isActive ? 'text-white font-medium' : 'text-slate-300'
                                            }`}>
                                                {item.line.content}
                                            </p>
                                        </div>
                                    </div>

                                    {/* Chord picker：一行一个根音，横屏一行两个 */}
                                    {isEditingThisChord && item.chord && (
                                        <div className="mx-2 pb-2">
                                            <div className="p-2 bg-slate-800 rounded-md border border-slate-700 max-h-60 short:max-h-40 overflow-y-auto no-scrollbar grid grid-cols-6 short:grid-cols-12 gap-1.5">
                                                {getAllRoots().flatMap(root => getChordAlternatives(root).filter(alt => alt.quality !== 'sus2')).map(alt => (
                                                    <button
                                                        key={alt.display}
                                                        onClick={() => replaceChord(item.sectionIdx, item.lineIdx, alt)}
                                                        className={`h-9 rounded text-xs font-bold transition-all ${
                                                            alt.display === item.chord?.display
                                                                ? 'bg-cyan-500 text-slate-950'
                                                                : 'bg-slate-700/50 text-slate-200'
                                                        }`}
                                                    >
                                                        {alt.display}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>

                                {/* Piano Roll Editor (expanded below the track line) */}
                                {isEditingThisMelody && (
                                    <PianoRollEditor
                                        melody={item.melody || []}
                                        sectionName={item.sectionName}
                                        rootNote={arrangement.rootNote}
                                        scale={arrangement.scale}
                                        cellColor={accent.solid}
                                        onChange={(newMelody) => updateMelody(item.sectionIdx, item.lineIdx, newMelody)}
                                        onClose={() => setEditingMelody(null)}
                                    />
                                )}
                            </div>
                        );
                    })}
                </div>

                {/* ═══ Bottom Action Bar ═══ */}
                <div className="sully-side-bleed shrink-0 bg-slate-900 border-t border-slate-800 pb-safe">
                    <div className="flex gap-2 px-3 py-2 short:py-1.5 [&>button]:flex-1 [&>button]:h-10 [&>button]:rounded [&>button]:border [&>button]:text-xs [&>button]:font-bold">
                        {onRequestAIArrange && (
                            <button
                                onClick={() => void confirmReplace(onRequestAIArrange)}
                                disabled={isAILoading}
                                className="bg-gradient-to-r from-violet-600 to-blue-600 text-white border-violet-500/30 active:scale-95 transition-transform disabled:opacity-50"
                            >
                                {isAILoading ? '正在编曲…' : 'AI 编曲'}
                            </button>
                        )}
                        <button
                            onClick={() => void confirmReplace(handleGenerate)}
                            className="bg-slate-800 text-slate-200 border-slate-700 active:scale-95 transition-all"
                        >
                            重新生成
                        </button>
                        <button
                            onClick={handlePlayStop}
                            className={`active:scale-95 transition-all ${
                                isPlaying
                                    ? 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40'
                                    : 'bg-cyan-700 text-white border-cyan-500/50'
                            }`}
                        >
                            {isPlaying ? '停止' : '播放'}
                        </button>
                    </div>
                </div>
            </>)}
            {confirmDialog}
        </div>
    );
};

export default ArrangementPanel;
