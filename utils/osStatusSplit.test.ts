// @vitest-environment jsdom
// 提示条、错误日志这类高频状态变化时，只订阅 useOS() 的组件不能跟着重渲染。
import { settleTurns } from './testSettle';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

it('弹提示、写错误日志不让主 context 的订阅者重渲染', async () => {
    let os!: ReturnType<typeof useOS>;
    let mainRenders = 0;
    let toasts: string[] = [];
    let logCount = 0;
    function Main() { os = useOS(); mainRenders++; return null; }
    function Status() {
        toasts = useOSStatus(s => s.toasts).map(toast => toast.message);
        logCount = useOSStatus(s => s.systemLogs.length);
        return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(OSProvider, { children: [createElement(Main, { key: 'm' }), createElement(Status, { key: 's' })] })));
    await vi.waitFor(() => expect(os.isDataLoaded).toBe(true), { timeout: 5000 });
    // 启动后的零星更新落定
    await act(async () => { await settleTurns(50); });

    const before = mainRenders;
    const addToast = os.addToast;
    await act(async () => { os.addToast('已保存', 'success'); });
    expect(toasts).toContain('已保存');
    const logsBefore = logCount;
    await act(async () => { console.error('测试用的报错'); });
    expect(logCount).toBe(logsBefore + 1);
    expect(mainRenders).toBe(before);
    expect(os.addToast).toBe(addToast);
    act(() => root.unmount());
});
