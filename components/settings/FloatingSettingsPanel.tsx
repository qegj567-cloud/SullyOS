import React, { Suspense, useEffect, useLayoutEffect, useRef } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { handleLocalBack } from '../../utils/localBackHandlers';
import { FloatingSettingsContext } from '../../utils/settingsNavigation';
import { SETTINGS_SHORTCUTS, type SettingsShortcutId } from '../../utils/navigationShortcuts';
import { useOS } from '../../context/OSContext';
import { useOSStatus } from '../../context/osStatus';
import { trackSettingsPanel } from '../../utils/navigationSettingsAnalytics';

const Settings = React.lazy(() => import('../../apps/Settings'));
const NavigationBallSettings = React.lazy(() => import('./NavigationBallSettings'));
const QuickChatPresetPicker = React.lazy(() => import('./QuickChatPresetPicker'));

class PanelBoundary extends React.Component<{ entry: SettingsShortcutId; fallback: React.ReactNode; children: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { trackSettingsPanel(this.props.entry, '面板载入失败'); }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function PanelReady({ entry }: { entry: SettingsShortcutId }) {
  const reported = useRef(false);
  useEffect(() => {
    if (!reported.current) { reported.current = true; trackSettingsPanel(entry, '已显示'); }
  }, [entry]);
  return null;
}

function PanelFrame({ entry, children }: { entry: SettingsShortcutId; children: React.ReactNode }) {
  const panel = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    if (!panel.current?.contains(document.activeElement)) panel.current?.focus({ preventScroll: true });
  }, [entry]);
  return <div className="floating-settings-overlay">
      <div className="absolute inset-0 bg-black/35" onClick={() => handleLocalBack()} />
      <section ref={panel} role="dialog" aria-modal="true" aria-label={SETTINGS_SHORTCUTS[entry]}
        tabIndex={-1} className="floating-settings-panel sully-system-ui" onKeyDown={event => {
          if (event.defaultPrevented || (event.target as Element).closest('dialog[open], .navigation-picker')) return;
          if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); handleLocalBack(); }
          if (event.key !== 'Tab') return;
          const controls = Array.from(panel.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), a[href], textarea, select, summary, [tabindex="0"]'))
            .filter(node => node.getClientRects().length && !node.closest('[hidden], [inert]'));
          const first = controls[0], last = controls.at(-1);
          if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) { event.preventDefault(); last?.focus(); }
          else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
        }}>
        <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-2">
          <h1 className="text-base font-semibold text-slate-700">{SETTINGS_SHORTCUTS[entry]}</h1>
          <button type="button" className="min-h-11 px-2 text-sm text-slate-600" onClick={() => handleLocalBack()}>关闭</button>
        </header>
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {children}
        </div>
      </section>
    </div>;
}

export default function FloatingSettingsPanel({ entry, close, open }: {
  entry: SettingsShortcutId; close: () => void; open: (entry: SettingsShortcutId) => void;
}) {
  const { characters, isDataLoaded } = useOS();
  const sysBusy = useOSStatus(s => s.sysOperation.status === 'processing');
  useLocalBackHandler(() => { if (!sysBusy) close(); return true; }, 1);
  const loading = <PanelFrame entry={entry}><p role="status" className="p-5">正在读取设置…</p></PanelFrame>;
  const failure = <PanelFrame entry={entry}><p role="alert" className="p-5">设置面板未能打开，请关闭后重试。</p></PanelFrame>;
  return <FloatingSettingsContext.Provider value={{ entry, open, close }}>
    <PanelBoundary key={entry} entry={entry} fallback={failure}><Suspense fallback={loading}>
      {entry === 'chat-presets' ? <QuickChatPresetPicker onDismiss={close} /> : <PanelFrame entry={entry}>
        {entry === 'navigation' ? <NavigationBallSettings characters={characters} loadWorlds={async () => (await import('../../utils/db')).DB.getWorlds()} /> : <Settings />}
      </PanelFrame>}
      {isDataLoaded && <PanelReady entry={entry} />}
    </Suspense></PanelBoundary>
  </FloatingSettingsContext.Provider>;
}
