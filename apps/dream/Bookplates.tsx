import React, { useEffect, useRef } from 'react';
import { CaretLeft, CaretRight } from '@phosphor-icons/react';
import type { LostDream } from '../../types';
import { LOST_DREAMS, LOST_KEYS, SERIES } from '../../utils/dreamWeave';
import { trackEvent } from '../../utils/analytics';
import loop from './bookplates/loop.svg';
import reflection from './bookplates/reflection.svg';
import rewind from './bookplates/rewind.svg';
import nested from './bookplates/nested.svg';
import crosstalk from './bookplates/crosstalk.svg';
import vanish from './bookplates/vanish.svg';
import eclipse from './bookplates/eclipse.svg';
import './bookplates.css';

const artwork: Record<LostDream, string> = { loop, reflection, rewind, nested, crosstalk, vanish, eclipse };

function Plate({ type }: { type: LostDream }) {
    return <img className="bp-print" src={artwork[type]} alt={LOST_DREAMS[type].relic} draggable={false}/>;
}

export function BookplateReward({ type, count }: { type: LostDream; count: number }) {
    return <figure className="bp-reward">
        <Plate type={type}/>
        <figcaption>{type === SERIES.lost.hidden && <small>隐藏款</small>}
            {LOST_DREAMS[type].relic}{count > 1 && <small> × {count}</small>}
        </figcaption>
    </figure>;
}

type AlbumProps = {
    collection: Partial<Record<LostDream, { count: number }>>;
    selected: LostDream | null;
    onSelect: (type: LostDream | null) => void;
};

export function BookplateAlbum({ collection, selected, onSelect }: AlbumProps) {
    const start = useRef<{ x: number; y: number } | null>(null);
    const swiped = useRef(false);
    const gallery = useRef<HTMLDivElement>(null);
    const last = useRef<LostDream | null>(null);
    const count = (type: LostDream) => collection[type]?.count || 0;
    // 全览、手势、方向键和翻页共用同一份已拾获名单，未抽到的款式不挂载。
    const owned = LOST_KEYS.filter(type => count(type) > 0);
    const index = selected ? owned.indexOf(selected) : -1;
    const step = (by: number) => {
        if (owned.length > 1) onSelect(owned[(index + by + owned.length) % owned.length]);
    };

    useEffect(() => {
        if (!selected && last.current) {
            gallery.current?.querySelector<HTMLButtonElement>(`[data-plate="${last.current}"]`)?.focus({ preventScroll: true });
        }
        last.current = selected;
    }, [selected]);

    if (selected && index >= 0) {
        const item = LOST_DREAMS[selected];
        return <div className="bp-page" onKeyDown={e => {
            if (e.key === 'ArrowLeft') step(-1);
            if (e.key === 'ArrowRight') step(1);
            if (e.key === 'Escape') onSelect(null);
        }}>
            <div className="bp-detail">
                <div className="bp-folio" aria-live="polite">
                    <div className="bp-number">{selected === SERIES.lost.hidden ? '隐藏款' : 'Nº 0' + (LOST_KEYS.indexOf(selected) + 1)}</div>
                    <button autoFocus className="bp-large" aria-label="返回全览"
                        onPointerDown={e => {
                            swiped.current = false;
                            start.current = e.isPrimary ? { x: e.clientX, y: e.clientY } : null;
                            e.currentTarget.setPointerCapture(e.pointerId);
                        }}
                        onPointerUp={e => {
                            if (!start.current) return;
                            const dx = e.clientX - start.current.x;
                            const dy = e.clientY - start.current.y;
                            start.current = null;
                            if (Math.abs(dx) > Math.max(40, Math.abs(dy))) {
                                swiped.current = true;
                                step(dx > 0 ? -1 : 1);
                            }
                        }}
                        onClick={e => {
                            if (!swiped.current || e.detail === 0) onSelect(null);
                        }}>
                        <Plate key={selected} type={selected}/>
                    </button>
                    <h2>{item.relic}</h2>
                    <p>{item.hint}</p>
                </div>
                <nav aria-label="翻看藏书票">
                    {owned.length > 1 && <button aria-label="上一张" onClick={() => step(-1)}><CaretLeft/></button>}
                    <span>{item.label}　·　已拾获 × {count(selected)}</span>
                    {owned.length > 1 && <button aria-label="下一张" onClick={() => step(1)}><CaretRight/></button>}
                </nav>
            </div>
        </div>;
    }

    return <div className="bp-page">
        <div className="bp-album">
            <header><div className="bp-number">EX LIBRIS</div><h2>夜之藏书票</h2></header>
            {owned.length ? <>
                <div className="bp-wall" ref={gallery}>
                    <div data-size={owned.length}>{owned.map(type =>
                        <button key={type} data-plate={type} aria-label={LOST_DREAMS[type].relic + '，已拾获 × ' + count(type)}
                            onClick={() => {
                                onSelect(type);
                                trackEvent('放大梦境藏书票');
                            }}>
                            <Plate type={type}/>
                        </button>
                    )}</div>
                </div>
                <footer>轻点查看大图</footer>
            </> : <div className="bp-empty">
                <svg viewBox="0 0 160 108" aria-hidden="true" fill="currentColor">
                    <path d="M89 14a35 35 0 1 0 25 51A39 39 0 0 1 89 14"/>
                    <path d="M111 18q1 13 11 14-10 1-11 14-1-13-11-14 10-1 11-14M34 51l2 6 5 2-5 2-2 6-2-6-5-2 5-2Z"/>
                    <path fill="none" stroke="currentColor" d="M40 46C-18 92 138 47 132 32q-1-5-10-3"/>
                </svg>
                <p>从旧车站的梦里醒来，<br/>带回第一张藏书票。</p>
            </div>}
        </div>
    </div>;
}
