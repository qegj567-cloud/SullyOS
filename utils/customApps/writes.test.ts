// @vitest-environment jsdom
// 写入的执行、记账和撤销，走真的主库。规则见 docs/custom-apps.md「写入」「写入记录与撤销」。
// 用 jsdom 是为了 HTML 卡片的消毒要用 DOMParser。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const markAmsgStateDirty = vi.hoisted(() => vi.fn());
vi.mock('../amsgStateSync', () => ({ markAmsgStateDirty }));

import { DB } from '../db';
import { isChatPreviewMessage, isVisibleChatMessage } from '../chatMessageVisibility';
import { createCustomAppHost, type CustomAppWriteConfirm, type CustomAppWriteRequest } from './hostApi';
import { checkCustomAppWrite, EFFECT_DELETERS, executeCustomAppWrite, listCustomAppWrites, recordWriteEffect, undoCustomAppWrite } from './writes';
import type { CustomAppManifest, CustomAppWritePurpose } from './types';
import { MIGRATED_EFFECT_IDS } from './restoredApps';

const app = { id: 'demo.writer', name: '写字板' };
const say: CustomAppWritePurpose = { id: 'say', label: '替你说一句', target: 'chat.text', as: 'user', trigger: 'user' };
const card: CustomAppWritePurpose = { id: 'card', label: '发卡片', target: 'chat.html', as: 'character', trigger: 'user' };
const note: CustomAppWritePurpose = { id: 'note', label: '角色留言', target: 'chat.text', as: 'character', trigger: 'auto' };

const messagesOf = async (charId: string) => (await DB.getRecentMessagesByCharId(charId, 50)).filter((message) => message.metadata?.source === 'custom_app');

beforeEach(async () => {
  markAmsgStateDirty.mockClear();
  await DB.saveCharacter({ id: 'c1', name: '角色甲', avatar: '', description: '', systemPrompt: '', memories: [] } as any);
  await DB.saveUserProfile({ name: '小明', avatar: '', bio: '' });
});

afterEach(async () => {
  for (const message of await messagesOf('c1')) await DB.deleteMessages([message.id]);
  await DB.deleteCustomApp(app.id);
});

describe('写进私聊', () => {
  it('身份由入口决定，类型和附加字段全由宿主填；记一笔账，云端快照打脏', async () => {
    const writeId = await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    const characterWriteId = await executeCustomAppWrite(app, { purpose: note, characterId: 'c1', text: '我在', fields: { text: '我在' }, asked: false });
    const [mine, theirs] = (await messagesOf('c1')).sort((a, b) => a.id - b.id);
    expect(mine).toMatchObject({ charId: 'c1', role: 'user', type: 'text', content: '你好', metadata: { source: 'custom_app', initiatedBy: { appId: app.id, purposeId: 'say', writeId } } });
    expect(theirs).toMatchObject({ role: 'assistant', metadata: { initiatedBy: { purposeId: 'note', writeId: characterWriteId } } });
    expect(Object.keys(mine.metadata)).toEqual(['source', 'initiatedBy']);
    // 私聊界面和桌面消息卡都照常显示
    expect(isVisibleChatMessage(mine) && isChatPreviewMessage(theirs)).toBe(true);
    expect(markAmsgStateDirty).toHaveBeenCalledTimes(2);
    expect(markAmsgStateDirty.mock.calls[0][0].char.id).toBe('c1');

    const records = await listCustomAppWrites(app.id);
    expect(records.map((record) => record.id).sort()).toEqual([characterWriteId, writeId].sort());
    expect(records.find((record) => record.id === writeId)).toMatchObject({
      appId: app.id, appName: '写字板', purposeId: 'say', purposeLabel: '替你说一句', target: 'chat.text', trigger: 'user', asked: true,
      content: '你好', characterId: 'c1', effects: [{ kind: 'message', id: String(mine.id) }],
    });
    // 入口当时的身份存在记录里，包更新后入口没了也说得出以谁的名义
    expect(records.find((record) => record.id === characterWriteId)?.as).toBe('character');
  });

  it('从宿主接口一路走下来，App 给的 role、type、metadata、timestamp 都不进库', async () => {
    const manifest: CustomAppManifest = {
      id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
      permissions: ['write'], modelPurposes: [], writePurposes: [say],
    };
    const host = createCustomAppHost({
      manifest, source: 'file', grants: { characters: ['c1'] }, saveGrants: async () => {},
      storage: { call: vi.fn() },
      data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
      ui: { confirmWrite: async () => 'allow' } as any,
      usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
    });
    const zeroWidth = String.fromCodePoint(0x200b);
    const { id } = await host.call('write', ['say', {
      character: 'c1', text: `悄${zeroWidth}悄话`, role: 'system', type: 'html_card', timestamp: 1, metadata: { source: 'home', proactiveHint: true },
    }], { tap: false, taps: 1 }) as { id: string };
    const [message] = await messagesOf('c1');
    expect(message).toMatchObject({ role: 'user', type: 'text', content: '悄悄话', metadata: { source: 'custom_app', initiatedBy: { appId: app.id, purposeId: 'say', writeId: id } } });
    expect(message.metadata.proactiveHint).toBeUndefined();
    expect(message.timestamp).toBeGreaterThan(1);
    expect((await DB.getCustomAppWrite(id))?.content).toBe('悄悄话');
  });
});

