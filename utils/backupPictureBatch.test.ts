import JSZip from 'jszip';
import {expect, it, vi} from 'vitest';
import {hashBlob} from '@rei-standard/blob-store';
import {openSpaceDB, DB} from './db';
import {restoreSharedPictures, sharedBlobId} from './sharedBlobPool';
import { restoreAssetFilesInPlace, restoreBlobsFromZip, readBlobsIndex } from './backupBlobs';
import { BackupCorruptError, createDamagedPictureGuard, openLegacyBackup, pendingBackupField } from './backupFormat';
import {openBackupZip} from './backupZipReader';
import {readSpaceStore} from './userSpaceData';
import { writeBlobsToZip, writeV2Backup } from '../test/fixtures/legacyBackupWriter';

it('合并写入保留相同字节的每个别名、类型和原首选编号，重导不覆盖冲突素材', async () => {
    const rows = ['a','b','c','d'].map((key,i) => ({id:'b_batch_'+key,
        blob:new Blob([i === 1 ? 'same' : i === 0 ? 'same' : key],{type:i ? 'image/png' : 'image/webp'})}));
    const source = new JSZip();
    await writeBlobsToZip(source, rows.map(x=>'blobref:'+x.id), async ref=>rows.find(x=>ref.endsWith(x.id))!.blob);
    const zip = await openBackupZip(await source.generateAsync({type:'blob'}));
    try {
        const single = vi.fn(async()=>{throw Error('unexpected single write');});
        const write = vi.fn(restoreSharedPictures);
        const restore = async()=>restoreBlobsFromZip(zip,await readBlobsIndex(zip),single,{restoreBatch:write});
        expect(await restore()).toBe(4);
        expect(write).toHaveBeenCalledOnce();
        expect(await restore()).toBe(4);
        const db = await openSpaceDB('default');
        const canonical = sharedBlobId(await hashBlob(rows[0].blob));
        expect((await readSpaceStore(db,'blob_assets')).find(item=>item.id===canonical)?.preferredId).toBe(rows[0].id);
        await expect(restoreSharedPictures([
            {id:'b_new_uncommitted',blob:rows[0].blob},{id:rows[1].id,blob:new Blob(['diff'])},
        ])).rejects.toThrow('不能覆盖');
        expect(await DB.getBlobAsset('b_new_uncommitted')).toBeNull();
        for(const row of rows) {
            const actual=await DB.getBlobAsset(row.id);
            expect(actual?.type).toBe(row.blob.type);
            expect(await actual?.text()).toBe(await row.blob.text());
        }
    } finally {await zip.close();}
});

it('小图并读按原顺序回填，损坏的路径保留，大图和未知大小单独读',async()=>{
    const groups:string[][]=[];
    const names=['a','b','c','d','large','unknown','last'];
    const root=names.map(id=>'assets/'+id+'.png');
    let pending=0;
    const zip={file:(path:string)=>({
        uncompressedSize:path.includes('unknown')?undefined:path.includes('large')?2000000:256*1024,
        async:async()=>{
            if(!pending++)groups.push([]);
            groups[groups.length-1].push(path);
            await Promise.resolve();pending--;
            if(path.endsWith('/b.png'))throw new BackupCorruptError('invalid');
            return 'AQID';
        },
    })};
    const damaged:string[]=[];
    const completed:string[]=[];
    const guard=createDamagedPictureGuard({file:()=>null,verify:async()=>{}});
    await restoreAssetFilesInPlace(zip,root,{skipDamaged:guard,onDamaged:name=>damaged.push(name),onRestored:name=>completed.push(name)});
    expect(groups.map(group=>group.length)).toEqual([4,1,1,1]);
    expect(completed).toEqual(names.filter(x=>x!=='b').map(x=>x+'.png'));
    expect(damaged).toEqual(['b.png']);
    expect(root[1]).toBe('assets/b.png');
    expect(root[6]).toBe('data:image/png;base64,AQID');
});

it('相册分片直接写入，按展开后的字节拆批，整合包只清一次，补图不覆盖点评',async()=>{
    const db=await openSpaceDB('default');
    const rows=Array.from({length:6},(_,i)=>({id:'photo'+i,charId:'c',timestamp:i,url:'assets/'+i+'.png',review:'old'}));
    async function restore(media:boolean) {
        const source=new JSZip();
        await writeV2Backup(source,{galleryImages:structuredClone(rows),...(media?{collaborationBackupMode:'media_only'}:{})},
            {limits:{maxItems:3,maxLen:51200,hardMaxLen:65536}});
        const zip=await openBackupZip(await source.generateAsync({type:'blob'}));
        const sizes:number[]=[];
        try{
            const data=await openLegacyBackup(zip);
            const field=pendingBackupField(data.galleryImages)!;
            expect(field.pages).toBeDefined();
            field.read=async()=>{throw Error('不能一次读取整本相册');};
            await DB.importFullData(data as any,{
                backupAssetSize:path=>path==='assets/1.png'?3*1024*1024:10,
                beforeWrite:async (items,label)=>{
                    if(label!=='相册图片')return;
                    sizes.push(items.length);
                    for(const row of items)row.url='data:image/png;base64,AQID';
                },
            });
        } finally {await zip.close();}
        return sizes;
    }
    expect(await restore(false)).toEqual([1,1,1,3]);
    expect(await readSpaceStore(db,'gallery')).toHaveLength(6);
    const tx=db.transaction('gallery','readwrite');
    tx.objectStore('gallery').put({...rows[1],review:'new',url:''});
    tx.objectStore('gallery').delete(rows[2].id);
    await new Promise<void>((ok,no)=>{tx.oncomplete=()=>ok();tx.onabort=()=>no(tx.error);});
    await restore(true);
    const pictures=await readSpaceStore(db,'gallery');
    expect(pictures).toHaveLength(5);
    expect(pictures[1]).toMatchObject({review:'new',url:'data:image/png;base64,AQID'});
});
