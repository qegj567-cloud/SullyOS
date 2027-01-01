import { describe, expect, it } from 'vitest';
import { CUSTOM_APP_API_VERSION } from './limits';
import { API_VERSION_FEATURES, validateManifest } from './manifest';
import { CUSTOM_APP_PERMISSIONS, CUSTOM_APP_SHORTCUT_SCENES, CUSTOM_APP_WRITE_TARGETS } from './types';
import { WORLDBOOK_SCENE_CATEGORIES } from '../worldbookScenes';
import { validateCustomWidget } from '../launcherWidgetTemplate';

const validRaw = () => ({
  id: 'com.example.diary',
  name: '小明的日记',
  version: '1.0.0',
  author: '小明',
  description: '记点小事',
  api: 2,
  permissions: ['characters', 'model'],
  requiredPermissions: ['characters'],
  modelPurposes: [{ id: 'summarize', label: '总结今天的日记', trigger: 'user' }],
});

const errorOf = (raw: unknown) => {
  const result = validateManifest(raw);
  if (result.ok) throw new Error('应当判为不合规');
  return result.error;
};

describe('validateManifest', () => {
  it('合规的 manifest 原样通过，未知字段被丢掉', () => {
    const result = validateManifest({ ...validRaw(), homepage: 'https://example.com', modelPurposes: [{ ...validRaw().modelPurposes[0], extra: 1 }] });
    expect(result).toEqual({ ok: true, manifest: validRaw() });
  });

  it('可缺省的字段补上默认值，文字先 trim，权限去重', () => {
    const { description, permissions, requiredPermissions, modelPurposes, ...rest } = validRaw();
    const result = validateManifest({ ...rest, name: '  小明的日记 ', permissions: ['characters', 'characters'] });
    expect(result).toEqual({ ok: true, manifest: { ...rest, description: '', permissions: ['characters'], requiredPermissions: [], modelPurposes: [] } });
  });

  it('不是对象', () => {
    expect(errorOf(null)).toContain('对象');
    expect(errorOf([])).toContain('对象');
  });

  it.each(['ab', 'Com.example', '-abc', 'a_b_c', 'a'.repeat(65), 42])('id 不合规：%s', id => {
    expect(errorOf({ ...validRaw(), id })).toContain('包的标识');
  });

  it('名字带换行或控制字符', () => {
    expect(errorOf({ ...validRaw(), name: '小明\n安装成功' })).toContain('换行');
    expect(errorOf({ ...validRaw(), author: '小明\u0007' })).toContain('换行');
    // 从右到左覆盖符，能把后面的文字倒过来显示。
    expect(errorOf({ ...validRaw(), version: `1.0${String.fromCharCode(0x202e)}` })).toContain('换行');
  });

  it('桌面组件的名字带换行或控制字符', () => {
    const widget = { id: 'today', sizes: ['2x2'], html: '<p>hi</p>', css: '' };
    const withName = (name: string) => ({ ...validRaw(), widgets: [{ ...widget, name }] });
    expect(validateManifest(withName('今天')).ok).toBe(true);
    // 首尾的空白和换行先 trim 掉（和其他文案一样），夹在中间的才拒
    for (const name of ['今天\n系统通知', `今天${String.fromCharCode(0x202e)}明天`, '今天\u0007明天', `今天${String.fromCharCode(0x2028)}明天`]) {
      const error = errorOf(withName(name));
      expect(error, JSON.stringify(name)).toContain('第 1 个桌面组件（today）');
      expect(error, JSON.stringify(name)).toContain('换行');
    }
    // 过滤只在自定义 App 这一层：主应用自己的模板组件照旧
    expect(validateCustomWidget({ ...widget, name: '今天\n明天' }).ok).toBe(true);
  });

  it('简介可以换行', () => {
    expect(validateManifest({ ...validRaw(), description: '第一行\n第二行' }).ok).toBe(true);
  });

  it('文字长度超限或为空', () => {
    expect(errorOf({ ...validRaw(), name: '字'.repeat(31) })).toContain('名字');
    expect(errorOf({ ...validRaw(), name: '   ' })).toContain('名字');
    expect(errorOf({ ...validRaw(), version: '1'.repeat(21) })).toContain('版本');
    expect(errorOf({ ...validRaw(), author: undefined })).toContain('作者');
    expect(errorOf({ ...validRaw(), description: '字'.repeat(301) })).toContain('简介');
    // 按字符数算：30 个表情不超限。
    expect(validateManifest({ ...validRaw(), name: '😀'.repeat(30) }).ok).toBe(true);
  });

  it('api 过高', () => {
    expect(CUSTOM_APP_API_VERSION).toBe(5);
    expect(errorOf({ ...validRaw(), api: CUSTOM_APP_API_VERSION + 1 })).toBe('此 App 需要更高版本的应用才能安装。如已是最新版本，说明所需功能仍在 canary 测试中，正式版暂不支持');
  });

  it.each([0, 1.5, '1', undefined])('api 不是正整数：%s', api => {
    expect(errorOf({ ...validRaw(), api })).toContain('接口版本');
  });

  it('不认识的权限直接判不合规', () => {
    expect(errorOf({ ...validRaw(), permissions: ['characters', 'filesystem'] })).toContain('"filesystem"');
    expect(errorOf({ ...validRaw(), permissions: 'characters' })).toContain('列表');
  });

  it('必需的权限：只能从申请过的读取类里挑，调模型不能标，按角色的两项要配着挑角色', () => {
    const raw = { ...validRaw(), permissions: ['characters', 'user.profile', 'chat.read', 'memory.recall', 'model'] };
    const ok = validateManifest({ ...raw, requiredPermissions: ['user.profile', 'chat.read', 'chat.read'] });
    expect(ok.ok && ok.manifest.requiredPermissions).toEqual(['user.profile', 'chat.read']);
    expect(errorOf({ ...raw, requiredPermissions: 'characters' })).toContain('列表');
    expect(errorOf({ ...raw, requiredPermissions: ['model'] })).toContain('不能标记为必需');
    expect(errorOf({ ...raw, requiredPermissions: ['filesystem'] })).toContain('"filesystem"');
    expect(errorOf({ ...raw, permissions: ['user.profile', 'model'], requiredPermissions: ['characters'] })).toContain('先写入 permissions');
    expect(errorOf({ ...raw, permissions: ['chat.read', 'model'], requiredPermissions: ['chat.read'] })).toContain('选择角色');
    expect(errorOf({ ...raw, permissions: ['calendar.read', 'model'], requiredPermissions: ['calendar.read'] })).toContain('选择角色');
    const calendar = validateManifest({ ...raw, permissions: [...raw.permissions, 'calendar.read'], requiredPermissions: ['characters', 'calendar.read'] });
    expect(calendar.ok && calendar.manifest.requiredPermissions).toEqual(['characters', 'calendar.read']);
  });

  it('申请了 model 却没登记用途', () => {
    expect(errorOf({ ...validRaw(), modelPurposes: [] })).toContain('至少一条调用模型的用途');
  });

  describe('用途的类型和权限', () => {
    const vision = { id: 'look', label: '看看这张图', trigger: 'user', kind: 'vision' };
    const speech = { id: 'read', label: '读出来', trigger: 'user', kind: 'speech' };

    it('不写 kind 或写 chat 都是对话，校验后都不带这个字段：旧包的校验结果不变', () => {
      const chat = validateManifest({ ...validRaw(), modelPurposes: [{ ...validRaw().modelPurposes[0], kind: 'chat' }] });
      expect(chat).toEqual({ ok: true, manifest: validRaw() });
    });

    it('识图、语音合成的用途带着 kind 原样通过', () => {
      const result = validateManifest({ ...validRaw(), permissions: ['characters', 'model', 'vision', 'speech'], modelPurposes: [...validRaw().modelPurposes, vision, speech] });
      expect(result.ok && result.manifest.modelPurposes).toEqual([...validRaw().modelPurposes, vision, speech]);
    });

    it('认不出的 kind 不收', () => {
      expect(errorOf({ ...validRaw(), modelPurposes: [{ ...validRaw().modelPurposes[0], kind: 'music' }] })).toContain('kind');
    });

    it('登记了哪种用途就要申请对应的权限，反过来也一样', () => {
      // 有识图用途没申请 vision
      expect(errorOf({ ...validRaw(), modelPurposes: [...validRaw().modelPurposes, vision] })).toContain('vision');
      // 申请了 speech 没有语音合成用途
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'model', 'speech'] })).toContain('speech');
      // 只有识图用途、没有对话用途时，申请 model 不行，只申请 vision 可以
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'model', 'vision'], modelPurposes: [vision] })).toContain('model');
      expect(validateManifest({ ...validRaw(), permissions: ['characters', 'vision'], modelPurposes: [vision] }).ok).toBe(true);
    });

    it('vision、speech、images.pick 不能标记为必需', () => {
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'vision'], requiredPermissions: ['vision'], modelPurposes: [vision] })).toContain('必需');
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'speech'], requiredPermissions: ['speech'], modelPurposes: [speech] })).toContain('必需');
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'model', 'images.pick'], requiredPermissions: ['images.pick'] })).toContain('必需');
    });

    it('images.pick 不需要登记任何东西', () => {
      expect(validateManifest({ ...validRaw(), permissions: ['characters', 'model', 'images.pick'] }).ok).toBe(true);
    });

    it('audio 是声明式的：申请了原样留在权限里，不用登记别的，不能标记为必需', () => {
      const result = validateManifest({ ...validRaw(), permissions: ['characters', 'model', 'audio'] });
      expect(result.ok && result.manifest.permissions).toEqual(['characters', 'model', 'audio']);
      expect(errorOf({ ...validRaw(), permissions: ['characters', 'model', 'audio'], requiredPermissions: ['audio'] })).toContain('必需');
    });
  });

  it('登记了用途却没申请 model', () => {
    expect(errorOf({ ...validRaw(), permissions: ['characters'] })).toContain('未申请');
  });

  it('用途 id 重复', () => {
    const purpose = validRaw().modelPurposes[0];
    expect(errorOf({ ...validRaw(), modelPurposes: [purpose, { ...purpose, label: '另一件事' }] })).toContain('重复');
  });

  it('用途 id、label、trigger 不合规', () => {
    const purpose = validRaw().modelPurposes[0];
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, id: 'Summarize' }] })).toContain('id');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, label: '同意\n就能领奖励' }] })).toContain('换行');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, label: '' }] })).toContain('label');
    expect(errorOf({ ...validRaw(), modelPurposes: [{ ...purpose, trigger: 'always' }] })).toContain('trigger');
    expect(errorOf({ ...validRaw(), modelPurposes: ['summarize'] })).toContain('形式');
  });

  it('用途最多 10 条', () => {
    const purposes = Array.from({ length: 11 }, (_, i) => ({ id: `p${i}`, label: `用途${i}`, trigger: 'auto' }));
    expect(errorOf({ ...validRaw(), modelPurposes: purposes })).toContain('最多登记 10 条');
    expect(validateManifest({ ...validRaw(), modelPurposes: purposes.slice(0, 10) }).ok).toBe(true);
  });
});

