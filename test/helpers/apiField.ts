import { act } from 'react';

export function editApiText(field: HTMLInputElement | HTMLTextAreaElement, value: string) {
  act(() => {
    field.focus();
    const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertFromPaste', data: value }));
  });
}

export function openApiSecret(trigger: HTMLElement) {
  act(() => trigger.click());
  return document.querySelector<HTMLDialogElement>('dialog.api-secret-dialog[open]')!;
}

export function applyApiSecret(trigger: HTMLElement, value: string) {
  const dialog = openApiSecret(trigger);
  editApiText(dialog.querySelector('input')!, value);
  act(() => [...dialog.querySelectorAll('button')].find(button => button.textContent === '应用')!.click());
}

export function readApiSecret(trigger: HTMLElement) {
  const dialog = openApiSecret(trigger);
  const value = dialog.querySelector('input')!.value;
  act(() => [...dialog.querySelectorAll('button')].find(button => button.textContent === '取消')!.click());
  return value;
}
