import { afterEach, expect, it, vi } from 'vitest';
import { addWhiteboxPreset, applyWhiteboxPresets, migrateLegacyWhiteboxPresets, WHITEBOX_PRESETS } from './legacyWhiteboxPresets';

const key = 'sully_chrome_css_presets_v1';
const blue = { name: '同名', code: 'body{color:blue}' };
const red = { ...blue, code: 'body{color:red}' };
const extra = { ...blue, swatch: '#ffffff', note: '旧收藏信息' };
const legacy = JSON.stringify([blue, blue, red, extra]);

function storeWith(value: unknown) {
    return {
        getAssetRaw: vi.fn(async (_id: string) => value),
        saveAssetRaw: vi.fn(async (_id: string, next: unknown) => { value = next; }),
    };
}

afterEach(() => localStorage.removeItem(key));

it('白框旧副本只折叠与资产完全相同的项，核对落盘后才清理', async () => {
    localStorage.setItem(key, legacy);
    const store = storeWith([red, blue]);
    const expected = [red, blue, blue, extra];
    expect(await migrateLegacyWhiteboxPresets(store)).toEqual(expected);
    expect(store.saveAssetRaw).toHaveBeenCalledWith(WHITEBOX_PRESETS, expected);
    expect(localStorage.getItem(key)).toBeNull();
    expect(await migrateLegacyWhiteboxPresets(store)).toEqual(expected);
    localStorage.setItem(key, legacy); // 模拟资产已提交，旧副本清理前关闭了页面。
    expect(await migrateLegacyWhiteboxPresets(store)).toEqual(expected);
    expect(store.saveAssetRaw).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(key)).toBeNull();
});

it('没有资产记录时也能迁移，删除后不再从旧副本复活', async () => {
    localStorage.setItem(key, JSON.stringify([red]));
    const store = storeWith(null);
    expect(await migrateLegacyWhiteboxPresets(store)).toEqual([red]);
    await store.saveAssetRaw(WHITEBOX_PRESETS, []);
    expect(await migrateLegacyWhiteboxPresets(store)).toEqual([]);
    expect(localStorage.getItem(key)).toBeNull();
});

it.each(['{', '{}', '[null]', '[{"name":"缺失代码"}]'])('旧白框数据受损时保留两边的原文 %s', async raw => {
    localStorage.setItem(key, raw);
    const store = storeWith([red]);
    await expect(migrateLegacyWhiteboxPresets(store)).rejects.toThrow();
    expect(localStorage.getItem(key)).toBe(raw);
    expect(store.saveAssetRaw).not.toHaveBeenCalled();
});

it('写入失败、回读不符或另一页面更新时都不清理旧副本', async () => {
    localStorage.setItem(key, legacy);
    const store = storeWith(null);
    store.saveAssetRaw.mockRejectedValueOnce(Error('quota')).mockResolvedValueOnce(undefined);
    await expect(migrateLegacyWhiteboxPresets(store)).rejects.toThrow('quota');
    expect(localStorage.getItem(key)).toBe(legacy);
    await expect(migrateLegacyWhiteboxPresets(store)).rejects.toThrow('校验失败');
    expect(localStorage.getItem(key)).toBe(legacy);
    store.getAssetRaw.mockResolvedValueOnce(null).mockImplementationOnce(async () => {
        localStorage.setItem(key, JSON.stringify([red]));
        return JSON.parse(legacy);
    });
    await expect(migrateLegacyWhiteboxPresets(store)).rejects.toThrow('已变化');
    expect(localStorage.getItem(key)).toBe(JSON.stringify([red]));
});

it('编辑器仍能替换唯一同名项，导入和另存时不合并其他同名版本', () => {
    const other = { ...red, name: '另一套' };
    expect(applyWhiteboxPresets([blue], [red])).toEqual([red]);
    expect(applyWhiteboxPresets([red, blue], [other])).toEqual([red, blue, other]);
    expect(applyWhiteboxPresets([red, blue], [extra])).toEqual([red, blue, extra]);
    expect(applyWhiteboxPresets([blue], [blue, red])).toEqual([blue, red]);
});

it('收进一份白框：同名的其他版本都留着，不截断；内容相同的不重复收', async () => {
    const many = Array.from({ length: 70 }, (_, index) => ({ name: `收藏${index}`, code: `.a${index}{}` }));
    const store = storeWith([blue, ...many]);
    await addWhiteboxPreset(store, { name: '同名', code: 'body{color:green}' });
    expect(await store.getAssetRaw(WHITEBOX_PRESETS)).toEqual([{ name: '同名', code: 'body{color:green}' }, blue, ...many]);
    await addWhiteboxPreset(store, { name: '同名', code: 'body{color:green}', swatch: '#fff' });
    expect(store.saveAssetRaw).toHaveBeenCalledTimes(1);
});

it('收藏读取失败或格式不对时如实失败，什么都不写', async () => {
    const broken = storeWith(null);
    broken.getAssetRaw.mockRejectedValue(new Error('数据库读取失败'));
    await expect(addWhiteboxPreset(broken, blue)).rejects.toThrow('数据库读取失败');
    const invalid = storeWith([{ name: 1 }]);
    await expect(addWhiteboxPreset(invalid, blue)).rejects.toThrow('格式无效');
    expect(broken.saveAssetRaw).not.toHaveBeenCalled();
    expect(invalid.saveAssetRaw).not.toHaveBeenCalled();
});
