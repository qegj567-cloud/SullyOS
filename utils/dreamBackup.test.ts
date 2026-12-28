import { expect, it } from 'vitest';
import JSZip from 'jszip';
import { openSpaceDB } from './db';
import { exportUserSpaces, importUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';
import { readSpaceLocal, saveUserSpaces } from './userSpaces';
import { nextPrinting } from '../apps/dream/dreamLayout';

it.each([['text_only','current'],['full','all'],['media_only','current']] as const)(
    '梦境剧本及两期收藏：%s / %s', async (mode, scope) => {
        localStorage.clear();
        saveUserSpaces([{ id: 'default', name: '梦境' }]);
        const db = await openSpaceDB('default');
        const key = 'os_dream_collection';
        const collection = { ocean: { firstAt: 1, count: 3 }, nested: { firstAt: 2, count: 1 } };
        localStorage.setItem(key, JSON.stringify(collection));
        const fragments = [{kind:'dialogue',lines:['雨在外面','雨在里面']}];
        const log = { id: 'dream-1', timestamp: 1, archetype: 'nested', fragmentsCount: 1,
            script: { archetype: 'nested', fragments, printing: nextPrinting('nested') } };
        await commitSpaceRows(db, { characters: [{id:'dreamer',name:'梦者',dreamLogs:[log]}] }, true);
        const zip = await JSZip.loadAsync(await (await exportUserSpaces(mode, scope)).arrayBuffer());
        if (mode === 'media_only') {
            localStorage.setItem(key, '{}');
            await commitSpaceRows(db, {characters:[{id:'dreamer',name:'梦者',dreamLogs:[]}]}, true);
            await importUserSpaces(zip);
            expect(localStorage.getItem(key)).toBe('{}');
            expect((await readSpaceStore(db,'characters'))[0].dreamLogs).toEqual([]);
        } else {
            const [imported] = await importUserSpaces(zip, false, { asNewUsers:true });
            expect(JSON.parse(readSpaceLocal(imported.id)[key])).toEqual(collection);
            const restored = await readSpaceStore(await openSpaceDB(imported.id),'characters');
            expect(restored[0].dreamLogs).toEqual([log]);
        }
    }
);