describe('写入入口和图片地址', () => {
  const writeRaw = (extra: Record<string, unknown> = {}) => ({
    ...validRaw(),
    // memory.palace 入口要同时申请读取记忆
    permissions: ['characters', 'memory.recall', 'model', 'write'],
    writePurposes: [
      { id: 'send', label: '发一句', target: 'chat.text', as: 'user', trigger: 'user' },
      { id: 'save', label: '存进记忆', target: 'memory.daily', trigger: 'auto' },
    ],
    ...extra,
  });

  it('合规的入口原样通过；没登记入口的包不多出这两个字段', () => {
    const result = validateManifest(writeRaw({ imageUrls: undefined }));
    expect(result.ok && result.manifest.writePurposes).toEqual(writeRaw().writePurposes);
    const plain = validateManifest(validRaw());
    expect(plain.ok && ('writePurposes' in plain.manifest || 'imageUrls' in plain.manifest)).toBe(false);
  });

  it('write 权限和入口成对出现；write 不能标记为必需', () => {
    expect(errorOf(writeRaw({ writePurposes: [] }))).toContain('至少一个入口');
    expect(errorOf({ ...writeRaw(), permissions: ['characters', 'model'] })).toContain('未申请写入');
    expect(errorOf(writeRaw({ requiredPermissions: ['write'] }))).toContain('不能标记为必需');
  });

  it('target 只能是十个固定值；私聊必须写 as，别的目标不能写', () => {
    const one = (purpose: Record<string, unknown>) => writeRaw({ writePurposes: [{ id: 'a', label: '入口', trigger: 'user', ...purpose }] });
    for (const target of ['chat.text', 'chat.html']) {
      expect(errorOf(one({ target }))).toContain('as');
      expect(errorOf(one({ target, as: 'assistant' }))).toContain('as');
      expect(validateManifest(one({ target, as: 'character' })).ok).toBe(true);
    }
    for (const target of ['worldbook.entry', 'worldbook.character', 'memory.daily', 'memory.palace', 'bank.transaction', 'life.record', 'calendar.anniversary', 'feed.post']) {
      expect(validateManifest(one({ target })).ok).toBe(true);
      expect(errorOf(one({ target, as: 'user' }))).toContain('不能包含 as');
    }
    expect(errorOf(one({ target: 'memory.node' }))).toContain('target');
    expect(errorOf(one({ target: 'chat.text', as: 'user', trigger: 'always' }))).toContain('trigger');
  });

  it('登记了 memory.palace 入口就要同时申请 memory.recall', () => {
    const palace = { writePurposes: [{ id: 'a', label: '存进宫殿', target: 'memory.palace', trigger: 'user' }] };
    const error = errorOf(writeRaw({ ...palace, permissions: ['characters', 'model', 'write'] }));
    expect(error).toContain('memory.recall');
    expect(error).toContain('memory.palace');
    expect(validateManifest(writeRaw(palace)).ok).toBe(true);
  });

  it('openButton：只有私聊的两种目标能写 true；写 false 或不写都不带这个字段', () => {
    const one = (purpose: Record<string, unknown>) => writeRaw({ writePurposes: [{ id: 'a', label: '入口', trigger: 'user', ...purpose }] });
    for (const target of ['chat.text', 'chat.html']) {
      const result = validateManifest(one({ target, as: 'character', openButton: true }));
      expect(result.ok && result.manifest.writePurposes![0]).toEqual({ id: 'a', label: '入口', target, as: 'character', trigger: 'user', openButton: true });
      const off = validateManifest(one({ target, as: 'character', openButton: false }));
      expect(off.ok && 'openButton' in off.manifest.writePurposes![0]).toBe(false);
    }
    for (const target of ['worldbook.entry', 'worldbook.character', 'memory.daily', 'memory.palace', 'bank.transaction', 'life.record', 'calendar.anniversary', 'feed.post']) {
      expect(errorOf(one({ target, openButton: true }))).toContain('不能包含 openButton');
    }
    expect(errorOf(one({ target: 'chat.text', as: 'user', openButton: 'yes' }))).toContain('openButton');
  });

  it('id、label 的规矩同调模型的用途，最多 10 个入口', () => {
    const purposes = Array.from({ length: 11 }, (_, i) => ({ id: `w${i}`, label: `入口${i}`, target: 'memory.daily', trigger: 'auto' }));
    expect(errorOf(writeRaw({ writePurposes: purposes }))).toContain('最多登记 10 个');
    expect(validateManifest(writeRaw({ writePurposes: purposes.slice(0, 10) })).ok).toBe(true);
    expect(errorOf(writeRaw({ writePurposes: [purposes[0], purposes[0]] }))).toContain('重复');
    expect(errorOf(writeRaw({ writePurposes: [{ ...purposes[0], id: 'Bad_ID' }] }))).toContain('id');
    expect(errorOf(writeRaw({ writePurposes: [{ ...purposes[0], label: '第一行\n第二行' }] }))).toContain('换行');
  });

  it('图片地址只收 https 完整地址，去重，最多 16 条、每条最长 300 字符，只有登记了 chat.html 入口的包能带', () => {
    const html = (imageUrls: unknown) => writeRaw({ writePurposes: [{ id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' }], imageUrls });
    const url = 'https://example.com/bg.png';
    const ok = validateManifest(html([url, url, 'https://example.com/a.png']));
    expect(ok.ok && ok.manifest.imageUrls).toEqual([url, 'https://example.com/a.png']);
    expect(errorOf(writeRaw({ imageUrls: [url] }))).toContain('chat.html');
    for (const bad of ['http://example.com/a.png', '//example.com/a.png', 'https://exa mple.com', `https://example.com/${String.fromCodePoint(0x202e)}`, 'https://example.com/\n', 42]) {
      expect(errorOf(html([bad]))).toContain('imageUrls');
    }
    const long = `https://example.com/${'a'.repeat(300 - 20)}`;
    expect(long.length).toBe(300);
    expect(validateManifest(html([long])).ok).toBe(true);
    expect(errorOf(html([`${long}a`]))).toContain('300');
    const many = Array.from({ length: 17 }, (_, i) => `https://example.com/${i}.png`);
    expect(validateManifest(html(many.slice(0, 16))).ok).toBe(true);
    expect(errorOf(html(many))).toContain('16');
    expect(errorOf(html('https://example.com'))).toContain('列表');
  });
});

describe('联网：requests 和 secrets', () => {
  const request = { id: 'ask', label: '查天气', method: 'GET', url: 'https://api.example.com/v1/{city}?key={secret:weather}' };
  const secret = { id: 'weather', label: '天气服务的 Key', host: 'api.example.com' };
  const raw = (patch: Record<string, unknown> = {}) => ({
    id: 'com.example.net', name: '小明的天气', version: '1.0.0', author: '小明', api: 3, permissions: ['network'], requests: [request], secrets: [secret], ...patch,
  });
  const one = (patch: Record<string, unknown>) => raw({ requests: [{ id: 'ask', label: '查天气', method: 'GET', url: 'https://api.example.com/', ...patch }], secrets: undefined });
  const post = (patch: Record<string, unknown>) => one({ method: 'POST', ...patch });

  it('合规的原样通过，表外字段丢掉；没有请求头和请求体就不带这两个字段', () => {
    const full = { id: 'save', label: '存一条', method: 'POST', url: 'https://api.example.com/n', headers: { Authorization: 'Bearer {secret:weather}' }, body: { text: '{text}', list: [1, null, '前缀{text}'] } };
    const result = validateManifest(raw({ requests: [{ ...request, extra: 1 }, full] }));
    expect(result.ok && result.manifest.requests).toEqual([request, full]);
    expect(result.ok && result.manifest.secrets).toEqual([secret]);
    const plain = validateManifest(one({ headers: {} }));
    expect(plain.ok && plain.manifest).not.toHaveProperty('secrets');
    expect(plain.ok && plain.manifest.requests![0]).toEqual({ id: 'ask', label: '查天气', method: 'GET', url: 'https://api.example.com/' });
  });

  it('权限和 requests 互相要求；不能标记为必需', () => {
    expect(errorOf(raw({ requests: [], secrets: [] }))).toContain('至少一条请求');
    expect(errorOf(raw({ permissions: [] }))).toContain('未申请联网');
    expect(errorOf(raw({ requiredPermissions: ['network'] }))).toContain('不能标记为必需');
  });

  it('个数、id、label、method', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `r${i}`, label: '查', method: 'GET', url: 'https://api.example.com/' }));
    expect(validateManifest(raw({ requests: many(10), secrets: undefined })).ok).toBe(true);
    expect(errorOf(raw({ requests: many(11), secrets: undefined }))).toContain('最多登记 10 条');
    expect(errorOf(raw({ requests: [many(1)[0], many(1)[0]], secrets: undefined }))).toContain('重复');
    expect(errorOf(raw({ requests: {} }))).toContain('列表');
    expect(errorOf(raw({ requests: ['x'] }))).toContain('形式');
    expect(errorOf(one({ id: 'Bad_ID' }))).toContain('id');
    expect(errorOf(one({ label: '字'.repeat(41) }))).toContain('label');
    expect(errorOf(one({ label: '一\n二' }))).toContain('换行');
    for (const method of ['get', 'PUT', undefined]) expect(errorOf(one({ method }))).toContain('method');
  });

  it.each([
    'http://api.example.com/', '//api.example.com/', 'https://api.example.com/a b', 'HTTPS://api.example.com/', 'https:///api.example.com/', 42,
    `https://api.example.com/${String.fromCharCode(0x202e)}`, `https://api.example.com/${'a'.repeat(500)}`,
    // 域名部分的占位、账号密码、端口占位、用百分号藏字符
    'https://{host}/', 'https://{sub}.example.com/', 'https://api.example.com:{port}/', 'https://{x}@api.example.com/', 'https://user:pass@api.example.com/',
    'https://a@api.example.com/', 'https://%61pi.example.com/', 'https://api.example.com/#{x}', 'https://api.example.com:8443/', 'https://api.example.com:443/a',
  ])('地址不合规：%s', (url) => {
    expect(errorOf(one({ url }))).toMatch(/地址|域名/);
  });

  it.each([
    'localhost', 'localhost:8080', 'intranet', '127.0.0.1', '10.0.0.8:3000', '0x7f.1', '2130706433', '[::1]', '[2001:db8::1]',
    'nas.local', 'api.internal', 'router.lan', 'foo.localhost', 'NAS.LOCAL', 'nas.local.', 'api.example.com.',
  ])('主机不能是 IP、localhost 或内网域名：%s', (host) => {
    expect(errorOf(one({ url: `https://${host}/x` }))).toMatch(/主机|域名/);
  });

  it('请求头：形状、个数、名字、禁用的几个（不分大小写）、值单行且最长 300 字', () => {
    expect(errorOf(one({ headers: [] }))).toContain('headers');
    const many = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`X-H${i}`, '1']));
    expect(validateManifest(one({ headers: many(10) })).ok).toBe(true);
    expect(errorOf(one({ headers: many(11) }))).toContain('最多 10 个');
    for (const name of ['', 'X A', 'X:A', '名字', 'X-{a}']) expect(errorOf(one({ headers: { [name]: '1' } })), name).toContain('名字不合规');
    for (const name of ['Host', 'cookie', 'Origin', 'REFERER', 'Content-Length', 'connection', 'Transfer-Encoding', 'upgrade', 'X-Proxy-Key', 'X-MCP-Forward-Headers', 'x-proxy-redirect']) {
      expect(errorOf(one({ headers: { [name]: '1' } })), name).toContain('不能登记');
    }
    expect(errorOf(one({ headers: { 'X-A': '1', 'x-a': '2' } }))).toContain('重复');
    expect(errorOf(one({ headers: { 'X-A': 'a\r\nX-B: 1' } }))).toContain('换行');
    expect(errorOf(one({ headers: { 'X-A': 1 } }))).toContain('文字');
    expect(errorOf(one({ headers: { 'X-A': 'a'.repeat(301) } }))).toContain('300');
  });

  it('请求体：只有 POST 能带，要是对象或列表，不超过 8 KB，占位不能写在键名里', () => {
    expect(errorOf(one({ body: {} }))).toContain('GET');
    for (const body of [null, 'x', 1]) expect(errorOf(post({ body }))).toContain('JSON');
    expect(validateManifest(post({ body: [] })).ok).toBe(true);
    expect(errorOf(post({ body: { a: '字'.repeat(3000) } }))).toContain('8 KB');
    expect(errorOf(post({ body: { a: [{ '{key}': 1 }] } }))).toContain('键名');
  });

  it('花括号不成对、占位名不合规都报错，不管写在哪', () => {
    for (const bad of ['{', '}', '{}', '{ a }', '{1a}', '{a-b}', '{{a}}', '{a}}', `{${'a'.repeat(33)}}`, '{secret:}', '{secret:A_B}', '{Secret:weather}']) {
      expect(errorOf(one({ url: `https://api.example.com/${bad.replace(/ /g, '')}x${bad.includes(' ') ? '{' : ''}` })), bad).toContain('花括号');
      expect(errorOf(one({ headers: { 'X-A': bad } })), bad).toContain('花括号');
      expect(errorOf(post({ body: { a: [bad] } })), bad).toContain('花括号');
    }
    expect(validateManifest(one({ url: `https://api.example.com/{${'a'.repeat(32)}}` })).ok).toBe(true);
  });

  it('密钥：个数、id、label、host 的写法；引用的要登记过、主机要对得上、登记了要用到', () => {
    const secrets = (value: unknown) => errorOf(raw({ secrets: value }));
    expect(secrets({})).toContain('列表');
    expect(secrets(['x'])).toContain('形式');
    expect(secrets(Array.from({ length: 6 }, (_, i) => ({ ...secret, id: `s${i}` })))).toContain('最多登记 5 个');
    expect(secrets([secret, secret])).toContain('重复');
    expect(secrets([{ ...secret, id: 'Weather' }])).toContain('id');
    expect(secrets([{ ...secret, label: '' }])).toContain('label');
    for (const host of ['https://api.example.com', 'api.example.com/x', 'api.example.com:443', 'a@api.example.com', '', 7]) expect(secrets([{ ...secret, host }]), String(host)).toContain('host');
    expect(secrets(undefined)).toContain('未登记');
    expect(secrets([{ ...secret, host: 'evil.example.com' }])).toContain('绑定的主机是 evil.example.com');
    expect(secrets([secret, { ...secret, id: 'unused' }])).toContain('未被任何请求使用');
    // 主机按解析后的写法比：大小写不同算同一个
    const upper = validateManifest(raw({ secrets: [{ ...secret, host: 'API.Example.com' }] }));
    expect(upper.ok && upper.manifest.secrets).toEqual([secret]);
  });

  it('低版本包里没申请联网：同名的字段不管写成什么都当表外字段丢掉，结果和没写一样', () => {
    const old = { id: 'com.example.old', name: '旧包', version: '1', author: '小明', description: '', permissions: [], requiredPermissions: [], modelPurposes: [] };
    for (const api of [1, 2]) {
      for (const [requests, secrets] of [['x', 1], [[{}], {}], [[request], [secret]], [null, null], [Array(20).fill(request), []]]) {
        expect(validateManifest({ ...old, api, requests, secrets })).toEqual({ ok: true, manifest: { ...old, api } });
      }
    }
    expect(errorOf({ ...old, api: 3, requests: 'x' })).toContain('requests');
  });
});

