import { describe, expect, it } from 'vitest';
import { CollaborationStore } from '../features/collaboration/store';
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
