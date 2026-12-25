import { expect, it } from 'vitest';
import { openCollaborationSpace } from '../features/collaboration/store';
import { readSpaceArchive } from '../test/helpers/spaceArchive';
import type { BackupMissingAsset } from './backupMissingAssets';
import { exportUserSpaces } from './userSpaceBackup';
import { commitSpaceRows, readSpaceStore } from './userSpaceData';

it('协同附件只剩记录、内容已丢时，备份照常导出其余附件，并列进缺失清单', async () => {
    const db = await openCollaborationSpace('default');
    await commitSpaceRows(db, { assets: [{ id: 'lost', blob: null, createdAt: 1 }, { id: 'kept', blob: new Blob(['file'], { type: 'image/png' }), createdAt: 123 }] }, true);
    let missing: BackupMissingAsset[] = [];
    const pack = await readSpaceArchive(await exportUserSpaces('full', 'current', undefined, undefined, items => { missing = items; }));
    expect(missing).toEqual([expect.objectContaining({ id: 'collaboration:lost' })]);
    expect(pack.manifest.missingAssets).toEqual(missing);
    expect(pack.rows('collab_assets').map(row => [row.id, !!row.blob])).toEqual([['kept', true], ['lost', false]]);
    expect((await readSpaceStore(db, 'assets')).find(row => row.id === 'lost')).toMatchObject({ blob: null });
});
