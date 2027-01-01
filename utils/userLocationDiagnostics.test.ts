// @vitest-environment jsdom
// 三家地点查询失败时，坐标和 Key 都不进「查看报错」的日志。
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { OSProvider, useOS } from '../context/OSContext';
import { useOSStatus } from '../context/osStatus';
import { queryAmapLocation } from './amapUserLocation';
import { wgs84ToAmap } from './amapCoordinates';
import { queryGeoapifyLocation } from './geoapifyUserLocation';
import { USER_LOCATION_LOOKUP_URL } from './userLocationPrivacy';

it('高德、Geoapify、BigDataCloud 查询断网或返回错误时，报错日志不含坐标和 Key', async () => {
    const fix = { latitude: 30.123456, longitude: 120.654321, accuracy: 10 };
    const key = 'sentinelMapKey123';
    let fail: () => Promise<Response> = async () => Response.json({});
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : String(input);
        return /amap|geoapify|bigdatacloud/.test(url) ? fail() : Response.json({});
    }));
    const originalConsole = console.error;
    const host = document.createElement('div');
    const root = createRoot(host);
    let logs = '';
    function Logs() {
        const { isDataLoaded } = useOS();
        logs = JSON.stringify(useOSStatus(s => s.systemLogs));
        return createElement('output', { 'data-ready': String(isDataLoaded) });
    }
    try {
        await act(async () => root.render(createElement(OSProvider, { children: createElement(Logs) })));
        await vi.waitFor(() => expect(host.querySelector('[data-ready="true"]')).toBeTruthy());
        const signal = new AbortController().signal;
        const basic = `${USER_LOCATION_LOOKUP_URL}?latitude=${fix.latitude}&longitude=${fix.longitude}`;
        for (fail of [async () => { throw new TypeError('Failed to fetch'); }, async () => new Response('bad', { status: 500 })]) {
            await act(async () => {
                await expect(queryAmapLocation(fix, key, signal)).rejects.toThrow('高德');
                await expect(queryGeoapifyLocation(fix, key, signal)).rejects.toThrow('Geoapify');
                await window.fetch(basic).catch(() => undefined);
            });
        }
        const sent = wgs84ToAmap(fix.longitude, fix.latitude).map(value => value.toFixed(6));
        for (const secret of [key, String(fix.latitude), String(fix.longitude), ...sent, 'restapi.amap.com']) expect(logs).not.toContain(secret);
    } finally {
        act(() => root.unmount());
        console.error = originalConsole;
        vi.unstubAllGlobals();
    }
});
