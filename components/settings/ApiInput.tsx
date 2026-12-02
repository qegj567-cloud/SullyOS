import React, { forwardRef, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocalBackHandler } from '../../hooks/useLocalBackHandler';
import { disableCredentialAutofill } from '../../utils/credentialAutofill';
import './apiInput.css';

const hints = {
  ...disableCredentialAutofill, autoCorrect: 'off', autoCapitalize: 'none', spellCheck: false,
};

// Some WebViews ignore autocomplete. Ignore background changes at the draft boundary, too.
function acceptChange<T extends HTMLInputElement | HTMLTextAreaElement>(
  event: React.ChangeEvent<T>, value: React.ComponentProps<'input'>['value'],
) {
  const field = event.currentTarget;
  let autofilled = false;
  try { autofilled = field.matches(':autofill'); } catch {
    try { autofilled = field.matches(':-webkit-autofill'); } catch { /* Older WebViews. */ }
  }
  if (document.activeElement === field && !autofilled) return true;
  field.value = String(value ?? '');
  return false;
}

export const ApiInput = forwardRef<HTMLInputElement, React.ComponentPropsWithoutRef<'input'>>(
  function ApiInput({ value, onChange, ...props }, ref) {
    return <input {...props} {...hints} ref={ref} value={value} onChange={event => {
      if (acceptChange(event, value)) onChange?.(event);
    }} />;
  },
);

export function ApiTextarea({ value, onChange, ...props }: React.ComponentPropsWithoutRef<'textarea'>) {
  return <textarea {...props} {...hints} value={value} onChange={event => {
    if (acceptChange(event, value)) onChange?.(event);
  }} />;
}

type SecretProps = Pick<React.ComponentProps<'input'>, 'className' | 'style' | 'placeholder' | 'aria-label' | 'disabled' | 'name'> & {
  value: string;
  revealed?: boolean;
  onApply: (value: string) => void;
};

// A browser-filled value may look exactly like typing. Only an explicit Apply can
// reach the caller, even if autofill runs while the credential editor is open.
export function ApiSecretInput({ value, revealed, onApply, placeholder, ...props }: SecretProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const open = draft !== null;
  const dialog = useRef<HTMLDialogElement>(null);
  const close = () => setDraft(null);
  useEffect(() => setDraft(null), [value, props.disabled]);
  useLocalBackHandler(() => { close(); return true; }, 120, open);
  useEffect(() => {
    if (!open) return;
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, [open]);
  const title = props['aria-label'] || '编辑密钥';
  return <>
    <button {...props} type="button" data-api-secret="" aria-label={props['aria-label'] || placeholder || title} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setDraft(value)}>{value ? (revealed ? value : '••••••••')
      // 没填时要看得出是空的：按普通输入框的占位文字画，不沿用调用方给已填值的等宽字体和颜色
      : <span className="api-secret-placeholder">{placeholder || '填写密钥'}</span>}</button>
    {open && createPortal(<dialog ref={dialog} className="api-secret-dialog" aria-label={title}
      onCancel={e => { e.preventDefault(); close(); }}>
      <strong>{title}</strong>
      <ApiInput aria-label={title} type={revealed ? 'text' : 'password'} value={draft}
        onChange={event => setDraft(event.target.value)} placeholder={placeholder} />
      <div><button type="button" onClick={close}>取消</button>
        <button type="button" onClick={() => {
          if (draft !== value) onApply(draft);
          close();
        }}>应用</button></div>
    </dialog>, document.body)}
  </>;
}
