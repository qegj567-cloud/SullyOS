// @vitest-environment jsdom
import {createElement} from 'react';
import {flushSync} from 'react-dom';
import {createRoot} from 'react-dom/client';
import {expect, it, vi} from 'vitest';
import {AppID} from '../../types';
import {useLocalChatter} from './useLocalChatter';

it('普通页面间连续计时，回避页、桌宠主页、无出勤伙伴和关闭时暂停，卸载后释放',()=>{
    vi.useFakeTimers();
    const root=createRoot(document.createElement('div'));
    const say=vi.fn();
    const state={enabled:true,auto:true,muted:[AppID.Bank]};
    function Stage({app,available}:{app:AppID;available:boolean}) {
        useLocalChatter(state,app,available,()=>say(app));
        return null;
    }
    function show(app:AppID,available=true) {
        flushSync(()=>root.render(createElement(Stage,{app,available})));
    }
    try {
        show(AppID.Launcher);
        vi.advanceTimersByTime(40_000);
        show(AppID.Chat);
        vi.advanceTimersByTime(19_999);
        expect(say).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        expect(say).toHaveBeenCalledTimes(1);
        expect(say).toHaveBeenLastCalledWith(AppID.Chat);
        show(AppID.Bank);
        vi.advanceTimersByTime(60_000);
        show(AppID.DesktopPet);
        vi.advanceTimersByTime(60_000);
        show(AppID.Launcher,false);
        vi.advanceTimersByTime(60_000);
        state.auto=false;
        show(AppID.Launcher);
        vi.advanceTimersByTime(60_000);
        expect(say).toHaveBeenCalledTimes(1);
        state.auto=true;
        show(AppID.Launcher);
        vi.advanceTimersByTime(120_000);
        expect(say).toHaveBeenCalledTimes(3);
        const hidden=vi.spyOn(document,'hidden','get').mockReturnValue(true);
        document.dispatchEvent(new Event('visibilitychange'));
        vi.advanceTimersByTime(120_000);
        expect(say).toHaveBeenCalledTimes(3);
        hidden.mockReturnValue(false);
        document.dispatchEvent(new Event('visibilitychange'));
        vi.advanceTimersByTime(60_000);
        expect(say).toHaveBeenCalledTimes(4);
    } finally {
        root.unmount();
        vi.restoreAllMocks();
        vi.useRealTimers();
    }
});
