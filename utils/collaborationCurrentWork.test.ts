/** 角色看得见正在改的那一版：正文从附件本体读，放进最后一条用户消息；历史里的旧版只留一行。 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildCollaborationModelMessages } from '../features/collaboration/context';
import { findCurrentWork, readCurrentWork, restoreWorkMedia } from '../features/collaboration/currentWork';
import { materializeInstallableArtifact, validateInstallableArtifact } from '../features/collaboration/makers';
import { canTransferMessage, selectCollaborationTransfer } from '../features/collaboration/chatBridge';
import type { CollaborationInstallableArtifact, CollaborationMakerKind, CollaborationMessage, CollaborationOutcome } from '../features/collaboration/types';

const assets = new Map<string, Blob>();
const read = async (id: string) => assets.get(id) ?? null;
let clock = 0;
const say = (role: 'user' | 'assistant', content: string, extra: Partial<CollaborationMessage> = {}): CollaborationMessage =>
  ({ id: `m${++clock}`, sessionId: 's', role, content, createdAt: clock, ...extra });
const deliver = (kind: CollaborationMakerKind, title: string, payload: Record<string, unknown>, outcome?: Partial<CollaborationOutcome>): CollaborationMessage => {
  const { attachment, blob } = materializeInstallableArtifact({ kind, title, payload } as CollaborationInstallableArtifact);
  assets.set(attachment.assetId, blob);
  return say('assistant', '做好了。', { attachments: [attachment], ...(outcome ? { outcomes: [{ id: 'o', status: 'done', kind, title, attachmentId: attachment.id, ...outcome }] } : {}) });
};
const bubble = (css: string) => ({ user: { textColor: '#fff' }, ai: { textColor: '#333' }, customCss: css });
const requestOf = async (messages: CollaborationMessage[], kind?: CollaborationMakerKind) => {
  const current = await readCurrentWork(messages, kind, read);
  return { current, request: buildCollaborationModelMessages('协同规则', messages, kind, [], '', current?.text).filter(item => item.role !== 'system') };
};

afterEach(() => { vi.restoreAllMocks(); assets.clear(); });

describe('当前版正文', () => {
  it('对气泡说「圆角小一点」：最后一条用户消息带上一版的多行原文，更早的版本不带正文', async () => {
    const messages = [
      say('user', '做个气泡'), deliver('bubble-theme', '晚霞', bubble('.sully-bubble-ai{\n  color: #111111;\n}')),
      say('user', '换个颜色'), deliver('bubble-theme', '晚霞', bubble('.sully-bubble-ai{\n  border-radius: 20px;\n}')),
      say('user', '圆角小一点'),
    ];
    const { request } = await requestOf(messages, 'bubble-theme');
    const last = String(request.at(-1)!.content);
    expect(last.startsWith('圆角小一点')).toBe(true);
    expect(last).toContain('.sully-bubble-ai{\n  border-radius: 20px;\n}');
    expect(last).toContain('"textColor": "#333"');
    expect(last).toContain('由应用提供');
    expect(last).toContain('以这份为准');
    expect(JSON.stringify(request)).not.toContain('#111111');
  });

  it('旧版那一行写在用户消息里，不写进角色自己说过的话，也不说截断、省略', async () => {
    const messages = [say('user', '做个气泡'), deliver('bubble-theme', '晚霞', bubble('.a{}')), say('user', '改改')];
    const { request } = await requestOf(messages, 'bubble-theme');
    expect(request.find(item => item.role === 'assistant')!.content).toBe('做好了。');
    expect(String(request.at(-1)!.content)).toContain('[应用记录，不是用户说的话：上一条回复交付了《晚霞》（气泡制作），由应用保存。]');
    expect(JSON.stringify(request)).not.toMatch(/截断|省略|未完成/);
  });

  it('九类作品和 App 走同一条路', async () => {
    const payloads: Partial<Record<CollaborationMakerKind, [Record<string, unknown>, string]>> = {
      'whitebox-css': [{ css: '.sully-chat-root{\ncolor:red}' }, '.sully-chat-root{\ncolor:red}'],
      'journal-css': [{ css: '.sully-journal-root{\ncolor:red}' }, '.sully-journal-root{\ncolor:red}'],
      'schedule-css': [{ css: '.sully-schedule-root{\ncolor:red}' }, '.sully-schedule-root{\ncolor:red}'],
      'psyche-css': [{ css: '.sully-psyche-card{\ncolor:red}' }, '.sully-psyche-card{\ncolor:red}'],
      'launcher-widget-css': [{ css: '.sully-widget{\ncolor:red}' }, '.sully-widget{\ncolor:red}'],
      'launcher-widget': [{ id: 'w', name: '组件', sizes: ['2x2'], html: '<div>\n</div>', css: '' }, '<div>\n</div>'],
      'character-card': [{ name: '阿澈', systemPrompt: '第一段\n第二段' }, '第一段\n第二段'],
      worldbook: [{ category: '雨城', worldbook: { entries: { 0: { comment: '规则', content: '第一行\n第二行' } } } }, '字段 worldbook.entries.0.content：\n第一行\n第二行'],
      'custom-app': [{ manifest: { id: 'a', name: '账本' }, code: 'const a = "1";\nrun(a);' }, '--- app.js ---\nconst a = "1";\nrun(a);'],
    };
    for (const [kind, [payload, expected]] of Object.entries(payloads)) {
      const { current } = await requestOf([deliver(kind as CollaborationMakerKind, '作品', payload), say('user', '改一下')], kind as CollaborationMakerKind);
      expect(current!.text, kind).toContain(expected);
    }
  });

  it('选了制作类型时取这一类最近的一件；没选时取最近的一件；普通文件不重复附', async () => {
    const css = deliver('journal-css', '日记', { css: '.j{}' });
    const theme = deliver('bubble-theme', '气泡', bubble('.b{}'));
    const doc = say('assistant', '写好了', { attachments: [{ id: 'd', assetId: 'd', kind: 'artifact', name: '报告.md', mimeType: 'text/markdown', size: 1, createdAt: 1, extractedText: '报告全文' }] });
    expect(findCurrentWork([css, theme], 'journal-css')!.attachment!.name).toBe('日记');
    expect(findCurrentWork([css, theme])!.attachment!.name).toBe('气泡');
    expect(findCurrentWork([css, theme], 'custom-app')).toBeNull();
    expect(await readCurrentWork([css, doc, say('user', '改第二段')], undefined, read)).toBeNull();
  });

  it('没通过检查的问题、没写完的原文一起给角色', async () => {
    const { current } = await requestOf([deliver('journal-css', '日记', { css: 'body{}' }, { status: 'invalid', problems: ['选择器 body 超出范围'] }), say('user', '修一下')], 'journal-css');
    expect(current!.text).toContain('- 选择器 body 超出范围');
    const half = say('assistant', '', { outcomes: [{ id: 'o', status: 'unfinished', kind: 'custom-app', title: '账本', source: '已经写出的半份源码' }] });
    const next = await requestOf([say('user', '做个账本'), half, say('user', '继续')], 'custom-app');
    expect(next.current!.text).toContain('已经写出的半份源码');
    expect(next.current!.text).toContain('没有写完');
    expect(String(next.request.at(-1)!.content)).toContain('《账本》（App 制作）没有写完');
  });

  it('已经生成、只是可能不完整的文件：说明它的状态，不重复附整份原文；没写完的仍附原文', async () => {
    const half = (status: 'malformed' | 'unfinished') => say('assistant', '写好了', {
      attachments: [{ id: 'd', assetId: 'd', kind: 'artifact', name: '教程.md', mimeType: 'text/markdown', size: 1, createdAt: 1, extractedText: '前半份' }],
      outcomes: [{ id: 'o', status, title: '教程', format: 'md', attachmentId: 'd', source: '整份原文' }],
    });
    const { current, request } = await requestOf([half('malformed'), say('user', '补全')]);
    expect(current).toBeNull();
    expect(JSON.stringify(request)).not.toContain('整份原文');
    expect(String(request.at(-1)!.content)).toContain('《教程.md》已经生成，但内容可能不完整');
    expect((await requestOf([half('unfinished'), say('user', '继续')])).current!.text).toContain('整份原文');
  });

  it('附件本体读不到：照常发送，日志里有记录', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const messages = [deliver('journal-css', '小明的日记', { css: '.j{}' }), say('user', '改一下')];
    assets.clear();
    const { current, request } = await requestOf(messages, 'journal-css');
    expect(current).toBeNull();
    expect(String(request.at(-1)!.content)).toContain('改一下');
    expect(warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('小明');
  });

  it('旧的 App 附件上还留着源码：历史里不再重复整份', async () => {
    const old = deliver('custom-app', '账本', { manifest: { id: 'a' }, code: 'newest()' });
    old.attachments![0].extractedText = 'stale()';
    const { request } = await requestOf([say('user', '做'), old, say('user', '改')], 'custom-app');
    expect(JSON.stringify(request)).not.toContain('stale()');
    expect(JSON.stringify(request)).toContain('newest()');
  });
});

describe('内嵌图片', () => {
  const picture = `data:image/png;base64,${'iVBORw0KGgo'.repeat(200)}`;
  const css = `.sully-journal-root{\n  background: url(${picture});\n}\n.sully-journal-paper{\n  background: url("${picture}");\n}`;

  it('请求里换成短代号，同一张图用同一个；模型原样写回后还原成原图', async () => {
    const { current } = await requestOf([deliver('journal-css', '日记', { css }), say('user', '字大一点')], 'journal-css');
    expect(current!.text).not.toContain('iVBORw0KGgo');
    expect(current!.text.length).toBeLessThan(1000);
    expect(current!.text).toContain('url(sully-media:1)');
    expect(current!.media.size).toBe(1);
    const reply = '{"css":".sully-journal-root{background:url(sully-media:1)}"}';
    expect(JSON.parse(restoreWorkMedia(reply, current!.media)).css).toBe(`.sully-journal-root{background:url(${picture})}`);
  });

  it('模型写了不存在的代号：检查里报出来', () => {
    expect(restoreWorkMedia('url(sully-media:9)', new Map([['sully-media:1', picture]]))).toBe('url(sully-media:9)');
    expect(validateInstallableArtifact({ kind: 'journal-css', title: '日记', payload: { css: '.sully-journal-root{background:url(sully-media:9)}' } })).toEqual(['作品引用了不存在的图片。']);
  });
});

it('作品正文不进附件文字，转发到私聊时也就不带源码', () => {
  const message = deliver('custom-app', '账本', { manifest: { id: 'a' }, code: 'secretSource()' });
  const [transfer] = selectCollaborationTransfer([message], 's', new Set([message.id]));
  expect(transfer.content).toContain('[文件：账本]');
  expect(transfer.content).not.toContain('secretSource');
});

it('只有状态卡片的回复没有可转发的内容，不列进选择页，条数对得上', () => {
  const card = say('assistant', '', { outcomes: [{ id: 'o', status: 'unfinished', source: '半份' }] });
  const words = say('assistant', '说过的话'), notice = say('assistant', '提示', { role: 'system' });
  const rows = [card, words, notice];
  expect(rows.filter(canTransferMessage)).toEqual([words]);
  expect(selectCollaborationTransfer(rows, 's', new Set(rows.map(row => row.id)))).toHaveLength(1);
});
