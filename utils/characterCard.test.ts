import { describe, it, expect, vi } from 'vitest';
import {
  adoptCardBackgrounds, CARD_BACKGROUND_KEYS, CARD_STRIPPED_FIELDS, cleanCardBackground, embedCardBackgrounds, externalImageHost, stripSensitiveCardFields,
} from './characterCard';
import { getBlobForRef, isBlobRef, putImageBlob } from './blobRef';
import { COMPANION_BG_PRESETS } from './companionBackgrounds';
import { exportDecorationMedia } from './decorationMediaBackup';

describe('stripSensitiveCardFields', () => {
  it('剥离所有内嵌 API 密钥（导出绝不泄漏凭据）', () => {
    const card = {
      name: '小明',
      systemPrompt: '你是小明',
      emotionConfig: { enabled: true, api: { baseUrl: 'https://x', apiKey: 'sk-SECRET', model: 'gpt' } },
      embeddingConfig: { baseUrl: 'https://x', apiKey: 'sk-SECRET2', model: 'emb', dimensions: 1024 },
      proactiveConfig: { enabled: true, intervalMinutes: 60, secondaryApi: { baseUrl: 'https://x', apiKey: 'sk-SECRET3', model: 'gpt' } },
      activeMsg2Config: { enabled: true, secondaryApi: { apiKey: 'sk-SECRET4' } },
    };

    const out = stripSensitiveCardFields(card);
    const json = JSON.stringify(out);

    expect(out.name).toBe('小明');
    expect(out.systemPrompt).toBe('你是小明');
    expect(json).not.toContain('sk-SECRET');
    expect(out).not.toHaveProperty('emotionConfig');
    expect(out).not.toHaveProperty('embeddingConfig');
    expect(out).not.toHaveProperty('proactiveConfig');
    expect(out).not.toHaveProperty('activeMsg2Config');
  });

  it('剥离美化 / 语言 / 运行时状态，保留角色本身', () => {
    const card = {
      name: '小红',
      systemPrompt: 'sp',
      worldview: '世界观',
      sprites: { happy: 'data:img' },
      // 美化
      bubbleStyle: 'theme-1',
      chatFineTune: { enabled: true, chatBubbleFontSize: 14 },
      chromeCustomCss: '.x{}',
      embeddedTheme: { id: 't1' },
      chatBackground: 'bg',
      thinkingChainPromptMode: 'replace',
      thinkingChainPromptScope: 'character',
      thinkingChainCustomPrompt: '私人的心象提示词',
      // 语言
      chatVoiceLang: 'ja',
      dateVoiceLang: 'en',
      memoryPalaceWaterline: { preset: 'offline' },
      // 运行时状态
      activeBuffs: [{ id: 'b1' }],
      buffInjection: '（开心）',
      phoneState: { records: [] },
      savedDateState: { foo: 1 },
      videoCallPerformancePersona: '只在本机使用的表演人格摘要',
      videoCallPerformancePersonaGeneratedAt: 123456,
      companionTouchSettings: { enabledZones: ['head'], reactions: { head: [{ id: 'head-1', text: '私人台词', performance: {} }] } },
    };

    const out = stripSensitiveCardFields(card);

    // 角色本身保留
    expect(out.name).toBe('小红');
    expect(out.worldview).toBe('世界观');
    expect(out.sprites).toEqual({ happy: 'data:img' });

    // 全部被剥离
    for (const key of ['bubbleStyle', 'chatFineTune', 'chromeCustomCss', 'embeddedTheme', 'chatBackground',
      'thinkingChainPromptMode', 'thinkingChainPromptScope', 'thinkingChainCustomPrompt',
      'chatVoiceLang', 'dateVoiceLang', 'activeBuffs', 'buffInjection', 'phoneState', 'savedDateState',
      'videoCallPerformancePersona', 'videoCallPerformancePersonaGeneratedAt', 'companionTouchSettings']) {
      expect(out).not.toHaveProperty(key);
    }
  });

  it('不修改原对象（返回浅拷贝）', () => {
    const card = { name: 'x', emotionConfig: { enabled: true, api: { apiKey: 'sk' } } };
    stripSensitiveCardFields(card);
    expect(card).toHaveProperty('emotionConfig');
  });

  it('对缺失字段安全（不会抛错）', () => {
    expect(() => stripSensitiveCardFields({ name: 'x' })).not.toThrow();
    expect(stripSensitiveCardFields({ name: 'x' })).toEqual({ name: 'x' });
  });

  it('清单覆盖四类敏感字段', () => {
    for (const k of ['emotionConfig', 'embeddingConfig', 'bubbleStyle', 'chatVoiceLang', 'memoryPalaceWaterline', 'activeBuffs', 'phoneState']) {
      expect(CARD_STRIPPED_FIELDS).toContain(k);
    }
  });
});


