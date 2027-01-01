import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { loadChatInputPreferences, panelOrder, savePanelOrder, type ActionPanel } from '../../utils/chatInputPreferences';
import { CHAT_ACTIONS } from '../../utils/chatActions';
import { trackEvent } from '../../utils/analytics';
import './chatActionPages.css';

const PAGE_SIZE = 8;
const actionAt = (target: EventTarget | null) => target instanceof Element
    ? target.closest<HTMLElement>('[data-chat-action]')?.dataset.chatAction : undefined;
type Press = { id: string; pointer: number; x: number; y: number; moved?: boolean; touch: boolean };
type Props = {
    panel: ActionPanel; tiles: React.ReactElement[]; group?: React.ReactNode; dark: boolean;
    page: number; setPage: (n: number) => void; preview: boolean; htmlSettings: () => void;
};

export default function ChatActionPages({ panel, tiles, group, dark, page, setPage, preview, htmlSettings }: Props) {
    const groupGrid = React.isValidElement<{ children?: React.ReactNode }>(group) ? group : null;
    const buttons = groupGrid ? React.Children.toArray(groupGrid.props.children).filter(React.isValidElement) : tiles;
    const byId = new Map<string, React.ReactElement>();
    for (const button of buttons) {
        const id = (button.props as Record<string, string>)['data-chat-action'];
        if (id) byId.set(id, button);
    }
    const [saved, setSaved] = useState(() => preview ? undefined : loadChatInputPreferences().actionOrders?.[panel]);
    const [draft, setDraft] = useState<string[]>();
    const [selected, select] = useState('');
    const [failed, setFailed] = useState(false);
    const [drag, setDrag] = useState<{x: number; y: number; over?: string}>();
    const grid = useRef<HTMLDivElement>(null);
    const press = useRef<Press>();
    const timer = useRef<ReturnType<typeof setTimeout>>();
    const edge = useRef<ReturnType<typeof setTimeout>>();
    const suppressClick = useRef(false);
    const editing = !!draft;
    const available = [...byId.keys()];
    const order = panelOrder(available, draft ?? saved);
    const count = Math.max(1, Math.ceil(order.length / PAGE_SIZE));
    const current = Math.min(page, count - 1);
    useEffect(() => { if (!group && page !== current) setPage(current); }, [group, page, current, setPage]);

    const clear = () => {
        clearTimeout(timer.current);
        clearTimeout(edge.current);
        edge.current = undefined;
        press.current = undefined;
    };
    useEffect(() => {
        const cancel = () => { clear(); setDrag(undefined); };
        const surface = grid.current;
        // A drag that started before edit mode still has the original pan-y policy.
        const keepDrag = (event: TouchEvent) => {
            if (surface?.dataset.rearranging && press.current?.id && event.cancelable) event.preventDefault();
        };
        surface?.addEventListener('touchmove', keepDrag, { passive: false });
        window.addEventListener('blur', cancel);
        return () => { clear(); surface?.removeEventListener('touchmove', keepDrag); window.removeEventListener('blur', cancel); };
    }, []);
    const close = () => { clear(); setDrag(undefined); setDraft(undefined); setFailed(false); select(''); };
    useLocalBackHandler(() => { close(); return true; }, 46, editing);
    const finish = () => {
        if (order.join() !== panelOrder(available, saved).join()) {
            if (!savePanelOrder(panel, order)) {
                setFailed(true);
                trackEvent('保存加号排序失败');
                return;
            }
            setSaved(order);
            trackEvent('保存加号排序');
        }
        close();
    };
    const swap = (from: string, to: string) => {
        const a = order.indexOf(from), b = order.indexOf(to);
        if (a < 0 || b < 0 || a === b) return;
        const next = order.slice();
        [next[a], next[b]] = [next[b], next[a]];
        setDraft(next);
        setFailed(false);
        select('');
    };
    const begin = (id: string) => {
        setDraft(order);
        select(id);
        trackEvent('整理聊天加号');
    };
    const down = (e: React.PointerEvent<HTMLDivElement>) => {
        if (e.button !== 0 || e.isPrimary === false) return;
        clear();
        suppressClick.current = false;
        const id = actionAt(e.target);
        if (!id && (e.target as Element).closest('button')) return;
        const p = press.current = { id: id || '', pointer: e.pointerId, x: e.clientX, y: e.clientY, touch: e.pointerType === 'touch' };
        if (!id || preview || editing) return;
        timer.current = setTimeout(() => {
            suppressClick.current = true;
            begin(id);
            grid.current?.setPointerCapture?.(p.pointer);
        }, 480);
    };
    const hit = (x: number, y: number) => {
        const el = document.elementFromPoint(x, y);
        return grid.current?.contains(el) ? actionAt(el) : undefined;
    };
    const move = (e: React.PointerEvent<HTMLDivElement>) => {
        const p = press.current;
        if (!p || p.pointer !== e.pointerId) return;
        const x = e.clientX, y = e.clientY;
        if (!p.moved && Math.hypot(x - p.x, y - p.y) < 10) return;
        clearTimeout(timer.current);
        p.moved = suppressClick.current = true;
        if (!editing || !p.id) return;
        grid.current?.setPointerCapture?.(p.pointer);
        select(p.id);
        setDrag({ x, y, over: hit(x, y) });
        const rect = e.currentTarget.getBoundingClientRect();
        const step = x < rect.left + 28 ? -1 : x > rect.right - 28 ? 1 : 0;
        if (!step || current + step < 0 || current + step >= count) {
            clearTimeout(edge.current);
            edge.current = undefined;
        } else if (!edge.current) {
            edge.current = setTimeout(() => { setPage(current + step); edge.current = undefined; }, 420);
        }
    };
    const up = (e: React.PointerEvent<HTMLDivElement>) => {
        const p = press.current;
        if (!p || p.pointer !== e.pointerId) return;
        clear();
        setDrag(undefined);
        if (editing && p.id && p.moved) {
            const target = hit(e.clientX, e.clientY);
            if (target) swap(p.id, target);
        } else if (p.touch && p.moved) {
            const dx = e.clientX - p.x;
            if (Math.abs(dx) > Math.max(40, Math.abs(e.clientY - p.y)))
                setPage(Math.max(0, Math.min(count - 1, current + (dx < 0 ? 1 : -1))));
        }
    };
    const click = (e: React.MouseEvent) => {
        const id = actionAt(e.target);
        if (!id || (!editing && !suppressClick.current)) return;
        e.stopPropagation();
        e.preventDefault();
        if (editing && !suppressClick.current) {
            if (selected && selected !== id) swap(selected, id);
            else select(selected === id ? '' : id);
        }
        suppressClick.current = false;
    };
    const arranged = order.map(id => {
        const button = byId.get(id)!;
        if (!editing) return button;
        return React.cloneElement(button, {
            disabled: false, 'aria-pressed': selected === id,
            'data-drop': drag?.over === id || undefined, onClick: undefined, onContextMenu: undefined,
        });
    });
    const name = CHAT_ACTIONS[selected as keyof typeof CHAT_ACTIONS];
    return <div ref={grid} className="overflow-y-auto no-scrollbar" data-rearranging={editing || undefined}
        style={{ touchAction: 'pan-y', WebkitTouchCallout: 'none', userSelect: 'none' }}
        onPointerDownCapture={down} onPointerMove={move} onPointerUp={up}
        onPointerLeave={e => { if (e.pointerType === 'mouse' && !drag) clear(); }}
        onPointerCancel={() => { clear(); setDrag(undefined); }}
        onContextMenuCapture={e => {
            if (actionAt(e.target) && (editing || press.current?.touch || suppressClick.current)) { e.preventDefault(); e.stopPropagation(); }
        }}
        onKeyDownCapture={e => {
            if (editing && e.key === 'Escape') close();
            const id = actionAt(e.target);
            if (id && !editing && !preview && e.key === 'F2') { e.preventDefault(); begin(id); }
        }}
        onClickCapture={click}>
        {group ? (groupGrid && byId.size > 0 && byId.size === buttons.length ? React.cloneElement(groupGrid, {}, arranged) : group) : <>
            {Array.from({length: count}, (_, i) => (
                <div key={i} role="group" aria-label={`聊天功能第 ${i + 1} 页`} className={`sully-chat-action-page p-6 grid grid-cols-4 grid-rows-[repeat(2,96px)] gap-x-4 gap-y-8 ${current === i ? '' : 'hidden'}`}>
                    {arranged.slice(i * PAGE_SIZE, (i + 1) * PAGE_SIZE)}
                </div>
            ))}
            {!editing && <div className="flex items-center justify-center gap-3 pb-3 -mt-2">
                {Array.from({length: count}, (_, i) => (
                    <button key={i} type="button" aria-label={`第 ${i + 1} 页`} aria-current={current === i ? 'page' : undefined} data-active={current === i ? 'true' : 'false'} onClick={() => setPage(i)}
                        className={`sully-chat-page-dot w-2 h-2 rounded-full transition-all ${current === i ? (dark ? 'bg-slate-200 w-5' : 'bg-slate-500 w-5') : (dark ? 'bg-slate-600' : 'bg-slate-300')}`}><i aria-hidden className="-mx-1.5 -mb-3 -mt-4 block h-9" /></button>
                ))}
            </div>}
        </>}
        {editing && <div className="chat-order-controls">
            <div role="status">{failed ? '保存失败，请重试' : selected ? '已选「' + name + '」，点另一项交换或直接拖动' : '拖动排序，或依次点两项交换位置'}</div>
            <div>
                <button type="button" onClick={close}>取消</button>
                {selected === 'html' && <button type="button" onClick={() => { close(); htmlSettings(); }}>HTML 设置</button>}
                {count > 1 && Array.from({length: count}, (_, i) => <button type="button" key={i} aria-label={'第 ' + (i + 1) + ' 页'} aria-current={current === i ? 'page' : undefined} onClick={() => setPage(i)}>{i + 1}</button>)}
                <button type="button" onClick={finish}>完成</button>
            </div>
        </div>}
        {drag && createPortal(<div className="chat-order-ghost" style={{ left: drag.x, top: drag.y }}>{name}</div>, document.body)}
    </div>;
}
