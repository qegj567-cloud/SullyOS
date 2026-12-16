// 自定义 App 写进私聊的消息怎么认。设计见 docs/custom-apps.md「写入」。
// 以角色名义写的那种也是 role: 'assistant'，但它不是模型的输出：重新生成、本轮校准、自动合成语音、思维链挂靠这些
// 按「模型刚说的一轮」认消息的地方都用 isModelReply，不能只看 role。来源标记由 writes.ts 写私聊时填。
export const CUSTOM_APP_MESSAGE_SOURCE = 'custom_app';

type MessageLike = { role: string; metadata?: { source?: unknown } | null };

export const isCustomAppMessage = (message: MessageLike): boolean => message.metadata?.source === CUSTOM_APP_MESSAGE_SOURCE;

/** 模型说的话：角色发言里去掉自定义 App 以角色名义写进来的。 */
export const isModelReply = (message: MessageLike): boolean => message.role === 'assistant' && !isCustomAppMessage(message);
