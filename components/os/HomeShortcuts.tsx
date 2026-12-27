import React, {createContext, useContext, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {ArrowCounterClockwise, Check, MagnifyingGlass, X} from '@phosphor-icons/react';
import {Icons} from '../../constants';
import {useOS} from '../../context/OSContext';
import {useLocalBackHandler} from '../../hooks/useLocalBackHandler';
import {AppID, type AppConfig} from '../../types';
import {trackHomeShortcut} from '../../utils/homeShortcutAnalytics';
import {assignHomeShortcut, homeShortcutApps, homeShortcutById, isShortcutSkin, type ShortcutSkin} from '../../utils/homeShortcuts';
import {useDisabledApps} from '../../utils/disabledApps';
import {useModalOpenMarker} from '../../utils/modalOpenMarker';
import {matchesSearch} from '../../utils/textSearch';
import SearchField from './SearchField';
import TokenImg from './TokenImg';
import './homeShortcuts.css';

export interface HomeShortcut {
  id: AppID;
  app: AppConfig;
  replaced: boolean;
  icon: React.ReactNode;
  props: React.ButtonHTMLAttributes<HTMLButtonElement> & {'data-home-shortcut': string};
}
type ShortcutFactory = (slot: string, fallback: AppID, onOpen?: (id: AppID) => void) => HomeShortcut;
type Selection = {skin: ShortcutSkin; slot: string; app: AppConfig; fallback: AppConfig; button: HTMLButtonElement};
type Interactions = (slot: string, app: AppConfig, original: AppConfig, open: () => void) => HomeShortcut['props'];
const Shortcuts = createContext<Interactions | null>(null);
const PickerOpen = createContext(false);

export function useHomeShortcutOpen() {
  return useContext(PickerOpen);
}

export function useHomeShortcuts(): ShortcutFactory {
  const interactions = useContext(Shortcuts);
  const {theme, openApp, customIcons} = useOS();
  const disabledApps = useDisabledApps();
  return (slot, fallback, onOpen) => {
    const original = homeShortcutById.get(fallback)!;
    const saved = isShortcutSkin(theme.skin) ? theme.homeShortcuts?.[theme.skin]?.[slot] : undefined;
    // 换上来的应用停用后先退回这个位置原来的应用；原来的也停用了就不显示这个位置。
    const app = (saved && !disabledApps.has(saved) && homeShortcutById.get(saved)) || original;
    const open = () => (onOpen ?? openApp)(app.id);
    return {
      id: app.id, app, replaced: app.id !== fallback, icon: shortcutIcon(app, customIcons?.[app.id]),
      // Isolated theme previews can show the same icon without mounting a picker.
      props: {...(interactions?.(slot, app, original, open) ?? {type:'button', 'data-home-shortcut':slot, onClick:open}),
        ...(disabledApps.has(app.id) ? {hidden: true} : {})},
    };
  };
}

function shortcutIcon(app: AppConfig, custom?: string) {
  const Glyph = Icons[app.icon] || Icons.Settings;
  return custom
    ? <TokenImg value={custom} className="home-shortcut-icon" alt="" draggable={false}/>
    : <Glyph className="home-shortcut-icon"/>;
}

export function HomeShortcuts({children}: {children: React.ReactNode}) {
  const {theme, activeApp, isLocked} = useOS();
  const {skin} = theme;
  const active = !isLocked && activeApp === AppID.Launcher;
  const [menu, setMenu] = useState<Selection | null>(null);
  const held = useRef<{pointer: number; x: number; y: number; timer: number; button: HTMLButtonElement} | null>(null);
  // Pointer capture can still deliver a click on release after a long press
  // or a swipe. The next deliberate press clears this guard.
  const suppress = useRef<HTMLButtonElement | null>(null);
  function finish(cancelled: boolean) {
    const press = held.current;
    if (!press) return;
    window.clearTimeout(press.timer);
    if (cancelled) suppress.current = press.button;
    held.current = null;
  }

  useEffect(() => {
    setMenu(null);
    const cancel = () => finish(true);
    const otherPointer = (e: PointerEvent) => {
      if (held.current && held.current.pointer !== e.pointerId) cancel();
    };
    window.addEventListener('pointerdown', otherPointer, true);
    window.addEventListener('blur', cancel);
    document.addEventListener('visibilitychange', cancel);
    return () => {
      cancel();
      window.removeEventListener('pointerdown', otherPointer, true);
      window.removeEventListener('blur', cancel);
      document.removeEventListener('visibilitychange', cancel);
    };
  }, [active, skin]);

  const interactions: Interactions = (slot, app, original, open) => {
    function show(button: HTMLButtonElement) {
      finish(true);
      if (!active || menu || !button.isConnected || !isShortcutSkin(skin)) return;
      suppress.current = button;
      setMenu({skin, slot, app, fallback: original, button});
      trackHomeShortcut('打开', skin);
    }
    return {
        type: 'button',
        'data-home-shortcut': slot,
        'aria-haspopup': 'dialog',
        'aria-keyshortcuts': 'Shift+F10',
        onPointerDown(e) {
          finish(true);
          if (!active || !e.isPrimary || e.button !== 0) return;
          suppress.current = null;
          const button = e.currentTarget;
          button.setPointerCapture?.(e.pointerId);
          held.current = {
            button, pointer: e.pointerId, x: e.clientX, y: e.clientY,
            timer: window.setTimeout(() => show(button), 480),
          };
        },
        onPointerMove(e) {
          const press = held.current;
          if (press?.pointer === e.pointerId && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 9) finish(true);
        },
        onPointerUp(e) { if (held.current?.pointer === e.pointerId) finish(false); },
        onPointerCancel(e) { if (held.current?.pointer === e.pointerId) finish(true); },
        onLostPointerCapture(e) { if (held.current?.pointer === e.pointerId) finish(true); },
        onContextMenu(e) {
          e.preventDefault();
          e.stopPropagation();
          show(e.currentTarget);
        },
        onKeyDown(e) {
          if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
            e.preventDefault();
            show(e.currentTarget);
          } else if (e.key === 'Enter' || e.key === ' ') suppress.current = null;
        },
        onClick(e) {
          if (menu || !active || suppress.current === e.currentTarget) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          open();
        },
    };
  };
  return <Shortcuts.Provider value={interactions}>
    <PickerOpen.Provider value={active && !!menu && skin === menu.skin}>{children}</PickerOpen.Provider>
    {active && menu && skin === menu.skin && <ShortcutPicker selection={menu} close={() => setMenu(null)}/>}
  </Shortcuts.Provider>;
}