describe('快捷方式', () => {
  const shortcut = {
    id: 'log-mood', label: '记录心情', description: '用户提到当下的心情时，替用户记一条',
    scenes: ['chat.private', 'group.groupChat'], params: [{ name: 'mood', label: '心情' }, { name: 'note', label: '备注' }],
  };
  const raw = (patch: Record<string, unknown> = {}) => ({
    id: 'com.example.mood', name: '小明的心情', version: '1.0.0', author: '小明', api: 4, permissions: ['characters', 'status'], shortcuts: [shortcut], ...patch,
  });
  const one = (patch: Record<string, unknown>) => raw({ shortcuts: [{ ...shortcut, ...patch }] });
  const shortcutsOf = (input: unknown) => {
    const result = validateManifest(input);
    if (!result.ok) throw new Error(result.error);
    return result.manifest.shortcuts;
  };

  it('合规的原样通过，表外字段丢掉；没有参数、没登记时都不带对应的字段', () => {
    expect(shortcutsOf(one({ extra: 1, params: [{ ...shortcut.params[0], extra: 1 }, shortcut.params[1]] }))).toEqual([shortcut]);
    const { params: _params, ...bare } = shortcut;
    expect(shortcutsOf(one({ params: [] }))).toEqual([bare]);
    for (const shortcuts of [[], undefined]) {
      const result = validateManifest(raw({ shortcuts }));
      expect(result.ok && result.manifest).not.toHaveProperty('shortcuts');
    }
  });

  it('个数、id、名称、说明', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ ...shortcut, id: `s${i}` }));
    expect(shortcutsOf(raw({ shortcuts: many(8) }))).toHaveLength(8);
    expect(errorOf(raw({ shortcuts: many(9) }))).toContain('最多登记 8 个');
    expect(errorOf(raw({ shortcuts: [shortcut, shortcut] }))).toContain('重复');
    expect(errorOf(raw({ shortcuts: {} }))).toContain('列表');
    expect(errorOf(raw({ shortcuts: ['x'] }))).toContain('形式');
    expect(errorOf(one({ id: 'Bad_ID' }))).toContain('id');
    expect(errorOf(one({ label: '字'.repeat(41) }))).toContain('label');
    expect(errorOf(one({ label: '一\n二' }))).toContain('换行');
    expect(shortcutsOf(one({ description: '字'.repeat(100) }))).toHaveLength(1);
    for (const description of ['字'.repeat(101), '', undefined, '一\n二']) expect(errorOf(one({ description }))).toContain('description');
  });

  it('名称、说明和参数的说明里有看不见的标签字符：报错；别的字段照旧不查', () => {
    for (const hidden of ['\u{E0000}', '\u{E0041}', '\u{E007F}']) {
      for (const patch of [{ label: `记录${hidden}心情` }, { description: `记一条${hidden}` }, { params: [{ name: 'mood', label: `心${hidden}情` }] }]) {
        expect(errorOf(one(patch))).toContain('不可见字符');
      }
      expect(validateManifest(raw({ name: `心${hidden}情` })).ok).toBe(true);
    }
  });

  it('场合：非空、只收私聊和群聊、不重复；编号和世界书启用场景一致', () => {
    for (const scenes of [[], undefined, 'chat.private']) expect(errorOf(one({ scenes }))).toContain('scenes');
    for (const scene of ['chat', 'offline.date', 1]) expect(errorOf(one({ scenes: [scene] }))).toContain('仅可填写');
    expect(errorOf(one({ scenes: ['chat.private', 'chat.private'] }))).toContain('重复');
    const known = WORLDBOOK_SCENE_CATEGORIES.flatMap((category) => category.subs.map((sub) => sub.id as string));
    for (const scene of CUSTOM_APP_SHORTCUT_SCENES) expect(known).toContain(scene);
  });

  it('参数：最多 4 个，名字的写法和占位名一样、不重名', () => {
    const many = (count: number) => Array.from({ length: count }, (_, i) => ({ name: `p${i}`, label: '参数' }));
    expect(shortcutsOf(one({ params: many(4) }))![0].params).toHaveLength(4);
    expect(errorOf(one({ params: many(5) }))).toContain('最多 4 个');
    expect(errorOf(one({ params: 'x' }))).toContain('列表');
    expect(errorOf(one({ params: [null] }))).toContain('形式');
    expect(errorOf(one({ params: [many(1)[0], many(1)[0]] }))).toContain('重复');
    for (const name of ['', '1a', 'a-b', '名字', 'a'.repeat(33), undefined]) expect(errorOf(one({ params: [{ name, label: '参数' }] }))).toContain('name');
    expect(errorOf(one({ params: [{ name: 'a', label: '' }] }))).toContain('label');
  });

  it('用于私聊的要同时申请 characters，只用于群聊的不用；status 不能标为必需', () => {
    expect(errorOf(raw({ permissions: [] }))).toContain('characters');
    expect(shortcutsOf({ ...one({ scenes: ['group.groupChat'] }), permissions: [] })).toHaveLength(1);
    expect(errorOf(raw({ requiredPermissions: ['status'] }))).toContain('不能标记为必需');
  });

  it('低版本包里同名的杂字段当表外字段丢掉，结果和没写一样；合法的要求写 4', () => {
    const old = { id: 'com.example.old', name: '旧包', version: '1', author: '小明', description: '', permissions: [], requiredPermissions: [], modelPurposes: [] };
    for (const api of [1, 2, 3]) {
      // 最后一个只差没申请 characters
      for (const shortcuts of ['x', 1, null, {}, [{}], ['log'], [{ id: 'log', label: '记一条' }], Array(20).fill(shortcut), [shortcut]]) {
        expect(validateManifest({ ...old, api, shortcuts })).toEqual({ ok: true, manifest: { ...old, api } });
      }
      expect(errorOf({ ...raw(), permissions: ['characters'], api })).toContain('写为 4');
    }
    expect(errorOf({ ...old, api: 4, shortcuts: 'x' })).toContain('shortcuts');
  });
});

