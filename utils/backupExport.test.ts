import { describe, it, expect } from 'vitest';
import { deepCloneForExport, isPlainBackupValue, spliceJsonText, stripBackupImages } from './backupExport';

const IMG = 'data:image/png;base64,AAAA';

describe('deepCloneForExport', () => {
    it('深拷贝后改副本不影响原对象', () => {
        const src = { theme: { wallpaper: IMG, nested: { x: 1 } } };
        const copy = deepCloneForExport(src);
        copy.theme.wallpaper = 'changed';
        copy.theme.nested.x = 999;
        expect(src.theme.wallpaper).toBe(IMG);
        expect(src.theme.nested.x).toBe(1);
    });
});

describe('改字符串里嵌的 JSON', () => {
    const text = '{\n  "id": 12345678901234567890, "ratio": 1.0,\n  "note": "引号 \\" 反斜杠 \\\\", "pic" : "data:image/png;base64,AAAA",\n  "list": [ 1e3, {"pic": "blobref:img_1"}, null ],\n  "dup": 1, "dup": 2\n}\n';

    it('只替换图片，缩进、长数字、1.0、转义和重复的键一字不动', () => {
        expect(stripBackupImages(text)).toBe(text.replace('data:image/png;base64,AAAA', '').replace('blobref:img_1', ''));
    });

    it('没有变化时原样返回；值的类型变了就换那一处，键变了换那一个对象', () => {
        const before = JSON.parse(text);
        expect(spliceJsonText(text, before, structuredClone(before))).toBe(text);
        expect(spliceJsonText(text, before, { ...before, pic: { file: 'a' } })).toBe(text.replace('"data:image/png;base64,AAAA"', '{"file":"a"}'));
        expect(spliceJsonText('[ {"a": 1.0}, 2.0 ]', [{ a: 1 }, 2], [{ b: 1 }, 2])).toBe('[ {"b":1}, 2.0 ]');
        expect(spliceJsonText(' {} ', {}, [])).toBe(' [] ');
    });
});

it('只有不含图片、日期、二进制和素材编号的值才原样写进多用户包，嵌在 JSON 字符串里的也算', () => {
    for (const value of ['普通文字', '[ 1, 2 ]', '{"card":"value"}', { content: '你好', metadata: { read: true, items: [1, null, undefined] } }]) expect(isPlainBackupValue(value)).toBe(true);
    for (const value of ['some blobref:img_1', '{"image":"data:image/png;base64,A"}', '{"model":{"assetId":"x"}}', { assetId: 'shared' }, { a: [{ at: new Date(0) }] },
        { file: new Blob(['x']) }, { attachment: new Uint8Array(4) }, new ArrayBuffer(4)]) expect(isPlainBackupValue(value)).toBe(false);
});
