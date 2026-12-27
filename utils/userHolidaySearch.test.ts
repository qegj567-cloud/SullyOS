// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import UserHolidaySettings from '../components/settings/UserHolidaySettings';

vi.mock('./userHolidays', async importOriginal => ({
  ...(await importOriginal<typeof import('./userHolidays')>()),
  loadHolidayCalendar: async () => null,
}));

it('筛选国家不改动已选的值，搜不到时给出提示', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  const onChange = vi.fn();
  const type = (text: string) => act(async () => {
    const input = host.querySelector<HTMLInputElement>('input[type="search"]')!;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const select = () => host.querySelector<HTMLSelectElement>('select[aria-label="生活所在国家或地区"]')!;
  try {
    await act(async () => root.render(createElement(UserHolidaySettings, { value: { enabled: true, countryCode: 'CN', timeZone: 'Asia/Shanghai' }, onChange })));
    await type(' ＪＰ ');
    expect([...select().options].map(option => option.value)).toEqual(expect.arrayContaining(['CN', 'JP']));
    expect(host.textContent).not.toContain('未找到匹配的国家或地区');
    await type('不存在');
    expect(select().value).toBe('CN');
    expect(host.textContent).toContain('未找到匹配的国家或地区');
    expect(onChange).not.toHaveBeenCalled();
  } finally {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
  }
});
