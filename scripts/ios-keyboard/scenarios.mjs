// 每种布局至少一条：外壳里的输入栏、挂在 body 上的弹窗、原生弹窗、可滚动的长页面。
// steps 依次点开，写按钮文字的开头或 css: 选择器；field 是最后要真实点按的输入框。
const app = id => `css:[data-launcher-item="${id}"] :is(button, [role=button])`;
export const SCENARIOS = [
  { name: '私聊输入栏', steps: [app('chat')], field: 'css:.sully-chat-textarea' },
  { name: '神经链接长页面', steps: [app('character'), 'Sully'], field: 'css:textarea' },
  { name: '设置密钥弹窗', steps: [app('settings'), 'API 配置', '新建预设', 'css:[data-api-secret]'], field: 'css:.api-secret-dialog input' },
  { name: '新建剧情', steps: [app('date'), '剧情', '新增第一条剧情'], field: 'css:textarea' },
  { name: '见面设置', steps: [app('date'), 'css:[title^="布置场景"]'], field: 'css:textarea[aria-label="自定义补充"]' },
  { name: '创建群聊弹窗', steps: [app('group_chat'), 'css:.sully-group-list-create'], field: 'css:[role=dialog] input' },
  { name: '新建待办', steps: [app('life_record'), 'css:[aria-label="新建待办"]'], field: 'css:[aria-label="新建待办事项"] :is(input, textarea)' },
  { name: '分享卡文字', steps: [app('character'), 'Sully', '分享 / 导出角色卡', 'css:.sully-share-settings-toggle', '文字与署名'], field: 'css:#sully-share-restrictions' },
  { name: '日记样式', steps: [app('journal'), '打开交换日记样式设置'], field: 'css:textarea' },
];