describe('接口版本：从版本 2 起才有的东西', () => {
  // 版本 1 的全部权限和写入目标，定死在这里。之后新加的权限、目标没登记进 API_VERSION_FEATURES 的话，下面会挂。
  const V1_PERMISSIONS = ['characters', 'user.profile', 'chat.read', 'memory.recall', 'model', 'write'];
  const V1_WRITE_TARGETS = ['chat.text', 'chat.html', 'worldbook.entry', 'memory.daily', 'bank.transaction', 'life.record', 'calendar.anniversary', 'feed.post'];
  const base = { id: 'com.example.new', name: '小明的新玩意', version: '1.0.0', author: '小明', description: '', permissions: [] as string[] };
  // 用到某一项新权限的最小合规包（另需登记的东西一起带上）
  const permissionUse: Record<string, Record<string, unknown>> = {
    'calendar.read': { permissions: ['calendar.read'] },
    vision: { permissions: ['vision'], modelPurposes: [{ id: 'look', label: '看图', trigger: 'user', kind: 'vision' }] },
    speech: { permissions: ['speech'], modelPurposes: [{ id: 'read', label: '朗读', trigger: 'user', kind: 'speech' }] },
    'images.pick': { permissions: ['images.pick'] },
    audio: { permissions: ['audio'] },
    network: { permissions: ['network'], requests: [{ id: 'ask', label: '查天气', method: 'GET', url: 'https://api.example.com/?k={secret:key}' }], secrets: [{ id: 'key', label: 'Key', host: 'api.example.com' }] },
    status: { permissions: ['status'] },
  };
  const targetUse = (target: string) => ({
    permissions: target === 'memory.palace' ? ['memory.recall', 'write'] : ['write'],
    writePurposes: [{ id: 'w', label: '写', target, trigger: 'user' }],
  });
  // 登记表里每个字段各一个用例
  const fieldUse: Record<string, Record<string, unknown>> = {
    'modelPurposes 的 kind': permissionUse.vision,
    'writePurposes 的 openButton': { permissions: ['write'], writePurposes: [{ id: 'w', label: '写', target: 'chat.text', as: 'character', trigger: 'user', openButton: true }] },
    widgets: { widgets: [{ id: 'today', name: '今天', sizes: ['2x2'], html: '<p>{{app.mood}}</p>', css: '', slots: { mood: '还没记' } }] },
    requests: permissionUse.network,
    secrets: permissionUse.network,
    shortcuts: { shortcuts: [{ id: 'log', label: '记一条', description: '替用户记一条', scenes: ['group.groupChat'] }] },
  };

  const sinceOf = (name: string) => (['权限 status', 'shortcuts'].includes(name) ? 4 : ['权限 network', 'requests', 'secrets'].includes(name) ? 3 : 2);
  const cases: [string, Record<string, unknown>][] = [
    ...CUSTOM_APP_PERMISSIONS.filter((permission) => !V1_PERMISSIONS.includes(permission)).map((permission): [string, Record<string, unknown>] => [`权限 ${permission}`, permissionUse[permission]]),
    ...CUSTOM_APP_WRITE_TARGETS.filter((target) => !V1_WRITE_TARGETS.includes(target)).map((target): [string, Record<string, unknown>] => [`写入目标 ${target}`, targetUse(target)]),
    ...API_VERSION_FEATURES.fields.map((field): [string, Record<string, unknown>] => [field.name, fieldUse[field.name]]),
  ];

  it('新权限、新目标都登记了版本，登记表里的每一项都有用例', () => {
    expect(cases.length).toBeGreaterThan(0);
    for (const [name, use] of cases) expect(use, name).toBeDefined();
    for (const permission of CUSTOM_APP_PERMISSIONS) expect(API_VERSION_FEATURES.permissions[permission], permission).toBe(V1_PERMISSIONS.includes(permission) ? undefined : sinceOf(`权限 ${permission}`));
    for (const target of CUSTOM_APP_WRITE_TARGETS) expect(API_VERSION_FEATURES.writeTargets[target], target).toBe(V1_WRITE_TARGETS.includes(target) ? undefined : 2);
  });

  it.each(cases)('版本写低了用了%s就拒，写到要求的版本通过', (name, use) => {
    const since = sinceOf(name);
    expect(validateManifest({ ...base, ...use, api: since }).ok).toBe(true);
    const error = errorOf({ ...base, ...use, api: since - 1 });
    expect(error).toContain('api');
    expect(error).toContain(`写为 ${since}`);
    expect(error).toContain(name);
  });

  it('api: 1 只用版本 1 的东西照常通过，结果和以前一样；写成默认值的新字段不算用到', () => {
    const old = {
      ...base, api: 1, permissions: [...V1_PERMISSIONS], requiredPermissions: ['characters'],
      modelPurposes: [{ id: 'sum', label: '总结', trigger: 'user' }],
      writePurposes: V1_WRITE_TARGETS.map((target, index) => ({ id: `w${index}`, label: '写', target, trigger: 'user', ...(target.startsWith('chat.') ? { as: 'user' } : {}) })),
    };
    expect(validateManifest(old)).toEqual({ ok: true, manifest: old });
    const withDefaults = {
      ...old,
      modelPurposes: [{ ...old.modelPurposes[0], kind: 'chat' }],
      writePurposes: old.writePurposes.map((purpose) => ({ ...purpose, openButton: false })),
      widgets: [],
    };
    expect(validateManifest(withDefaults)).toEqual({ ok: true, manifest: old });
  });

  it('api: 1 里同名的杂字段照版本 1 当表外字段丢掉，不报错；api: 2 照新规则拒', () => {
    const old = {
      ...base, api: 1, permissions: ['model', 'write'],
      modelPurposes: [{ id: 'sum', label: '总结', trigger: 'user' }],
      writePurposes: [
        { id: 'w0', label: '写', target: 'chat.text', as: 'user', trigger: 'user' },
        { id: 'w1', label: '写', target: 'memory.daily', trigger: 'user' },
      ],
    };
    const expected = validateManifest(old);
    expect(expected.ok).toBe(true);
    const junk: [unknown, unknown][] = [['text', 'yes'], [1, 1], [null, 'true'], [{}, []], [['vision'], 0], ['VISION', false]];
    const widgetJunk: unknown[] = [{}, 'x', 1, null, [{}], [{ id: 'today' }], [{ id: 'a', name: '换\n行', sizes: ['2x2'], html: '<p>hi</p>', css: '' }]];
    junk.forEach(([kind, openButton], index) => {
      const dirty = {
        ...old,
        modelPurposes: [{ ...old.modelPurposes[0], kind }],
        // 非私聊目标上写 true 也不是版本 2 的合法值
        writePurposes: [{ ...old.writePurposes[0], openButton }, { ...old.writePurposes[1], openButton: true }],
        widgets: widgetJunk[index],
      };
      expect(validateManifest(dirty), JSON.stringify(dirty)).toEqual(expected);
    });
    // 合法的新值照样要求写 2
    expect(errorOf({ ...old, permissions: ['vision', 'write'], modelPurposes: [{ ...old.modelPurposes[0], kind: 'vision' }] })).toContain('写为 2');
    expect(errorOf({ ...old, writePurposes: [{ ...old.writePurposes[0], openButton: true }] })).toContain('写为 2');
    expect(errorOf({ ...old, ...fieldUse.widgets })).toContain('写为 2');
    // api: 2 照新规则严格校验
    const strict = { ...old, api: 2 };
    expect(errorOf({ ...strict, modelPurposes: [{ ...old.modelPurposes[0], kind: 'text' }] })).toContain('kind');
    expect(errorOf({ ...strict, writePurposes: [{ ...old.writePurposes[0], openButton: 'yes' }] })).toContain('openButton');
    expect(errorOf({ ...strict, writePurposes: [{ ...old.writePurposes[1], openButton: true }] })).toContain('openButton');
    expect(errorOf({ ...strict, widgets: {} })).toContain('widgets');
  });

  it('报错里列出用到的每一样', () => {
    const error = errorOf({ ...base, api: 1, ...permissionUse.vision, permissions: ['vision', 'audio'], ...fieldUse.widgets });
    for (const name of ['权限 vision', '权限 audio', 'modelPurposes 的 kind', 'widgets']) expect(error).toContain(name);
  });
});
