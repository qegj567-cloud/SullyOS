/** 「＋」面板功能按钮上 data-chat-action 的取值与对应功能，私聊和群聊共用。源码里的取值由 chatWhitebox.test.ts 核对。 */
export const CHAT_ACTIONS = {
  collaboration:'协同工作', meetup:'见面', transfer:'转账', 'red-packet':'红包', poke:'戳一戳', image:'相册', games:'小游戏', settings:'设置', reroll:'重新生成',
  schedule:'日程与情绪', 'away-message':'离开后消息', 'active-message':'主动消息', mcd:'麦当劳', luckin:'瑞一杯', html:'HTML 模式', thinking:'展示思考',
  decoration:'聊天装扮', archive:'记忆归档', 'memory-link':'对话校准', favorites:'收藏', records:'聊天记录管理', voice:'发语音',
} as const;
