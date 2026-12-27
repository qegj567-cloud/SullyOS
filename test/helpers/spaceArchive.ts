/** 看一份刚导出的备份里到底有什么。 */
import { openBackupZip } from '../../utils/backupZipReader';

export async function readSpaceArchive(file: Blob) {
    const zip = await openBackupZip(file);
    try {
        const texts = new Map<string, string>();
        for (const entry of Object.values(zip.files)) if (!entry.dir && /\.(?:json|txt)$/.test(entry.name)) texts.set(entry.name, await entry.async('string'));
        const manifest = JSON.parse(texts.get('user-spaces.json')!);
        return {
            manifest,
            /** 包里所有文字内容，用来查某段内容在不在。 */
            text: [...texts.values()].join('\n'),
            rows: (store: string, space = 0): any[] => (manifest.spaces[space].stores[store] ?? []).flatMap((path: string) => JSON.parse(texts.get(path)!)),
        };
    } finally { await zip.close(); }
}
