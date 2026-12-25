import { afterEach, describe, expect, it, vi } from 'vitest';
import { DB } from './db';
import { ContextBuilder } from './context';
import { toMountedWorldbook, isWorldbookEntryActive } from './worldbook';
import type { CharacterProfile, Worldbook } from '../types';
import { readLegacyFullData } from '../test/fixtures/legacyBackupWriter';
const book = (id: string, category = '同组'): Worldbook => ({ id, title: id, content: '内容', category, createdAt: 1, updatedAt: 1, key: ['月亮'], keysecondary: ['海边'], constant: false, selective: true, selectiveLogic: 3 });
const char = (id: string, books: Worldbook[]): CharacterProfile => ({ id, name: id, avatar: '', systemPrompt: '保持人设', mountedWorldbooks: books.map(toMountedWorldbook) } as CharacterProfile);
afterEach(() => vi.restoreAllMocks());
describe('世界书库与角色缓存事务', () => {
  it('恢复开关不一致的旧包后，首次私聊请求就遵守两层开关，并保留同名的独立词条', async () => {
    const html = { ...book('stale-html'), content: '必须输出特定HTML格式', constant: true, bookDisabled: true };
    const divider = { ...book('stale-divider'), content: '停用的说明词条', constant: true, disable: true };
    const embedded = { ...book('only-in-this-card'), content: '角色自己挂载的设定', constant: true };
    const profile = char('worldbook-recovery', [{ ...html, bookDisabled: false }, { ...divider, disable: false }, embedded]);
    await DB.saveWorldbook(html);
    await DB.saveWorldbook(divider);
    await DB.saveCharacter(profile);
    const archive = JSON.parse(JSON.stringify(await readLegacyFullData()));
    await DB.deleteWorldbook(html.id);
    await DB.saveCharacter(char(profile.id, []));
    await DB.importFullData(archive, {});
    const chars = await DB.getAllCharacters(), books = await DB.getAllWorldbooks();
    const repaired = await DB.repairMountedWorldbookSwitches(chars, books);
    const restored = (await DB.getCharacter(profile.id))!;
    expect(restored.mountedWorldbooks).toEqual(repaired.get(profile.id)?.mountedWorldbooks);
    const request = await ContextBuilder.buildCharacterContext({
      scene: 'chat.private', char: restored, user: { name: '用户', avatar: '', bio: '' }, history: [],
    });
    const payload = JSON.stringify(request.messages);
    expect(payload).not.toContain(html.content);
    expect(payload).not.toContain(divider.content);
    expect(payload).toContain(embedded.content);
    expect((await DB.getAllWorldbooks()).find(w => w.id === html.id)).toEqual(html);
    expect((await DB.repairMountedWorldbookSwitches(await DB.getAllCharacters(), books)).size).toBe(0);
  });
  it('整组改名/切换保留 ID、两层关键词和部分挂载，不给未挂载角色加条目', async () => {
    const a=book('batch-a'), b=book('batch-b'), local=book('card-only');
    await DB.saveWorldbook(a); await DB.saveWorldbook(b);
    await DB.saveCharacter(char('both',[a,b,local])); await DB.saveCharacter(char('partial',[b])); await DB.saveCharacter(char('none',[]));
    await DB.mutateWorldbooks([a.id,b.id],{category:'常驻版',constant:true});
    expect((await DB.getCharacter('both'))?.mountedWorldbooks?.map(w=>w.id)).toEqual([a.id,b.id,local.id]);
    expect((await DB.getCharacter('partial'))?.mountedWorldbooks?.map(w=>w.id)).toEqual([b.id]);
    expect((await DB.getCharacter('none'))?.mountedWorldbooks).toEqual([]);
    for(const w of (await DB.getAllWorldbooks()).filter(w=>[a.id,b.id].includes(w.id))) {
      expect(w).toMatchObject({category:'常驻版',constant:true,key:['月亮'],keysecondary:['海边'],selective:true});
      expect(isWorldbookEntryActive(w,[])).toBe(true);
    }
    await DB.mutateWorldbooks([a.id,b.id],{constant:false});
    const updated=(await DB.getCharacter('both'))!.mountedWorldbooks!;
    expect(updated[2]).toEqual(toMountedWorldbook(local));
    expect(isWorldbookEntryActive(updated[0],[{content:'月亮'}])).toBe(false);
    expect(isWorldbookEntryActive(updated[0],[{content:'海边的月亮'}])).toBe(true);
  });
  it('批量删除不会因旧快照复活另一条，也不按同名分类误删角色自带条目', async () => {
    const a=book('delete-a'), b=book('delete-b'), local=book('delete-local');
    await DB.saveWorldbook(a); await DB.saveWorldbook(b); await DB.saveCharacter(char('delete-char',[a,b,local]));
    await DB.mutateWorldbooks([a.id,b.id],null);
    expect((await DB.getAllWorldbooks()).some(w=>[a.id,b.id].includes(w.id))).toBe(false);
    expect((await DB.getCharacter('delete-char'))?.mountedWorldbooks).toEqual([toMountedWorldbook(local)]);
  });
  it('角色缓存写入失败时整个事务回滚，库和挂载都保持原样', async () => {
    const a=book('abort-book');await DB.saveWorldbook(a);await DB.saveCharacter(char('abort-char',[a]));
    const original=IDBObjectStore.prototype.put;
    vi.spyOn(IDBObjectStore.prototype,'put').mockImplementation(function(this:IDBObjectStore,...args:any[]) {
      const request=(original as any).apply(this,args) as IDBRequest;
      if(this.name==='characters') request.addEventListener('success',()=>this.transaction.abort());
      return request;
    });
    await expect(DB.mutateWorldbooks([a.id],{category:'不应保存'})).rejects.toBeTruthy();
    expect((await DB.getAllWorldbooks()).find(w=>w.id===a.id)?.category).toBe(a.category);
    expect((await DB.getCharacter('abort-char'))?.mountedWorldbooks).toEqual([toMountedWorldbook(a)]);
  });
  it('整组全关与重开同步到角色挂载缓存，且保留单条词条原有的停用状态', async () => {
    const aActive = { ...book('grp-a1', '书A'), constant: true, disable: false, group: '第一组' };
    const aDivider = { ...book('grp-a2', '书A'), constant: true, disable: true, group: '第一组' };
    const bActive = { ...book('grp-b1', '书B'), constant: true, disable: false, group: '第一组' };
    for (const item of [aActive, aDivider, bActive]) await DB.saveWorldbook(item);
    await DB.saveCharacter(char('grp-char', [aActive, aDivider, bActive]));

    // 整组全关（书A + 书B）
    await DB.mutateWorldbooks([aActive.id, aDivider.id, bActive.id], { bookDisabled: true });
    let mounted = (await DB.getCharacter('grp-char'))!.mountedWorldbooks!;
    expect(mounted.every(w => !isWorldbookEntryActive(w, []))).toBe(true);
    expect(mounted.find(w => w.id === aDivider.id)?.disable).toBe(true);
    expect(mounted.find(w => w.id === aActive.id)?.disable).toBe(false);

    // 整组重开后，aActive 与 bActive 恢复生效，aDivider 仍保持单条停用
    await DB.mutateWorldbooks([aActive.id, aDivider.id, bActive.id], { bookDisabled: false });
    mounted = (await DB.getCharacter('grp-char'))!.mountedWorldbooks!;
    expect(mounted.map(w => isWorldbookEntryActive(w, []))).toEqual([true, false, true]);
  });
  it('备份 exportFullData → importFullData 完整恢复世界书外层分组与整书开关状态', async () => {
    const wb = { ...book('backup-wb-1', '奇幻设定'), constant: true, group: '跑团大组', bookDisabled: true };
    await DB.saveWorldbook(wb);
    await DB.saveCharacter(char('backup-wb-char', [wb]));

    const onDisk = JSON.parse(JSON.stringify(await readLegacyFullData()));
    await DB.deleteWorldbook(wb.id);
    await DB.saveCharacter(char('backup-wb-char', []));
    await DB.importFullData(onDisk as any, {});

    const restoredBook = (await DB.getAllWorldbooks()).find(item => item.id === wb.id);
    const restoredChar = await DB.getCharacter('backup-wb-char');
    expect(restoredBook).toMatchObject({ category: '奇幻设定', group: '跑团大组', bookDisabled: true });
    expect(restoredChar?.mountedWorldbooks?.[0]).toMatchObject({ category: '奇幻设定', group: '跑团大组', bookDisabled: true });
  });
});