it('角色分享卡不携带家园私人数据或同步版本，也不修改本机原档',()=>{
 const card={name:'角色',home3D:{records:[{text:'秘密'}]},homeDefinition:{notes:'私密设定'},homeContextBridgeVersion:3,chibiStudio:{home3D:{state:{selected:{eyes:'自绘'}}}}};
 const before=structuredClone(card),out=stripSensitiveCardFields(card);
 expect(out).toEqual({name:'角色'});expect(card).toEqual(before);
});

it('角色分享卡不携带聊天备注与 RECALL 提示开关，备注内容照常保留', () => {
  const card = { name: '小明', description: '一段很长的角色介绍', chatShowRemark: true, hideMonthlyRecallPrompt: false, monthlyRecallEnabled: false };
  const out = stripSensitiveCardFields(card);
  expect(out).toEqual({ name: '小明', description: '一段很长的角色介绍' });
});

it('角色分享卡剥离挂载世界书上的个人分组名与整书静音状态，保留单条停用与世界书名称', () => {
  const card = {
    name: '小夏',
    mountedWorldbooks: [
      { id: 'w1', title: '背景', content: '正文', category: '世界观A', group: '私人分组', bookDisabled: true, disable: false },
      { id: 'w2', title: '分割线', content: '---', category: '世界观A', group: '私人分组', bookDisabled: true, disable: true },
    ],
  };
  const before = structuredClone(card);
  const out = stripSensitiveCardFields(card);
  expect(card).toEqual(before);
  expect(out.mountedWorldbooks).toEqual([
    { id: 'w1', title: '背景', content: '正文', category: '世界观A', disable: false },
    { id: 'w2', title: '分割线', content: '---', category: '世界观A', disable: true },
  ]);
});

it('聊天装扮清单里的每个字段都不随角色卡分享', () => {
  // 白框 CSS 剥掉、只留归属标记，会让收卡人的全局白框对这个角色失效，所以要整套一起剥
  for (const key of Object.keys(exportDecorationMedia({} as any).values)) expect(CARD_STRIPPED_FIELDS, key).toContain(key);
});

