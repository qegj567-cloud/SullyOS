/** 协同一轮回复的结局：没写完、写坏、没过检查、导不出来的作品都不当成功，正文和原文都还在。 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const trackEvent = vi.hoisted(() => vi.fn());
vi.mock('./analytics', async orig => ({ ...(await orig<object>()), trackEvent }));

import { retryExport, settleReply, trackOutcomes } from '../features/collaboration/outcomes';
import { parseReplyWorks, streamingReplyText } from '../features/collaboration/replyWorks';
import { isOutputLimitReason } from './outputLimit';

const file = (content: string, { title = '教程', format = 'md', close = '\n```' } = {}) => `\`\`\`artifact\ntitle: ${title}\nformat: ${format}\n---\n${content}${close}`;
const work = (payload: string, { kind = 'journal-css', title = '夜航', close = '\n```' } = {}) => `\`\`\`sully-artifact\nkind: ${kind}\ntitle: ${title}\n---\n${payload}${close}`;

afterEach(() => { vi.restoreAllMocks(); trackEvent.mockClear(); });

describe('没写完', () => {
  it('没收尾的作品块不生成作品，半截源码不进气泡，原文留着', async () => {
    const block = work('{"css":".sully-journal-root{color:red', { close: '' });
    const settled = await settleReply({ content: `先看这一版。\n\n${block}` });
    expect(settled.text).toBe('先看这一版。');
    expect(settled.attachments).toEqual([]);
    expect(settled.assets).toEqual([]);
    expect(settled.outcomes).toEqual([expect.objectContaining({ status: 'unfinished', kind: 'journal-css', title: '夜航', source: block })]);
  });

  it('前面写完的那件照常交付，只有最后一件算没写完', async () => {
    const settled = await settleReply({ content: `${file('第一章', { title: '甲' })}\n\n${file('第二', { title: '乙', close: '' })}` });
    expect(settled.attachments.map(item => item.name)).toEqual(['甲.md']);
    expect(settled.outcomes.map(item => [item.title, item.status])).toEqual([['甲', 'done'], ['乙', 'unfinished']]);
  });

  it('接口报达到输出上限：没有作品块的回复也标出来，提示指向协同自己的设置', async () => {
    const { text, outcomes: [outcome] } = await settleReply({ content: '说到一半', truncated: true });
    expect(text).toBe('说到一半');
    expect(outcome.status).toBe('unfinished');
    expect(outcome.problems!.join()).toContain('协同设置');
    expect(outcome.problems!.join()).toContain('单次最大输出');
    expect(isOutputLimitReason('length')).toBe(true);
  });

  it('断在文件里的代码块中间时，报没写完而不是写错', async () => {
    const { outcomes } = await settleReply({ content: file('安装：\n```bash\nnpm i', { close: '' }), truncated: true });
    expect(outcomes.map(item => item.status)).toEqual(['unfinished']);
  });

  it('前面写坏的那件仍是格式有误，被上限打断的是最后那段话，另记一条', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const broken = work('{"css": .a{}}');
    const plain = await settleReply({ content: `${broken}\n\n接下来我再`, truncated: true });
    expect(plain.outcomes.map(item => item.status)).toEqual(['malformed', 'unfinished']);
    expect(plain.reasons).toEqual(['内容无法解析', '达到输出上限']);
    const second = await settleReply({ content: `${broken}\n\n${file('第二', { title: '乙', close: '' })}`, truncated: true });
    expect(second.outcomes.map(item => [item.title, item.status])).toEqual([['夜航', 'malformed'], ['乙', 'unfinished']]);
    expect((await settleReply({ content: file('第二', { close: '' }) })).reasons).toEqual(['未收尾']);
  });
});

describe('正文自带代码块', () => {
  it.each([
    ['带语言的代码块', '第一步：\n```bash\nnpm install\n```\n第二步：重启。'],
    ['两个代码块', '一：\n```js\na()\n```\n再来：\n```js\nb()\n```\n完。'],
  ])('%s：标成格式有误，全文留在原文里', async (_name, body) => {
    const block = file(body);
    const settled = await settleReply({ content: `写好了。\n\n${block}` });
    expect(settled.outcomes).toHaveLength(1);
    expect(settled.outcomes[0]).toMatchObject({ status: 'malformed', title: '教程', attachmentId: settled.attachments[0].id, source: block });
    expect(settled.outcomes[0].problems).toEqual(['正文里带有代码块标记，内容可能不完整']);
    expect(settled.text).toBe('写好了。');
  });

  it.each([
    ['紧接着写', '```\nnpm install\n```'],
    ['第一行是空行', '```\n\nnpm install\n```'],
  ])('不带语言名的代码块（%s）：同样标出来', async (_name, code) => {
    const settled = await settleReply({ content: file(`第一步：\n${code}\n第二步：重启。`) });
    expect(settled.outcomes).toEqual([expect.objectContaining({ status: 'malformed', attachmentId: settled.attachments[0].id })]);
  });

  it('后面另外贴了一段不带语言名的代码，和被切断分不开：标出来，但说的话照常留在气泡里', async () => {
    const tail = '运行方法：\n```\nnpm start\n```\n有问题叫我。';
    const settled = await settleReply({ content: `${file('正文')}\n\n${tail}` });
    expect(settled.outcomes[0].status).toBe('malformed');
    expect(settled.text).toBe(tail);
  });

  it('真被切断时，最后一个围栏之后说的话仍在气泡里；拿去找工具调用的文字不含可疑部分', () => {
    const parsed = parseReplyWorks(`${file('安装：\n```bash\nsearch({"q":"x"})\n```')}\n\n看看行不行。`);
    expect(parsed.visibleText).toBe('看看行不行。');
    expect(parsed.spokenText).toBe('');
  });

  it('生成途中只拿掉作品块，后面的文字不会忽隐忽现', () => {
    const reply = `先看。\n\n${file('安装：\n```bash\nnpm i\n```\n完。')}`;
    let shown = '';
    for (let length = 1; length <= reply.length; length += 1) {
      const { visibleText } = streamingReplyText(reply.slice(0, length));
      if (reply.slice(0, length).includes('```bash\n')) { expect(visibleText.startsWith(shown)).toBe(true); shown = visibleText; }
    }
    expect(streamingReplyText('好。\n```artifact\ntitle: 甲')).toEqual({ visibleText: '好。', working: true });
  });

  it('一开头就是代码块、连半份都取不出来的，也不把剩下的摊在气泡里', async () => {
    const block = file('```js\na()\n```\n完。');
    const settled = await settleReply({ content: `写好了。\n\n${block}` });
    expect(settled.attachments).toEqual([]);
    expect(settled.outcomes).toEqual([expect.objectContaining({ status: 'malformed', source: block })]);
    expect(settled.text).toBe('写好了。');
  });

  it('文件完整、聊天正文里另有代码块时不误报', () => {
    for (const tail of ['', '\n\n运行方法：\n```bash\nnpm start\n```\n就这样。', '\n好了，你看看。']) {
      const parsed = parseReplyWorks(`${file('正文')}${tail}`);
      expect(parsed.issues, tail).toEqual([]);
      expect(parsed.visibleText).toBe(tail.trim());
    }
  });
});

describe('格式有误', () => {
  it.each([
    ['缺分隔线', '```sully-artifact\nkind: journal-css\n{"css":""}\n```'],
    ['类型不认识', work('{}', { kind: 'hologram' })],
    ['类型不认识', work('{}', { kind: 'constructor' })],
    ['内容无法解析', work('{"css": .a{}}')],
    ['内容无法解析', work('[1]')],
    ['缺源码分隔线', work('{"id":"x"}', { kind: 'custom-app' })],
    ['缺标题', '```artifact\nformat: md\n---\n正文\n```'],
    ['格式不认识', file('正文', { format: 'pptx' })],
    ['内容为空', file('')],
  ])('%s：不生成附件，写明原因，原文可查', async (reason, block) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const settled = await settleReply({ content: `给你。\n\n${block}\n\n看看合不合适。` });
    expect(settled.attachments).toEqual([]);
    expect(settled.reasons).toEqual([reason]);
    expect(settled.outcomes).toEqual([expect.objectContaining({ status: 'malformed', source: block, problems: [expect.stringMatching(/\S/)] })]);
    expect(settled.text).not.toContain('```');
    expect(settled.text).toContain('看看合不合适。');
  });

  it('原因进日志，日志里没有作品正文', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await settleReply({ content: work('{"css": 小明的秘密 "it\'s 正文" }') });
    const logged = JSON.stringify(warn.mock.calls);
    expect(logged).toContain('内容无法解析');
    expect(logged).not.toMatch(/小明|秘密|正文/);
  });
});

describe('检查与导出', () => {
  it('生成完就检查，全部问题都留下；作品照样能打开', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { outcomes: [outcome], attachments } = await settleReply({ content: work('{"css":"body{color:red}.launcher{color:red}"}') });
    expect(outcome).toMatchObject({ status: 'invalid', attachmentId: attachments[0].id });
    expect(outcome.problems!.join()).toContain('body');
    expect(outcome.problems!.join()).toContain('.launcher');
    const ok = await settleReply({ content: work('{"css":".sully-journal-root{color:red}"}') });
    expect(ok.outcomes).toEqual([expect.objectContaining({ status: 'done' })]);
    expect(ok.outcomes[0].problems).toBeUndefined();
  });

  it('PDF 排不出来时保住聊天正文、其他文件和这份的正文，可以只重试导出', async () => {
    // node 环境没有画布，PDF 必然导出失败
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const settled = await settleReply({ content: `两份都好了。\n\n${file('# 提纲')}\n\n${file('# 正文全文', { title: '报告', format: 'pdf' })}` });
    expect(settled.text).toBe('两份都好了。');
    expect(settled.attachments.map(item => item.name)).toEqual(['教程.md']);
    const failed = settled.outcomes.find(item => item.status === 'export-failed')!;
    expect(failed).toMatchObject({ title: '报告', format: 'pdf', source: '# 正文全文' });
    await expect(retryExport(failed)).rejects.toThrow();

    const { attachment, asset, outcome } = await retryExport({ ...failed, format: 'docx' });
    expect(attachment.name).toBe('报告.docx');
    expect(attachment.extractedText).toBe('# 正文全文');
    expect(asset.id).toBe(attachment.assetId);
    expect(outcome).toEqual({ id: failed.id, status: 'done', title: '报告', format: 'docx', attachmentId: attachment.id });
  });
});

it('结局统计只带写死的取值，不带标题、正文和模型写的类型名', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const replies = [
    { content: work('{"css":".sully-journal-root{color:red}"}', { title: '小明的日记' }) },
    { content: work('{}', { kind: '小明专用' }) },
    { content: file('小明的正文', { title: '小明的文件' }) },
    { content: '小明，说到一半', truncated: true },
  ];
  for (const reply of replies) trackOutcomes(await settleReply(reply));
  expect(trackEvent.mock.calls).toEqual([
    ['协同作品结局', { 类型: 'journal-css', 结局: '完成' }],
    ['协同作品结局', { 类型: 'unknown', 结局: '格式有误', 原因: '类型不认识' }],
    ['协同作品结局', { 类型: '文件', 结局: '完成' }],
    ['协同作品结局', { 类型: '回复', 结局: '未写完', 原因: '达到输出上限' }],
  ]);
});