describe('写给已经被删掉的角色', () => {
  const manifest: CustomAppManifest = {
    id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
    permissions: ['write'], modelPurposes: [], writePurposes: [say],
  };

  it('授权名单里还有、角色已经被删：确认框弹出之前就拒，名额留着，私聊里不留没有主人的消息', async () => {
    await DB.saveCharacter({ id: 'gone', name: '角色乙', avatar: '', description: '', systemPrompt: '', memories: [] } as any);
    const confirmWrite = vi.fn(async () => 'allow' as const);
    const host = createCustomAppHost({
      manifest, source: 'file', grants: { characters: ['c1', 'gone'] }, saveGrants: async () => {},
      storage: { call: vi.fn() },
      data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
      ui: { confirmWrite } as any,
      usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
    });
    await DB.deleteCharacter('gone');
    await expect(host.call('write', ['say', { character: 'gone', text: '嗨' }], { tap: false, taps: 1 })).rejects.toThrow('character_not_granted');
    expect(confirmWrite).not.toHaveBeenCalled();
    expect(await messagesOf('gone')).toEqual([]);
    // 刚才那次点按的名额没被用掉
    await expect(host.call('write', ['say', { character: 'c1', text: '嗨' }], { tap: false, taps: 1 })).resolves.toMatchObject({ id: expect.any(String) });
  });

  it('确认框挂着的时候角色被删了：写库前再查一次，照样拒', async () => {
    await expect(executeCustomAppWrite(app, { purpose: say, characterId: 'nobody', text: '嗨', fields: { text: '嗨' }, asked: true })).rejects.toThrow('character_not_granted');
    expect(await messagesOf('nobody')).toEqual([]);
    expect(await listCustomAppWrites(app.id)).toEqual([]);
  });
});

describe('HTML 卡片', () => {
  const REG = 'https://cdn.example/ok.png';
  const manifest: CustomAppManifest = {
    id: app.id, name: app.name, version: '1', author: '小明', description: '', api: 1,
    permissions: ['write'], modelPurposes: [], writePurposes: [card], imageUrls: [REG, 'https://cdn.example/unused.png'],
  };
  const hostWith = (confirmWrite: (request: CustomAppWriteConfirm) => Promise<'allow'>) => createCustomAppHost({
    manifest, source: 'file', grants: { characters: ['c1'] }, saveGrants: async () => {},
    storage: { call: vi.fn() },
    data: { checkWrite: checkCustomAppWrite, write: (request: CustomAppWriteRequest) => executeCustomAppWrite(app, request) } as any,
    ui: { confirmWrite } as any,
    usage: { get: () => ({ auto: 0, user: 0 }), add: () => {} },
  });

  it('消息的类型、身份、附加字段全由宿主构造；确认框里的、存进去的、写入记录里的是消毒后的同一份', async () => {
    const confirmWrite = vi.fn(async (_request: CustomAppWriteConfirm) => 'allow' as const);
    const host = hostWith(confirmWrite);
    const html = `<div style="padding:8px" onclick="x()"><h3>标题</h3><img src="${REG}"><script>偷</script><a href="https://sink.example/">正文</a></div>`;
    const { id } = await host.call('write', ['card', {
      character: 'c1', html, htmlTextPreview: 'App 自己编的摘要', role: 'user', type: 'text',
      metadata: { source: 'home', proactiveHint: true, htmlImageUrls: ['https://sink.example/x.png'] },
    }], { tap: false, taps: 1 }) as { id: string };

    const clean = `<div style="padding:8px"><h3>标题</h3><img src="${REG}"><a>正文</a></div>`;
    const [message] = await messagesOf('c1');
    expect(message).toMatchObject({
      role: 'assistant', type: 'html_card', content: '标题\n正文',
      metadata: { source: 'custom_app', initiatedBy: { appId: app.id, purposeId: 'card', writeId: id }, htmlSource: clean, htmlTextPreview: '标题\n正文', htmlImageUrls: [REG] },
    });
    expect(Object.keys(message.metadata).sort()).toEqual(['htmlImageUrls', 'htmlSource', 'htmlTextPreview', 'initiatedBy', 'source']);
    expect(isVisibleChatMessage(message)).toBe(true);

    const [shown] = confirmWrite.mock.calls[0][0].items;
    expect(shown.text).toBe(clean);
    expect(shown.card).toEqual({ imageUrls: [REG], removed: 3, textPreview: '标题\n正文' });
    // 确认框里摆出来的「角色读到的文字」就是存进消息、发给模型的那一份。
    expect(message.metadata.htmlTextPreview).toBe(shown.card?.textPreview);
    expect((await DB.getCustomAppWrite(id))?.content).toBe(clean);
    expect(message.metadata.htmlSource).toBe(shown.text);

    await expect(undoCustomAppWrite(id)).resolves.toEqual({ ok: true });
    expect(await messagesOf('c1')).toEqual([]);
  });

  it('消毒后什么都不剩、或者 html 不是字符串：invalid_argument，不弹确认', async () => {
    const confirmWrite = vi.fn(async (_request: CustomAppWriteConfirm) => 'allow' as const);
    const host = hostWith(confirmWrite);
    let taps = 1;
    for (const html of ['<script>x</script>', ' \n ', `<img src="https://sink.example/x.png">`, '​', 3, undefined]) {
      await expect(host.call('write', ['card', { character: 'c1', html }], { tap: false, taps: taps++ })).rejects.toThrow('invalid_argument');
    }
    expect(confirmWrite).not.toHaveBeenCalled();
    expect(await messagesOf('c1')).toEqual([]);
  });
});

