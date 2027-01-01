/**
 * 输入框里还没发出的文字，每个协同窗口一份。和私聊、群聊的草稿走同一套本机存储：按用户空间隔离，随备份走
 * （utils/localDocumentKeys.ts 的 isChatDraft）。待发附件是文件，记在窗口那一行，见 store.ts 的 addDraftAttachment。
 */
const draftKey = (sessionId: string): string => `collaboration_draft_${sessionId}`;

export const readCollaborationDraft = (sessionId: string): string => localStorage.getItem(draftKey(sessionId)) || '';

export const writeCollaborationDraft = (sessionId: string, text: string): void => {
  try {
    if (text.trim()) localStorage.setItem(draftKey(sessionId), text);
    else localStorage.removeItem(draftKey(sessionId));
  } catch (error) {
    // 存不下不影响继续输入和发送
    console.warn('[协同工作] 草稿未能保存', { length: text.length }, error);
  }
};
