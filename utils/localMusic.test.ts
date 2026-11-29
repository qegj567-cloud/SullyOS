import { afterEach, describe, expect, it } from 'vitest';
import {
    deleteLocalTrack, importLocalTracks, listLocalTracks, localTrackToSong, readLocalTrackFile, trackNameFromFile,
} from './localMusic';

// fake-indexeddb 由 test-setup.ts 注入。

afterEach(async () => {
    for (const t of await listLocalTracks()) await deleteLocalTrack(t.id);
});

describe('本地曲库', () => {
    it('曲名取文件名去掉扩展名', () => {
        expect(trackNameFromFile('晴天.mp3')).toBe('晴天');
        expect(trackNameFromFile('a.b.flac')).toBe('a.b');
        expect(trackNameFromFile('没有扩展名')).toBe('没有扩展名');
        expect(trackNameFromFile('.mp3')).toBe('.mp3');
    });

    it('导入后按选择顺序列出，文件原样取回，非音频跳过', async () => {
        const added = await importLocalTracks([
            new File(['aaa'], '第一首.mp3', { type: 'audio/mpeg' }),
            new File(['not audio'], '封面.jpg', { type: 'image/jpeg' }),
            new File(['bb'], '第二首.m4a', { type: '' }),
        ]);
        expect(added.map(t => t.name)).toEqual(['第一首', '第二首']);

        const listed = await listLocalTracks();
        expect(listed.map(t => t.name)).toEqual(['第一首', '第二首']);
        expect(listed.every(t => t.id < 0)).toBe(true);
        expect(listed[0]).not.toHaveProperty('file');

        const file = await readLocalTrackFile(listed[0].id);
        expect(file).toBeInstanceOf(Blob);
        expect(await file!.text()).toBe('aaa');
        expect(file!.type).toBe('audio/mpeg');

        const song = localTrackToSong(listed[0]);
        expect(song).toMatchObject({ id: listed[0].id, name: '第一首', local: true, localFileId: listed[0].id });
    });

    it('删除同时移除曲目和文件，不影响其他曲目', async () => {
        const [a, b] = await importLocalTracks([
            new File(['1'], 'a.mp3', { type: 'audio/mpeg' }),
            new File(['2'], 'b.mp3', { type: 'audio/mpeg' }),
        ]);
        await deleteLocalTrack(a.id);
        expect((await listLocalTracks()).map(t => t.id)).toEqual([b.id]);
        expect(await readLocalTrackFile(a.id)).toBeUndefined();
        expect(await (await readLocalTrackFile(b.id))!.text()).toBe('2');
    });
});
