// @vitest-environment jsdom
// 写库失败只提示一次：调用方没接住角色资料的保存失败时，全局只弹一句「角色资料保存失败」，
// 不再另外写进报错日志、点亮状态栏的报错胶囊；同一次失败经多条链冒出来也只弹一次。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { DB } from './db';
import { claimSaveFailureNotice, markSaveFailure, warnOnSaveFailure } from './saveFailureNotice';

vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
vi.stubGlobal('fetch', vi.fn(async () => Response.json({})));

it('同一句提示 3 秒内只给一次，没登记过的拒绝交回原来的报错流程', () => {
    const failure = markSaveFailure(new Error('磁盘已满'), '分组改名保存失败');
    expect(claimSaveFailureNotice(failure, 1_000)).toBe('分组改名保存失败');
    expect(claimSaveFailureNotice(failure, 2_000)).toBe('');
    expect(claimSaveFailureNotice(failure, 4_500)).toBe('分组改名保存失败');
    expect(claimSaveFailureNotice(new Error('别的错'))).toBeUndefined();
    expect(claimSaveFailureNotice('字符串')).toBeUndefined();
});

it('后台附带写入失败只记 warn，接住拒绝；调用方类型标成返回 void 也能用', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const failure = markSaveFailure(new Error('磁盘已满'), '角色资料保存失败');
    const rejected = Promise.reject(failure);
    warnOnSaveFailure(rejected, '[测试] 记账失败');
    warnOnSaveFailure(undefined, '[测试] 不会出现');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith('[测试] 记账失败', failure);
    warn.mockRestore();
});

it('调用方没接住的角色资料保存失败：只弹一条提示，不进报错日志', async () => {
    const ref = { os: undefined as unknown as ReturnType<typeof useOS>, toasts: [] as string[], logs: 0 };
    function Capture() {
        ref.os = useOS();
        ref.toasts = useOSStatus(s => s.toasts).map(toast => toast.message);
        ref.logs = useOSStatus(s => s.systemLogs).length;
        return null;
    }
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(createElement(OSProvider, { children: createElement(Capture) })));
    await vi.waitFor(() => expect(ref.os.isDataLoaded).toBe(true), { timeout: 5000 });
    let id = '';
    await act(async () => { id = (await ref.os.addCharacter()).id; });
    const logsBefore = ref.logs;

    // 像头像上传那样只接成功、不接失败；测试环境里拿到拒绝原因，再按浏览器的做法派发未处理拒绝
    vi.spyOn(DB, 'saveCharacter').mockRejectedValueOnce(new Error('磁盘已满'));
    // 更新函数排在下次渲染才执行，要在 act 外发起、act 里等
    const failed = ref.os.updateCharacter(id, { avatar: 'data:image/png;base64,YQ==' }).then(() => undefined, error => error);
    let reason: unknown;
    await act(async () => { reason = await failed; });
    const unhandled = () => {
        const event = new window.Event('unhandledrejection', { cancelable: true });
        Object.defineProperty(event, 'reason', { value: reason });
        window.dispatchEvent(event);
        return event;
    };
    let first!: Event;
    await act(async () => {
        first = unhandled();
        unhandled(); // 同一次失败从另一条没接住的链上再冒一次
    });

    expect(first.defaultPrevented).toBe(true);
    expect(ref.toasts.filter(message => message === '角色资料保存失败')).toHaveLength(1);
    expect(ref.logs).toBe(logsBefore);
    act(() => root.unmount());
});
