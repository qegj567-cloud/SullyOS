import type { CharacterProfile } from '../../types';
import { DB } from '../../utils/db';
import { loadCharacterContextRange } from '../../utils/chatContextRange';
import type { CollaborationChatContextChoice, CollaborationMessage, CollaborationTransferMessage } from './types';

/** Always read storage at send time; never borrow Chat's paginated UI snapshot. */
export const loadCollaborationChatHistory = async (character: CharacterProfile, choice: CollaborationChatContextChoice) => {
  const current = await DB.getCharacter(character.id) || character;
  if (choice === 0) return { character: current, messages: [] };
  const range = await loadCharacterContextRange(current);
  const privateMessages = range.messages.filter(message => message.charId === current.id && !message.groupId);
  return { character: current, messages: choice === 'configured' ? privateMessages : privateMessages.slice(-choice) };
};

const transferText = (message: CollaborationMessage): string => [message.content, ...(message.attachments || []).map(attachment =>
  `[文件：${attachment.name}]${attachment.extractedText ? `\n${attachment.extractedText}` : ''}`,
)].filter(Boolean).join('\n\n');

/** 有没有能转发的正文或附件。只有状态卡片（未写完、格式有误）的回复没有，不列进选择页。 */
export const canTransferMessage = (message: CollaborationMessage): boolean => (
  (message.role === 'user' || message.role === 'assistant') && !!transferText(message).trim()
);

export const selectCollaborationTransfer = (
  messages: CollaborationMessage[], sessionId: string, selectedIds: Set<string>,
): CollaborationTransferMessage[] => messages
  .filter(message => message.sessionId === sessionId && selectedIds.has(message.id) && canTransferMessage(message))
  .map(message => ({
    role: message.role as 'user' | 'assistant',
    type: 'text' as const,
    content: transferText(message),
    timestamp: message.createdAt,
  }));