const aliases: Partial<Record<AppID, string>> = {
  [AppID.Chat]: '聊天 消息 私聊', [AppID.Social]: '社交 动态', [AppID.Game]: '游戏 跑团',
};

export const matchesAppSearch = (app: AppConfig, query: string) =>
  matchesSearch(`${app.name} ${app.id} ${aliases[app.id] ?? ''}`, query);

function ShortcutPicker({selection, close}: {selection: Selection; close: () => void}) {
  const {theme, updateTheme, customIcons, addToast} = useOS();
  const {skin, slot, app, fallback, button} = selection;
  const dialog = useRef<HTMLDialogElement>(null);
  const backdrop = useRef(false);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const disabledApps = useDisabledApps();
  const items = homeShortcutApps.filter(item => !disabledApps.has(item.id) && matchesAppSearch(item, query));

  useModalOpenMarker(true);
  useLocalBackHandler(() => { if (!saving) close(); return true; }, 40);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    if (modal.showModal) modal.showModal();
    else modal.setAttribute('open', '');
    return () => {
      modal.close?.();
      if (button.isConnected) button.focus({preventScroll: true});
    };
  }, [button]);

  async function choose(id: AppID) {
    if (saving) return;
    if (id === app.id) return close();
    setSaving(true);
    try {
      await updateTheme({homeShortcuts: assignHomeShortcut(theme.homeShortcuts, skin, slot, id)});
      trackHomeShortcut(id === fallback.id ? '还原' : '替换', skin);
      close();
    } catch {
      trackHomeShortcut('保存失败', skin);
      addToast('常用应用保存失败，请重试', 'error');
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="home-shortcut-sheet" role="dialog" aria-label="更换常用应用" aria-busy={saving}
    onCancel={e => { e.preventDefault(); if (!saving) close(); }}
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); if (!saving) close(); } }}
    onPointerDown={e => { backdrop.current = e.target === e.currentTarget; }}
    onClick={e => { if (!saving && backdrop.current && e.target === e.currentTarget) close(); }}>
    <header>
      <div><h2>更换常用应用</h2><p>当前位置 · {app.name}</p></div>
      <button type="button" aria-label="关闭" disabled={saving} onClick={close}><X size={20}/></button>
    </header>
    <label>
      <MagnifyingGlass size={19}/>
      <SearchField icon={false} className="flex-1 -mr-3.5" inputClassName="" placeholder="搜索应用" aria-label="搜索应用" value={query} onChange={setQuery}/>
    </label>
    <div className="home-shortcut-options" key={query.trim()}>
      {items.map(item => <button type="button" key={item.id} aria-pressed={app.id === item.id} disabled={saving}
        onClick={() => void choose(item.id)}>
        <span aria-hidden="true">{shortcutIcon(item, customIcons?.[item.id])}
          {app.id === item.id && <i><Check size={12} weight="bold"/></i>}
        </span>
        {item.name}
      </button>)}
      {!items.length && <p role="status">未找到匹配的应用</p>}
    </div>
    <footer><button type="button" disabled={saving || app.id === fallback.id} onClick={() => void choose(fallback.id)}>
      <ArrowCounterClockwise size={17}/>恢复默认 · {fallback.name}
    </button></footer>
  </dialog>;
}
