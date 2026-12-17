import React, {useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Sparkle, X} from '@phosphor-icons/react';
import type {CharacterProfile} from '../../types';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {loadPetRuntime, type QuickLookSummary} from '../../utils/desktopPet/runtime';
import {lookSaveMessage,saveVectorPet} from '../../utils/desktopPet/saveLook';
import OverflowRow from '../os/OverflowRow';

const STYLE_ORDER = ['甜美', '学院', '日常', '帅气', '幻想', '节日'];
const COLLECTIONS = new Map([['新款', 'atelier'], ['男装', 'menswear']]);
const BODY_OPTIONS = [['01', '01 修长'], ['02', '02 小巧'], ['original', '原始素体']] as const;
const EMPTY_LOOKS: QuickLookSummary[] = [];
const MAX_PREVIEWS = 24;

export const PetOutfitDrawer: React.FC<{
    open: boolean;
    char: CharacterProfile | undefined;
    onClose: () => void;
    onApplied: (lookName: string, hasThumbnail: boolean) => void;
    onError: (msg: string) => void;
}> = ({open, char, onClose, onApplied, onError}) => {
    const [catalog, setCatalog] = useState<{studio: QuickLookSummary[]; original: QuickLookSummary[]}>();
    const [style, setStyle] = useState<string>('全部');
    const [keepFace, setKeepFace] = useState(true);
    const [chosenBody, setChosenBody] = useState<QuickLookSummary['body']>();
    const [applying, setApplying] = useState('');
    const grid = useRef<HTMLDivElement>(null);

    const base = char?.chibiStudio?.vectorPet?.project ?? null;
    // Works saved before the body picker used the one-piece body implicitly.
    const existingBody = (base?.figure as {body?: string} | undefined)?.body ?? (base ? 'original' : undefined);
    const hasOriginal = existingBody === 'original' || !!(base?.bodySlots as {original?: unknown} | undefined)?.original;
    const body = chosenBody ?? (existingBody === 'original' || existingBody === '02' ? existingBody : '01');
    const looks = (body === 'original' ? catalog?.original : catalog?.studio) ?? EMPTY_LOOKS;

    useEffect(() => {
        setChosenBody(undefined);
        if (!open) {
            setCatalog(undefined);
            return;
        }
        setStyle('全部');
        setKeepFace(true);
        let live = true;
        void loadPetRuntime()
            // Both catalogs share one pending wardrobe load. 01 and 02 share clothes.
            .then(rt => Promise.all([rt.listQuickVectorLooks(true), hasOriginal ? rt.listQuickVectorLooks(true, 'original') : EMPTY_LOOKS]))
            .then(([studio, original]) => {
                if (live) setCatalog({studio, original});
            })
            .catch(() => {
                if (live) onError('穿搭目录载入失败，请稍后重试');
            });
        return () => {
            live = false;
        };
    }, [open, char?.id, hasOriginal]);

    useLocalBackHandler(
        () => {
            if (!applying) onClose();
            return true;
        },
        76,
        open,
    );

    const filters = useMemo(() => {
        const styles = new Set(looks.map(item => item.style));
        const collections = [...COLLECTIONS].filter(([, key]) => looks.some(item => item.collection === key));
        return ['全部', ...collections.map(([label]) => label), ...Array.from(new Set([...STYLE_ORDER, ...styles])).filter(label => styles.has(label))];
    }, [looks]);
    const visibleLooks = useMemo(() => {
        if (style === '全部') return looks;
        const collection = COLLECTIONS.get(style);
        return looks.filter(item => collection ? item.collection === collection : item.style === style);
    }, [looks, style]);

    // Reuse the loaded wardrobe while the drawer is open. Build one visible
    // thumbnail per frame and drop queued cards as soon as they scroll away.
    const options = useMemo(() => ({body, seed: char?.id, resetFace: !keepFace || !base}), [body, char?.id, keepFace, base]);
    // Share completed and in-flight previews across filters only. A different
    // character, saved project, body, face choice or visit starts a fresh cache.
    const previews = useMemo(() => new Map<QuickLookSummary, Promise<string>>(), [open, options]);
    useLayoutEffect(() => {
        grid.current?.querySelectorAll('img').forEach(image => image.removeAttribute('src'));
    }, [previews]);
    useLayoutEffect(() => {
        const root = grid.current;
        if (!open || !root || !visibleLooks.length || !char) return;
        root.scrollTop = 0;
        let stopped = false;
        let running = false;
        let frame: number | undefined;
        const pending = new Set<HTMLImageElement>();
        const next = async () => {
            if (running || stopped) return;
            running = true;
            while (!stopped && pending.size) {
                const image = pending.values().next().value!;
                pending.delete(image);
                const item = visibleLooks[Number(image.dataset.index)];
                const cached = previews.get(item);
                let preview = cached;
                try {
                    preview ??= item.preview?.(base, options);
                    if (!preview) continue;
                    previews.delete(item);
                    previews.set(item, preview);
                    if (previews.size > MAX_PREVIEWS) previews.delete(previews.keys().next().value!);
                    const src = await preview;
                    if (!stopped && src) image.src = src;
                } catch {
                    // Allow another attempt after a transient asset failure.
                    if (previews.get(item) === preview) previews.delete(item);
                }
                if (!cached && !stopped) {
                    frame = requestAnimationFrame(() => { running = false; void next(); });
                    return;
                }
            }
            running = false;
        };
        const observer = new IntersectionObserver(entries => {
            for (const entry of entries) {
                const image = entry.target as HTMLImageElement;
                if (entry.isIntersecting && !image.hasAttribute('src')) pending.add(image);
                else pending.delete(image);
            }
            void next();
        }, {root, rootMargin: '70px 0px'});
        root.querySelectorAll('img').forEach(image => observer.observe(image));
        return () => {
            stopped = true;
            observer.disconnect();
            pending.clear();
            if (frame !== undefined) cancelAnimationFrame(frame);
        };
    }, [open, visibleLooks, base, options, previews]);

    if (!open || !char) return null;

    const wear = async (lookName?: string) => {
        if (applying) return;
        const label = lookName || '随机灵感穿搭';
        setApplying(label);
        try {
            const rt = await loadPetRuntime();
            const nextProject = await rt.seedQuickVectorProject(lookName, base, options, looks);
            const slot = await saveVectorPet(char.id, nextProject);
            onApplied(label, !!slot.img);
            onClose();
        } catch (error) {
            onError(lookSaveMessage(error));
        } finally {
            setApplying('');
        }
    };

    return (
        <div
            className="pet-sheet-backdrop"
            role="presentation"
            onClick={e => {
                if (e.target === e.currentTarget && !applying) onClose();
            }}
        >
            <div role="dialog" aria-modal="true" aria-label={`为${char.name}挑选穿搭`} className="pet-sheet pet-fitting-room">
                <header className="pet-sheet-head">
                    <div>
                        <h2>{char.name}的试衣间</h2>
                    </div>
                    <button type="button" className="pet-icon-btn" disabled={!!applying} onClick={onClose} aria-label="关闭试衣橱窗">
                        <X size={18} weight="bold"/>
                    </button>
                </header>

                <div className="pet-outfit-controls">
                    <div className="pet-pills">
                        {BODY_OPTIONS.filter(([b]) => b !== 'original' || hasOriginal).map(([b, label]) => (
                            <button type="button" key={b} aria-pressed={body === b} disabled={!!applying} style={{paddingInline: 'min(11px, 2.5vw)'}} onClick={() => {
                                if ((b === 'original') !== (body === 'original')) setStyle('全部');
                                setChosenBody(b);
                            }}>
                                {label}
                            </button>
                        ))}
                        <button type="button" className="pet-shuffle" disabled={!!applying} onClick={() => void wear(undefined)}>
                            <Sparkle size={14} weight="fill"/> {applying === '随机灵感穿搭' ? '搭配中…' : '随机抽一套'}
                        </button>
                    </div>
                    {base && (
                        <label className="pet-setting compact">
                            <span>保留当前发型与五官</span>
                            <input
                                type="checkbox"
                                className="pet-switch"
                                checked={keepFace}
                                onChange={e => setKeepFace(e.target.checked)}
                            />
                        </label>
                    )}
                </div>

                <OverflowRow className="pet-chip-rail" wrapperClassName="shrink-0" role="tablist" aria-label="穿搭风格筛选">
                    {filters.map(tag => (
                        <button
                            type="button"
                            key={tag}
                            role="tab"
                            aria-selected={style === tag}
                            aria-pressed={style === tag}
                            onClick={() => setStyle(tag)}
                        >
                            {tag}
                        </button>
                    ))}
                </OverflowRow>

                <div className="pet-outfit-grid" ref={grid}>
                    {visibleLooks.map((item, index) => (
                        <button
                            type="button"
                            key={item.name}
                            className="pet-outfit-card"
                            aria-label={'换上' + item.name}
                            disabled={!!applying}
                            onClick={() => void wear(item.name)}
                        >
                            <img alt="" data-index={index} draggable={false}/>
                            <strong>{applying === item.name ? '换装中…' : item.name}</strong>
                        </button>
                    ))}
                </div>
            </div>
        </div>
    );
};
