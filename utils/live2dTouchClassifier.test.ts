import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, Live2DTouchElement } from '../types';
import { groupLive2DTouchElements } from './live2dTouchClassifier';
import { safeFetchJson } from './safeApi';

vi.mock('./safeApi', async original => ({
  ...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn(),
}));
const character = { id: 'local-character', name: 'Name kept only in local logs' };
const api = { baseUrl: 'https://main.test/v1', apiKey: 'main', model: 'main-model' } as APIConfig;
const element = (id: string, name: string, parentName?: string, kind: Live2DTouchElement['kind'] = 'drawable'): Live2DTouchElement => ({
  id: kind + ':' + id, kind, name, parentName,
});
const reply = (groups: unknown[]) => ({ choices: [{ message: { content: JSON.stringify({ groups }) } }] });
const m = (index: number, evidence: string) => ({ index, evidence });
const rowsSent = () => JSON.parse(JSON.parse(String(vi.mocked(safeFetchJson).mock.calls[0][1].body)).messages[1].content);

afterEach(() => vi.resetAllMocks());

describe('Live2D 部件单次归组', () => {
  it('把同义名称、多层路径和编号变体归到可编辑组，只发送有意义的名字，饰物可以没有触摸部位', async () => {
    const request = vi.mocked(safeFetchJson).mockResolvedValue(reply([
      { label:'刘海', part:'hair', members:[m(1,'前髪'), m(2,'Bangs')] },
      { label:'蝴蝶结', members:[m(3,'Ribbon')] },
    ]));
    const elements = [
      element('secret-id', '前髪_01', '髪 / Part7'), element('second', '前髪_02', '髪 / Part8'),
      element('third', 'ArtMesh18', 'Bangs / Group2'), element('bow', 'Ribbon'),
      element('folder', '眼睛', undefined, 'part'), element('hit', '身体', undefined, 'hitArea'),
      element('bare', 'ArtMesh117', '组 3 / Part4'), element('asset', 'blobref:secret-texture'),
      element('uuid', '27e341d8-f5d9-4589-a668-e9c77a234010'), element('path', 'C:/private/files/衣裳.png'),
    ];
    await expect(groupLive2DTouchElements(elements, {
      ...api, emotionApi: { baseUrl:'https://aux.test/v1', apiKey:'aux', model:'aux-model' },
    }, character)).resolves.toEqual([
      { label:'刘海', part:'hair', elementIds:['drawable:secret-id','drawable:second','drawable:third'] },
      { label:'蝴蝶结', elementIds:['drawable:bow'] },
    ]);
    expect(request).toHaveBeenCalledTimes(1);
    const [url, init, retries, timeout, meta] = request.mock.calls[0];
    expect(rowsSent()).toEqual([{ index:1, name:'前髪', parentName:'髪' }, { index:2, parentName:'Bangs' }, { index:3, name:'Ribbon' }]);
    expect(url).toBe('https://aux.test/v1/chat/completions');
    expect(JSON.parse(String(init.body)).model).toBe('aux-model');
    for (const privateValue of [character.name, character.id, 'secret-id', 'private/files', 'secret-texture']) {
      expect(String(init.body)).not.toContain(privateValue);
    }
    expect(retries).toBe(0);
    expect(timeout).toBeGreaterThan(0);
    expect(meta).toMatchObject({ appId:'call',charId:character.id,charName:character.name,purpose:'识别 Live2D 触摸部位' });
  });

  it('不能用某个有名称的父部件替匿名 drawable 猜归类；整个模型没有 drawable 才用其他候选', async () => {
    const request = vi.mocked(safeFetchJson).mockResolvedValue(reply([{ label:'眼睛', part:'face', members:[m(1,'眼睛')] }]));
    const part = element('p', '眼睛', undefined, 'part');
    await expect(groupLive2DTouchElements([part, element('unknown','12345'),element('unknown2','PartA13','Part1 / Group 3')], api, character)).resolves.toEqual([]);
    expect(request).not.toHaveBeenCalled();
    await expect(groupLive2DTouchElements([part], api, character)).resolves.toEqual([{ label:'眼睛',part:'face',elementIds:['part:p'] }]);
    expect(request.mock.calls[0][0]).toBe('https://main.test/v1/chat/completions');
  });

  it('用同一 Cubism 网格的作者 HitArea 名补足匿名网格，保留父名且仅归入真正的网格', async () => {
    vi.mocked(safeFetchJson).mockResolvedValue(reply([
      { label:'刘海',part:'hair',members:[m(1,'Bangs')] },
      { label:'袖口',members:[m(2,'袖口')] },
      { label:'眼睛',part:'face',members:[m(3,'眼睛')] },
    ]));
    const groups = await groupLive2DTouchElements([
      element('ArtMesh42','ArtMesh42','頭'), element('ArtMesh43','袖口'), element('ArtMesh44','ArtMesh44','眼睛'),
      element('ArtMesh45','ArtMesh45'), element('ArtMesh46','ArtMesh46'),
      element('ArtMesh42','Bangs',undefined,'hitArea'), element('ArtMesh43','Hand',undefined,'hitArea'),
      element('ArtMesh44','HitArea04',undefined,'hitArea'), element('unrelated','嘴',undefined,'hitArea'),
      element('ArtMesh46','头发',undefined,'part'),
    ],api,character);
    expect(rowsSent()).toEqual([
      { index:1,name:'Bangs',parentName:'頭' },{ index:2,name:'袖口' },{ index:3,parentName:'眼睛' },
    ]);
    expect(groups).toEqual([
      { label:'刘海',part:'hair',elementIds:['drawable:ArtMesh42'] },
      { label:'袖口',elementIds:['drawable:ArtMesh43'] },
      { label:'眼睛',part:'face',elementIds:['drawable:ArtMesh44'] },
    ]);
  });

  it('丢弃虚构证据、越界编号、冲突归组及违背明确部位的绑定，重复同组成员不会重复', async () => {
    vi.mocked(safeFetchJson).mockResolvedValue(reply([
      null, { label:'<script>', members:[m(2,'帽带')] }, { label:'未分组', members:[m(4,'腿环')] },
      { label:'眼睛',part:'face',members:[m(1,'眼睛'),m(1,'眼睛'),m(2,'眼睛'),m(3,'睫毛'),m(999,'眼睛')] },
      { label:'卡通眼',part:'face',members:[m(3,'睫毛')] },
      { label:'刘海',part:'hair',members:[m(1,'眼睛')] },
      { label:'配饰',part:'unknown',members:[m(4,'腿环')] },
    ]));
    const result = await groupLive2DTouchElements([
      element('eye','眼睛'),element('strap','帽带'),element('lash','睫毛'),element('ring','腿环'),
    ], api, character);
    expect(result).toEqual([
      { label:'眼睛',part:'face',elementIds:['drawable:eye'] },
      { label:'配饰',elementIds:['drawable:ring'] },
    ]);
  });

  it('几千张编号网格由同一作者文件夹覆盖，超预算仍优先纳入模型序列末尾的大组', async () => {
    const request = vi.mocked(safeFetchJson).mockImplementation(async (_url, init) => {
      const rows: { index:number; parentName?:string }[] = JSON.parse(JSON.parse(String(init.body)).messages[1].content);
      const folder = rows.find(row => row.parentName === '前髪 / 頭');
      expect(folder).toBeDefined();
      expect(rows.length).toBeLessThan(201);
      return reply([{ label:'刘海', part:'hair', members:[m(folder!.index,'前髪')] }]);
    });
    const tiny = Array.from({ length:230 }, (_, i) => element('single' + i, String.fromCharCode(0x5700 + i) + '装饰'));
    const hairs = Array.from({ length:3300 }, (_, i) => element('mesh' + i, 'ArtMesh' + i, '前髪_' + i + ' / Part4 / 頭'));
    const groups = await groupLive2DTouchElements([...tiny,...hairs],api,character);
    expect(groups).toEqual([{ label:'刘海',part:'hair',elementIds:hairs.map(e => e.id) }]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(rowsSent()).length).toBeLessThanOrEqual(16_000);
  });

  it('字符预算限制很长的路径；未发送或输出省略的 ID 保持待分组', async () => {
    const request = vi.mocked(safeFetchJson).mockResolvedValue(reply([]));
    const longName = '衣装'.repeat(44);
    const many = Array.from({ length:180 }, (_, i) => element(String(i),longName + String.fromCharCode(0x5800 + i),[longName,'衣袖'.repeat(44),'衣襟'.repeat(44)].join(' / ')));
    await expect(groupLive2DTouchElements(many,api,character)).resolves.toEqual([]);
    expect(request).toHaveBeenCalledTimes(1);
    expect(rowsSent().length).toBeLessThan(many.length);
    expect(JSON.stringify(rowsSent()).length).toBeLessThanOrEqual(16_000);
  });

  it('取消、格式损坏和异常大的回复不会触发第二次请求，也不会留下半个归组', async () => {
    const data = [element('left', '左手')];
    const aborted = new AbortController();
    aborted.abort();
    const request = vi.mocked(safeFetchJson);
    await expect(groupLive2DTouchElements(data,api,character,aborted.signal)).rejects.toMatchObject({name:'AbortError'});
    expect(request).not.toHaveBeenCalled();
    const cancel = new AbortController();
    request.mockImplementationOnce(async (_url, init) => { expect(init.signal).toBe(cancel.signal); cancel.abort(); return reply([]); });
    await expect(groupLive2DTouchElements(data,api,character,cancel.signal)).rejects.toMatchObject({name:'AbortError'});
    request.mockResolvedValueOnce({ choices:[{message:{content:'{"groups":['}}] });
    await expect(groupLive2DTouchElements(data,api,character)).rejects.toThrow('完整');
    request.mockResolvedValueOnce(reply([{ label:'左手', members:Array(1000).fill(m(1,'左手')) }]));
    await expect(groupLive2DTouchElements(data,api,character)).rejects.toThrow('过多');
    expect(request).toHaveBeenCalledTimes(3);
  });
});