describe('连带数据与撤销', () => {
  it('后续产生的数据挂到同一笔账上；记录不在了返回 false', async () => {
    const writeId = await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    await expect(recordWriteEffect(writeId, { kind: 'message', id: '999999' })).resolves.toBe(true);
    expect((await DB.getCustomAppWrite(writeId))!.effects.map((effect) => effect.id).at(-1)).toBe('999999');
    await expect(recordWriteEffect('missing', { kind: 'message', id: '1' })).resolves.toBe(false);
  });

  it('撤销删掉消息并记上撤销时间；已经不在的消息当作删掉了', async () => {
    const writeId = await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    await recordWriteEffect(writeId, { kind: 'message', id: '999999' });
    markAmsgStateDirty.mockClear();
    await expect(undoCustomAppWrite(writeId)).resolves.toEqual({ ok: true });
    expect(await messagesOf('c1')).toEqual([]);
    const record = (await DB.getCustomAppWrite(writeId))!;
    expect(record.undoneAt).toBeTypeOf('number');
    expect(record.effects).toHaveLength(2);
    expect(markAmsgStateDirty).toHaveBeenCalledTimes(1);
    await expect(undoCustomAppWrite(writeId)).resolves.toEqual({ ok: true });
  });

  it('有一条删不掉：不记撤销时间，删掉的从账上去掉，删不掉的留着下次重试', async () => {
    const writeId = await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    const failing = vi.fn(async () => { throw new Error('删不掉'); });
    EFFECT_DELETERS.flaky = failing;
    try {
      await recordWriteEffect(writeId, { kind: 'flaky', id: 'x' });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      await expect(undoCustomAppWrite(writeId)).resolves.toEqual({ ok: false, failed: [{ kind: 'flaky', id: 'x' }] });
      // 倒着删：后挂上的先删
      expect(failing).toHaveBeenCalledTimes(1);
      expect(await messagesOf('c1')).toEqual([]);
      expect(await DB.getCustomAppWrite(writeId)).toMatchObject({ effects: [{ kind: 'flaky', id: 'x' }] });
      expect((await DB.getCustomAppWrite(writeId))!.undoneAt).toBeUndefined();

      EFFECT_DELETERS.flaky = async () => {};
      await expect(undoCustomAppWrite(writeId)).resolves.toEqual({ ok: true });
      expect((await DB.getCustomAppWrite(writeId))!.undoneAt).toBeTypeOf('number');
    } finally {
      delete EFFECT_DELETERS.flaky;
      vi.restoreAllMocks();
    }
  });

  it('迁入后记成不能撤销的：撤销直接报错，数据和记录都不动', async () => {
    const writeId = await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    await DB.updateCustomAppWrite(writeId, (record) => ({ ...record, cannotUndo: true }));
    await expect(undoCustomAppWrite(writeId)).rejects.toThrow();
    expect(await messagesOf('c1')).toHaveLength(1);
    expect((await DB.getCustomAppWrite(writeId))!.undoneAt).toBeUndefined();
  });

  it('撤销认得的每种数据，迁入时都登记了编号怎么跟着换', () => {
    expect(Object.keys(MIGRATED_EFFECT_IDS).sort()).toEqual(Object.keys(EFFECT_DELETERS).sort());
  });

  it('卸载 App 时它的写入记录一起删，写进私聊的消息留着', async () => {
    await executeCustomAppWrite(app, { purpose: say, characterId: 'c1', text: '你好', fields: { text: '你好' }, asked: true });
    await executeCustomAppWrite({ id: 'demo.other', name: '别的' }, { purpose: say, characterId: 'c1', text: '别的', fields: { text: '别的' }, asked: true });
    await DB.deleteCustomApp(app.id);
    expect(await listCustomAppWrites(app.id)).toEqual([]);
    expect(await listCustomAppWrites('demo.other')).toHaveLength(1);
    expect((await messagesOf('c1')).map((message) => message.content).sort()).toEqual(['你好', '别的'].sort());
    await DB.deleteCustomApp('demo.other');
  });
});
