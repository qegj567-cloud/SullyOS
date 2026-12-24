import React, { createContext, useContext, useId, useLayoutEffect, useRef } from 'react';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { handleLocalBack } from '../../utils/localBackHandlers';
import BackButton from '../os/BackButton';
import './amsgSettings.css';

interface Props {
  isOpen: boolean;
  hidden?: boolean;
  title: string;
  /** 已不显示：顶栏和设置首页一样只留标题，调用方传了也不影响。 */
  sectionLabel?: string;
  className?: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  navigation?: React.ReactNode;
  /** 顶栏返回键直接退出整页。页内子页自带返回时用：顶栏那颗只当整个功能的出口，系统返回和 Esc 仍逐级退。 */
  headerBackExits?: boolean;
}

export const SettingsPageEmbedded = createContext(false);

/** A step can remove its trigger; keep keyboard navigation in the visible page. */
export function focusSettingsBackIfNeeded(anchor: HTMLElement | null) {
  if (document.activeElement !== document.body) return;
  anchor?.closest('[role="dialog"]:not([hidden])')?.querySelector<HTMLButtonElement>('.amsg-back')?.focus({ preventScroll: true });
}

/** A settings subpage fills the app. Covered pages stay mounted to retain drafts. */
export default function SettingsDetailPage({ isOpen, hidden = false, title, className = '', onClose, children, footer, navigation, headerBackExits = false }: Props) {
  const embedded = useContext(SettingsPageEmbedded);
  const titleId = useId();
  const page = useRef<HTMLElement>(null);
  const visible = isOpen && !hidden;
  const goBack = () => { if (!handleLocalBack()) onClose(); };
  useLocalBackHandler(() => { onClose(); return true; }, 30, visible && !embedded);
  useLayoutEffect(() => {
    if (!visible || embedded) return;
    const previous = document.activeElement as HTMLElement | null;
    // BackButton 不转发 ref，按 class 找到它再聚焦（focusSettingsBackIfNeeded 也靠这个 class）。
    page.current?.querySelector<HTMLButtonElement>('.amsg-back')?.focus({ preventScroll: true });
    return () => {
      if (previous?.isConnected && !previous.closest('[inert]')) previous.focus({ preventScroll: true });
    };
  }, [visible, embedded]);
  if (!isOpen) return null;
  return (
    <section
      ref={page}
      role={embedded ? 'region' : 'dialog'}
      aria-modal={!embedded && visible || undefined}
      aria-labelledby={title ? titleId : undefined}
      aria-label={title ? undefined : '主动消息配置内容'}
      hidden={hidden}
      {...(hidden ? { inert: '' } : {})}
      className={embedded ? 'amsg-embedded-page' : `amsg-detail-page sully-side-inset ${className}${navigation ? ' amsg-workspace-page' : ''}`}
      onKeyDown={event => {
        if (embedded) return;
        if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); goBack(); }
        if (event.key !== 'Tab') return;
        const controls = Array.from(page.current?.querySelectorAll<HTMLElement>('button:not(:disabled), a[href], input:not(:disabled), textarea:not(:disabled), select:not(:disabled), summary, [tabindex="0"]') ?? [])
          .filter(element => element.getClientRects().length && !element.closest('[hidden], [inert]'));
        const first = controls[0], last = controls.at(-1);
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
        if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }}
    >
      {embedded ? (title ? <header className="amsg-embedded-header"><h2 id={titleId}>{title}</h2></header> : null) : <header className="amsg-detail-header sully-side-bleed">
        {/* 和设置首页顶栏同一个样子：左上返回键 + 左对齐标题 */}
        <div className="amsg-detail-header-inner flex items-center gap-2 px-4 py-3 short:py-0.5">
          <BackButton onClick={headerBackExits ? onClose : goBack} className="amsg-back text-slate-600" />
          <h2 id={titleId} className="min-w-0 truncate text-xl font-medium text-slate-700 tracking-wide">{title}</h2>
        </div>
      </header>}
      {navigation ? <div className="amsg-workspace">
        <aside className="amsg-sidebar sully-side-bleed">{navigation}</aside>
        <div className="amsg-workspace-content">{children}</div>
      </div> : <div className="amsg-detail-scroll"><div className="amsg-detail-content">{children}</div></div>}
      {footer && <footer className="amsg-detail-footer sully-side-bleed"><div className="flex gap-3 w-full max-w-2xl mx-auto">{footer}</div></footer>}
    </section>
  );
}
