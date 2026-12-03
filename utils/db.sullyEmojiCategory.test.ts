import { describe, it, expect } from 'vitest';
import { DB } from './db';
import { BUILTIN_SULLY_ID } from './sullyIdentity';

// 「Sully 专属」表情分类只给内置 Sully 看：首装直接绑定，老用户补绑一次，
// 用户自己改过可见范围的不动；删掉 Sully 后由残留清理连分类一起删。
const SULLY_CATEGORY_ID = 'cat_sully_exclusive';
const sullyCategory = async () => (await DB.getEmojiCategories()).find(c => c.id === SULLY_CATEGORY_ID);

describe('Sully 专属表情分类绑定给内置 Sully', () => {
  it('首次安装建出的分类只给 Sully 看', async () => {
    await DB.initializeEmojiData();
    expect((await sullyCategory())?.allowedCharacterIds).toEqual([BUILTIN_SULLY_ID]);
  });

  it('老用户没改过范围的分类补绑 Sully，改过的保持原样', async () => {
    await DB.saveCharacter({ id: BUILTIN_SULLY_ID, name: 'Sully' } as any);
    // 旧版建出的分类：没有可见范围字段
    await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false });
    await DB.initializeEmojiData();
    expect((await sullyCategory())?.allowedCharacterIds).toEqual([BUILTIN_SULLY_ID]);

    // 用户在表情管理里设成「所有角色可用」：再跑也不覆盖
    await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false, personalOnly: false, allowedCharacterIds: [] });
    await DB.initializeEmojiData();
    expect((await sullyCategory())?.allowedCharacterIds).toEqual([]);

    // 旧路径设成所有角色可见时名单是 undefined，但带着 personalOnly，同样不覆盖
    await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false, personalOnly: false });
    await DB.initializeEmojiData();
    expect((await sullyCategory())?.allowedCharacterIds).toBeUndefined();
  });

  it('Sully 已被删掉的老用户不补绑，分类照常可见', async () => {
    await DB.deleteCharacter(BUILTIN_SULLY_ID);
    await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false });
    await DB.initializeEmojiData();
    expect((await sullyCategory())?.allowedCharacterIds).toBeUndefined();
  });

  it('删掉 Sully 后残留清理连分类和表情一起删', async () => {
    await DB.saveEmojiCategory({ id: SULLY_CATEGORY_ID, name: 'Sully 专属', isSystem: false, allowedCharacterIds: [BUILTIN_SULLY_ID] });
    await DB.saveEmoji('Sully晚安', 'url-night', SULLY_CATEGORY_ID);
    const report = await DB.cleanupEmojiResidue(['someone-else']);
    expect(report.removedCategories.map(c => c.id)).toEqual([SULLY_CATEGORY_ID]);
    expect(await sullyCategory()).toBeUndefined();
    expect((await DB.getEmojis()).some(e => e.categoryId === SULLY_CATEGORY_ID)).toBe(false);
  });
});
