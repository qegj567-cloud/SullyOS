/** 协同的草稿、作品结局和「使用前的样式」都是用户内容：随整合备份恢复成导出时的样子，按用户空间隔离。 */
import { beforeEach, expect, it } from 'vitest';
import { CollaborationStore } from '../features/collaboration/store';
import { readCollaborationDraft, writeCollaborationDraft } from '../features/collaboration/draft';
import { loadGlobalStyleBefore } from '../features/collaboration/styleBefore';
import { DEFAULT_COLLABORATION_SETTINGS, type CollaborationMessage, type CollaborationSession } from '../features/collaboration/types';
import { DB, openSpaceDB } from './db';
import { openBackupZip } from './backupZipReader';
import { canMigrateLocalKey } from './independentUserRemap';
import { isChatDraft } from './localDocumentKeys';
import { commitSpaceRows } from './userSpaceData';
import { exportUserSpaces, importUserSpaces, privateLocalExcluded } from './userSpaceBackup';
import { isSharedSpaceKey, saveUserSpaces } from './userSpaces';

const DRAFT_KEY = 'collaboration_draft_s1';
const draftText = ' {"content":"像 JSON 的草稿"} ';
const styleBefore = { fields: { thinkingChainCustomCss: '.sully-psyche-card{color:red}' }, applied: { outfit: '1:a', background: '1:b', profile: '1:c', independent: ['psyche'], following: [] } };
const globalBefore = { 'journal-css': { applied: '1:b', value: { customCss: '.sully-journal-root{}' }, whitebox: { rules: '.sully-journal-root{color:red}', base: '1:d' } } };
const session: CollaborationSession = {
  id: 's1', charId: 'c1', title: '窗口', mode: 'focused', createdAt: 1, updatedAt: 1,
};
const attachment = { id: 'a', assetId: 'asset-draft', kind: 'source' as const, name: '资料.txt', mimeType: 'text/plain', size: 6, createdAt: 1, extractedText: '资料' };
const message: CollaborationMessage = {
  id: 'm1', sessionId: 's1', role: 'assistant', content: '给你。', createdAt: 2, attachments: [],
  outcomes: [{ id: 'o', status: 'export-failed', title: '报告', format: 'pdf', source: '# 全文' }, { id: 'p', status: 'unfinished', problems: ['作品没有写到结尾'], source: '半份' }],
};

const wipe = async () => {
  localStorage.clear();
  saveUserSpaces([{ id: 'default', name: '小明' }]);
  const db = await openSpaceDB('default');
  await commitSpaceRows(db, Object.fromEntries(Array.from(db.objectStoreNames).filter(name => name !== 'blob_assets').map(name => [name, []])), true);
  await CollaborationStore.importBackup({ sessions: [], messages: [], assets: [], settings: DEFAULT_COLLABORATION_SETTINGS }, { replaceAssets: true });
};
beforeEach(wipe);

it('草稿键按用户空间隔离，进备份，也随迁入独立用户带走', () => {
  expect(isChatDraft(DRAFT_KEY)).toBe(true);
  expect(isSharedSpaceKey(DRAFT_KEY)).toBe(false);
  expect(privateLocalExcluded(DRAFT_KEY)).toBe(false);
  expect(canMigrateLocalKey(DRAFT_KEY)).toBe(true);
});

it('整合备份恢复后与导出时一致', async () => {
  await commitSpaceRows(await openSpaceDB('default'), { characters: [{ id: 'c1', name: '阿澈', collabStyleBefore: styleBefore }] }, false);
  await DB.saveAssetRaw('collab_style_before', globalBefore);
  await CollaborationStore.saveSession(session);
  await CollaborationStore.addDraftAttachment('s1', attachment, new Blob(['资料'], { type: 'text/plain' }));
  await CollaborationStore.saveMessage(message);
  await CollaborationStore.saveSettings({ ...DEFAULT_COLLABORATION_SETTINGS, maxOutputTokens: 32000 });
  writeCollaborationDraft('s1', draftText);
  const blob = await exportUserSpaces('full', 'all');

  await wipe();
  expect(readCollaborationDraft('s1')).toBe('');
  const zip = await openBackupZip(blob);
  try { await importUserSpaces(zip, false); } finally { await zip.close(); }

  expect(localStorage.getItem(DRAFT_KEY)).toBe(draftText);
  expect((await CollaborationStore.listSessions('c1'))[0].draftAttachments).toEqual([attachment]);
  expect(await (await CollaborationStore.getAsset('asset-draft'))!.text()).toBe('资料');
  expect((await CollaborationStore.listMessages('s1'))[0].outcomes).toEqual(message.outcomes);
  expect((await DB.getCharacter('c1'))!.collabStyleBefore).toEqual(styleBefore);
  expect(await loadGlobalStyleBefore()).toEqual(globalBefore);
  expect((await CollaborationStore.loadSettings()).maxOutputTokens).toBe(32000);
});
