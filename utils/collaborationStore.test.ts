import { describe, expect, it, vi } from 'vitest';
import { CollaborationStore, deleteCollaborationSpace, openCollaborationSpace } from '../features/collaboration/store';
import { spaceDatabaseName } from './userSpaces';
import type { CollaborationMessage, CollaborationSession } from '../features/collaboration/types';
import { DEFAULT_COLLABORATION_SETTINGS } from '../features/collaboration/types';

describe('collaboration file library and backup', () => {
  it('deletes message rows while retaining their canonical files for ChatApp deliveries', async () => {
    const stamp = Date.now();
    const charId = `collab-message-delete-char-${stamp}`;
    const session: CollaborationSession = {
      id: `collab-message-delete-session-${stamp}`,
      charId,
      title: '消息删除测试',
      mode: 'focused',
      createdAt: stamp,
      updatedAt: stamp,
    };
    const assetId = `collab-message-delete-asset-${stamp}`;
    const message: CollaborationMessage = {
      id: `collab-message-delete-message-${stamp}`,
      sessionId: session.id,
      role: 'assistant',
      content: '文件做好了。',
      createdAt: stamp,
      attachments: [{
        id: `collab-message-delete-attachment-${stamp}`,
        assetId,
        kind: 'artifact',
        name: '仍可打开.pdf',
        mimeType: 'application/pdf',
        size: 4,
        createdAt: stamp,
        format: 'pdf',
      }],
    };

    await CollaborationStore.saveSession(session);
    await CollaborationStore.saveMessage(message);
    await CollaborationStore.saveAsset({ id: assetId, blob: new Blob(['keep'], { type: 'application/pdf' }), createdAt: stamp });
    await CollaborationStore.deleteMessages([message.id]);

    expect(await CollaborationStore.listMessages(session.id)).toEqual([]);
    expect((await CollaborationStore.getAsset(assetId))?.size).toBe(4);
    expect(await CollaborationStore.listLibraryFiles(charId)).toEqual([]);
  });

  it('deletes the canonical file and restores the sidecar database from backup', async () => {
    const stamp = Date.now();
    const charId = `collab-store-char-${stamp}`;
    const session: CollaborationSession = {
      id: `collab-store-session-${stamp}`,
      charId,
      title: '测试协同',
      mode: 'focused',
      createdAt: stamp,
      updatedAt: stamp,
    };
    const assetId = `collab-store-asset-${stamp}`;
    const message: CollaborationMessage = {
      id: `collab-store-message-${stamp}`,
      sessionId: session.id,
      role: 'assistant',
      content: '文件做好了。',
      createdAt: stamp,
      attachments: [{
        id: `collab-store-attachment-${stamp}`,
        assetId,
        kind: 'artifact',
        name: '测试文件.pdf',
        mimeType: 'application/pdf',
        size: 4,
        createdAt: stamp,
        format: 'pdf',
      }],
    };

    await CollaborationStore.saveSession(session);
    await CollaborationStore.saveMessage(message);
    await CollaborationStore.saveAsset({ id: assetId, blob: new Blob(['test'], { type: 'application/pdf' }), createdAt: stamp });
    await CollaborationStore.saveSettings({ ...DEFAULT_COLLABORATION_SETTINGS, updatedAt: stamp });

    // 旧备份的协同一节恢复时的样子
    const snapshot = { sessions: [session], messages: [message], categories: [], settings: await CollaborationStore.loadSettings(),
      assets: [{ id: assetId, blob: new Blob(['test'], { type: 'application/pdf' }), createdAt: stamp }] };

    await CollaborationStore.deleteLibraryFile(assetId);
    expect(await CollaborationStore.getAsset(assetId)).toBeNull();
    expect((await CollaborationStore.listMessages(session.id))[0]?.attachments).toBeUndefined();
    expect(await CollaborationStore.listLibraryFiles(charId)).toEqual([]);

    await CollaborationStore.importBackup(snapshot, { replaceAssets: true });
    expect((await CollaborationStore.listSessions(charId))[0]?.id).toBe(session.id);
    expect((await CollaborationStore.listLibraryFiles(charId))[0]?.assetId).toBe(assetId);
    expect((await CollaborationStore.getAsset(assetId))?.size).toBe(4);
  });
});

describe('协同库版本比代码新', () => {
  it('不带版本号打开，里面的窗口还读得到', async () => {
    const spaceId = 'u_newer_collab', name = spaceDatabaseName('SullyOS_Collaboration', spaceId);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const newer = await new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(name, 99);
      request.onupgradeneeded = () => { request.result.createObjectStore('sessions', { keyPath: 'id' }).put({ id: 's1', title: '还在' }); };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    newer.close();

    const db = await openCollaborationSpace(spaceId);
    expect(db.version).toBe(99);
    const row = await new Promise<any>(resolve => {
      const request = db.transaction('sessions').objectStore('sessions').get('s1');
      request.onsuccess = () => resolve(request.result);
    });
    expect(row.title).toBe('还在');
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    await deleteCollaborationSpace(spaceId);
  });
});

describe('待发附件', () => {
  const seed = async (id: string) => {
    await CollaborationStore.saveSession({ id, charId: `char-${id}`, title: '窗口', mode: 'focused', createdAt: 1, updatedAt: 1 });
    const attachment = { id: `a-${id}`, assetId: `asset-${id}`, kind: 'source' as const, name: '资料.txt', mimeType: 'text/plain', size: 2, createdAt: 1, extractedText: '资料' };
    await CollaborationStore.addDraftAttachment(id, attachment, new Blob(['资料'], { type: 'text/plain' }));
    return attachment;
  };
  const session = async (id: string) => (await CollaborationStore.listSessions(`char-${id}`))[0];

  it('选好就存下，不混进文件库；移除时连文件一起删', async () => {
    const attachment = await seed('draft-1');
    expect((await session('draft-1')).draftAttachments).toEqual([attachment]);
    expect(await CollaborationStore.getAsset(attachment.assetId)).not.toBeNull();
    expect(await CollaborationStore.listLibraryFiles('char-draft-1')).toEqual([]);
    await CollaborationStore.removeDraftAttachment('draft-1', attachment.assetId);
    expect((await session('draft-1')).draftAttachments).toEqual([]);
    expect(await CollaborationStore.getAsset(attachment.assetId)).toBeNull();
  });

  it('删除窗口时，没发出的附件一起清掉；已经发出的文件留着', async () => {
    const attachment = await seed('draft-2');
    await CollaborationStore.saveAsset({ id: 'asset-sent', blob: new Blob(['x']), createdAt: 1 });
    await CollaborationStore.saveMessage({ id: 'sent', sessionId: 'draft-2', role: 'user', content: '', createdAt: 1, attachments: [{ ...attachment, id: 'b', assetId: 'asset-sent' }] });
    await CollaborationStore.deleteSession('draft-2');
    expect(await session('draft-2')).toBeUndefined();
    expect(await CollaborationStore.getAsset(attachment.assetId)).toBeNull();
    expect(await CollaborationStore.getAsset('asset-sent')).not.toBeNull();
  });

  it('窗口已经删除时不留下文件', async () => {
    const attachment = { id: 'a', assetId: 'asset-late', kind: 'source' as const, name: 'x', mimeType: 'text/plain', size: 1, createdAt: 1 };
    expect(await CollaborationStore.addDraftAttachment('no-such-session', attachment, new Blob(['x']))).toBeUndefined();
    expect(await CollaborationStore.getAsset('asset-late')).toBeNull();
  });
});