describe('可以勾选保留的背景与场景', () => {
  const PNG = 'data:image/png;base64,iVBORw0KGgo=';
  const stored = async (type = 'image/png') => putImageBlob(new Blob([new Uint8Array([1, 2, 3])], { type }));

  it('默认全部剥离，只保留勾选的项；不在名单里的字段传了也不保留', () => {
    const card = Object.fromEntries([...CARD_STRIPPED_FIELDS.map(key => [key, 'x']), ['name', '小明']]);
    expect(stripSensitiveCardFields(card)).toEqual({ name: '小明' });
    expect(stripSensitiveCardFields(card, ['chatBackground', 'companionThemeColor'])).toEqual({ name: '小明', chatBackground: 'x', companionThemeColor: 'x' });
    expect(stripSensitiveCardFields(card, CARD_STRIPPED_FIELDS)).toEqual({ name: '小明', ...Object.fromEntries(CARD_BACKGROUND_KEYS.map(key => [key, 'x'])) });
    expect(stripSensitiveCardFields(card, ['chromeCustomCss', 'dialogueApi', 'chatWhiteboxBackground', 'toString'])).toEqual({ name: '小明' });
  });

  it('认得的写法原样通过', () => {
    for (const value of [PNG, 'data:image/jpeg;base64,/9j/4AAQ', 'https://example.com/a.png?x=1&y=2', 'http://example.com/a.png']) {
      for (const key of CARD_BACKGROUND_KEYS) expect(cleanCardBackground(key, value)).toBe(key === 'companionThemeColor' ? undefined : value);
    }
    for (const { id } of COMPANION_BG_PRESETS) {
      expect(cleanCardBackground('companionBackground', `preset:${id}`)).toBe(`preset:${id}`);
      expect(cleanCardBackground('chatBackground', `preset:${id}`)).toBeUndefined();
    }
    expect(cleanCardBackground('companionThemeColor', '#1a2B3c')).toBe('#1a2B3c');
  });

  it.each([
    ['别人本机的图片编号', 'blobref:b_x'], ['SVG', 'data:image/svg+xml;base64,PHN2Zz4='], ['SVG 文本', 'data:image/svg+xml,<svg/>'],
    ['网页', 'data:text/html;base64,PGI+'], ['base64 后夹带内容', 'data:image/png;base64,AAAA) , url(https://x.example/a'], ['残缺的 base64', 'data:image/png;base64,AAAAA'],
    ['空图片', 'data:image/png;base64,'], ['带引号的地址', 'https://x.example/a".png'], ['带括号的地址', 'https://x.example/a),url(https://y.example/b'],
    ['带换行的地址', 'https://x.example/a\n.png'], ['带反斜杠的地址', 'https://x.example/a\\29'], ['写坏的地址', 'https://'], ['脚本地址', 'javascript:alert(1)'],
    ['站内路径', '/assets/a.png'], ['临时地址', 'blob:https://x.example/1'], ['渐变', 'linear-gradient(red,blue)'], ['不存在的场景', 'preset:none'],
    ['空串', ''], ['数字', 1], ['对象', { image: PNG }], ['数组', [PNG]], ['空值', null],
  ])('不收%s', (_name, value) => {
    for (const key of CARD_BACKGROUND_KEYS) expect(cleanCardBackground(key, value), key).toBeUndefined();
  });

  it('主题色只收 #rrggbb', () => {
    for (const value of ['#fff', 'red', '#11223344', '#112233;color:red', '#11223g', ' #112233', '#112233\n']) expect(cleanCardBackground('companionThemeColor', value), value).toBeUndefined();
  });

  it('只取外部图片的域名', () => {
    expect(externalImageHost('https://user:pw@img.example.com:8080/a?b=c')).toBe('img.example.com');
    for (const value of [PNG, 'preset:galaxy', 'https://', undefined]) expect(externalImageHost(value)).toBe('');
  });

  it('导出时本机图片内嵌，外链、场景和主题色不变，带括号的地址转义后仍能导入', async () => {
    const card: Record<string, any> = { chatBackground: await stored(), dateBackground: 'https://example.com/a.png', videoCallBackground: 'https://example.com/a (1).png', companionBackground: 'preset:galaxy', companionThemeColor: '#112233' };
    const keys = CARD_BACKGROUND_KEYS.filter(key => card[key]);
    expect(await embedCardBackgrounds(card, keys)).toEqual([]);
    expect(card).toEqual({ chatBackground: 'data:image/png;base64,AQID', dateBackground: 'https://example.com/a.png', videoCallBackground: 'https://example.com/a%20%281%29.png', companionBackground: 'preset:galaxy', companionThemeColor: '#112233' });
    for (const key of keys) expect(cleanCardBackground(key, card[key]), key).toBe(card[key]);
  });

  it('导出时丢失的图片和 SVG 跳过并留下日志，其余照常', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const card: Record<string, any> = { chatBackground: 'blobref:b_missing', dateBackground: await stored('image/svg+xml'), videoCallBackground: PNG };
    expect(await embedCardBackgrounds(card, ['chatBackground', 'dateBackground', 'videoCallBackground'])).toEqual(['聊天背景', '见面背景']);
    expect(card).toEqual({ videoCallBackground: PNG });
    expect(warn.mock.calls.map(call => [call[0], (call[1] as Error).message])).toEqual([
      ['[角色卡] chatBackground 未能随卡导出', '本机图片已丢失'], ['[角色卡] dateBackground 未能随卡导出', '图片格式不支持随角色卡导出'],
    ]);
    warn.mockRestore();
  });

  it('导入时内嵌图片存进本机，每个字段各有自己的编号，外链不变', async () => {
    const card: Record<string, any> = { videoCallBackground: PNG, companionBackground: PNG, dateBackground: 'https://example.com/a.png' };
    await adoptCardBackgrounds(card, ['videoCallBackground', 'companionBackground', 'dateBackground']);
    expect(isBlobRef(card.videoCallBackground)).toBe(true);
    expect((await getBlobForRef(card.videoCallBackground))?.type).toBe('image/png');
    expect(isBlobRef(card.companionBackground)).toBe(true);
    expect(card.companionBackground).not.toBe(card.videoCallBackground);
    expect(card.dateBackground).toBe('https://example.com/a.png');
  });

  it('导入时存不下图片要报出是哪一项和原因', async () => {
    const { DB } = await import('./db');
    const put = vi.spyOn(DB, 'putBlobAsset' as any).mockRejectedValue(new Error('空间不足'));
    await expect(adoptCardBackgrounds({ chatBackground: PNG }, ['chatBackground'])).rejects.toMatchObject({ message: expect.stringContaining('聊天背景'), cause: { message: '空间不足' } });
    put.mockRestore();
  });
});
