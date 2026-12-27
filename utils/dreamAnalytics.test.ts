import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dreamFailure, dreamResult } from './dreamAnalytics';
import { trackEvent } from './analytics';

vi.mock('./analytics', () => ({ trackEvent: vi.fn() }));

it('梦境统计两组用同一口径，不带角色内容、模型内容、报错或未知枚举', () => {
    const poison = '私人话语 https://private.invalid';
    dreamResult({archetype:'loop', title:poison, afterglow:poison,
        fragments:[{kind:'dialogue', text:poison, lines:[poison,poison]}]},'complete');
    dreamResult({archetype:poison as never, fragments:[]},poison as never);
    dreamFailure(poison as never, new Error(poison));
    expect(vi.mocked(trackEvent).mock.calls).toEqual([
        ['梦境演出结果', {系列:'失物',结果:'看完'}],
        ['梦境演出结果', {系列:'喵梦',结果:'放弃'}],
        ['梦境演出结果', {系列:'喵梦',结果:'失败',原因:'其他'}],
    ]);
    const calls = (file: string) => (readFileSync(fileURLToPath(new URL(file,import.meta.url)),'utf8')
        .match(/trackEvent\([^;]+?\);/g) ?? []).map(call => call.replace(/\s/g,''));
    expect(calls('../apps/dream/DreamCanvas.tsx')).toEqual([]);
    expect(calls('../apps/dream/Bookplates.tsx')).toEqual(["trackEvent('放大梦境藏书票');"]);
    expect(calls('../apps/DreamTheater.tsx').filter(c=>c.includes('{')).sort()).toEqual([
        "trackEvent('切换梦境系列',{位置:album?'收藏册':'入梦',系列:key==='lost'?'失物':'喵梦'});",
        "trackEvent('生成一场梦境',{系列:seriesName(series)});",
        "trackEvent('梦境保存失败',{位置:'残页'});",
        "trackEvent('梦境保存失败',{位置:'收藏册'});",
    ].sort());
});
