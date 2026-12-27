import React, { useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import Switch from '../os/Switch';
import { readLocationPin, refreshChatLocation, subscribeLocationPin, type UserLocationSnapshot } from '../../utils/userLocation';

const preferenceKey = 'chat_location_pin_visible';
const subscribers = new Set<() => void>();
function subscribe(listener: () => void) {
    subscribers.add(listener);
    return () => { subscribers.delete(listener); };
}
function useVisible() {
    return useSyncExternalStore(subscribe, () => localStorage.getItem(preferenceKey) !== 'off');
}
export function LocationPinPreference() {
    const visible = useVisible();
    return <label className="flex items-center justify-between py-2 sully-chat-dialog-item">聊天定位大头针<Switch size="sm" className="sully-chat-dialog-switch" checked={visible} onChange={next => {
        localStorage.setItem(preferenceKey, next ? 'on' : 'off');
        subscribers.forEach(listener => listener());
    }} /></label>;
}
export function ChatLocationPin({charId}: {charId: string}) {
    const state = useSyncExternalStore(subscribeLocationPin, () => readLocationPin(charId));
    const visible = useVisible();
    const [open,setOpen] = useState(false);
    const [busy,setBusy] = useState(false);
    const [manual,setManual] = useState<UserLocationSnapshot | null>();
    if (!state) return null;
    const snapshot = manual === undefined ? state.snapshot : manual;
    const pending = busy || snapshot === undefined;
    const label = pending ? '定位中' : snapshot && snapshot.kind !== 'unavailable' ? '当前定位：' + Array.from(snapshot.location).slice(0,3).join('') : '定位未知';
    return <>{visible && <button type="button" onClick={() => setOpen(true)} className="before:absolute before:-top-2 before:-bottom-3 before:inset-x-0 before:content-[''] absolute right-0 top-full whitespace-nowrap text-[10px] text-slate-500"><span className={pending ? 'motion-safe:animate-pulse' : ''}>📍</span>{label}</button>}
    {open && createPortal(<div data-chat-dialog="location" className="fixed inset-0 z-[9999] grid place-items-center bg-black/40 p-5 sully-chat-dialog-backdrop" onClick={() => setOpen(false)}><div role="dialog" aria-label="当前定位" data-chat-dialog="location" className="w-full max-w-xs space-y-3 rounded-2xl bg-white p-5 text-sm text-slate-800 sully-chat-dialog" onClick={e => e.stopPropagation()}>
        <strong className="sully-chat-dialog-title">当前定位</strong><p className="sully-chat-dialog-desc">{pending ? '正在定位…' : snapshot?.description || '本轮未取得位置。'}</p>
        {snapshot?.kind === 'place' && snapshot.attribution && <small className="sully-chat-dialog-note">Geoapify · © OpenStreetMap contributors</small>}
        <LocationPinPreference />
        <button className="relative before:absolute before:-inset-2 before:content-[''] sully-chat-dialog-action" disabled={busy} onClick={async () => { setBusy(true); try { setManual(await refreshChatLocation(charId) ?? null); } catch { setManual(null); } finally { setBusy(false); } }}>重新获取定位</button>
        {manual && manual.kind !== 'unavailable' && <p className="sully-chat-dialog-note">下轮回复将使用本次位置。</p>}
        <button className="block w-full py-2 sully-chat-dialog-close" onClick={() => setOpen(false)}>关闭</button>
    </div></div>, document.body)}</>;
}
