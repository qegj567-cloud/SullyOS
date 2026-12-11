import React, { useState } from 'react';
import { Question } from '@phosphor-icons/react';
import type { ChatInputPreferences } from '../../utils/chatInputPreferences';
import { packageHas } from '../../utils/iosPackage';
import Switch from '../os/Switch';

interface ChatInputSettingsProps {
    value: ChatInputPreferences;
    onChange: (value: ChatInputPreferences) => void;
    scope?: 'private' | 'group';
}

const ChatInputSettings: React.FC<ChatInputSettingsProps> = ({ value, onChange, scope = 'private' }) => {
    const [openHelp, setOpenHelp] = useState<keyof ChatInputPreferences | null>(null);
    return (
        <div className="space-y-1">
            <p className="mb-2 text-[10px] text-slate-400">{scope === 'group' ? '这些输入习惯与私聊共用' : '发送方式和表情联想与群聊共用，语音键和链接设置用于私聊'}</p>
            {([
                {
                    key: 'sendButtonGenerates',
                    label: '发送按钮代替生成按钮',
                    help: '开启后，不用够右上角的闪电了。输入框里有光标时，右下角发文字；点一下聊天空白处，右下角就变成闪电，让对方回复已发送的消息。只收起键盘可能还留着光标，点一下空白处就好。没发出的草稿会保留。',
                },
                {
                    key: 'enterToSend',
                    label: '回车发送文字',
                    help: '开启时，按回车发送文字，Shift + 回车换行；关闭时，回车只换行，点发送按钮发出文字。输入法选字时按回车不会误发。',
                },
                {
                    key: 'autoReply',
                    label: '发完后自动生成回复',
                    help: '发过文字、图片或表情后，等输入框没有草稿和光标、加号等底部面板全部收起，再等 2 秒让对方回复。继续输入、打开面板或发送新消息，就重新等待。倒计时可以取消。' + (scope === 'group' ? '群聊沿用本群的导演或轮询模式；退出群聊会取消等待。' : ''),
                },
                {
                    key: 'emojiSuggestions',
                    label: '表情包智能匹配',
                    help: '输入框里只有“抱”时，会联想名称里有“抱”的表情包，点击候选即可发送，并清空输入框。输入框里还有其他文字时不联想。私聊匹配当前角色可见的所有分类，群聊匹配群聊表情库的所有分类。两者共用开关，默认关闭。',
                },
                {
                    key: 'voiceInMenuOnly', label: '语音键只放在＋里',
                    help: '开启后，输入框会腾出麦克风的位置。要发语音，点「＋」翻到最后一页。关闭后也可以直接点输入框里的麦克风。',
                },
                {
                    key: 'linkCards', label: '分享链接自动转卡片（私聊）',
                    help: '自动解析抖音、网易云等网页分享链接。关闭后原文和链接直接发给角色，可交给你配置的 MCP 处理；小红书由下面的独立开关控制。卡片也会保留原链接和附带文字。',
                },
                {
                    key: 'xhsCards', label: '小红书链接自动转卡片（私聊）',
                    help: packageHas('xiaohongshu') ? '独立识别小红书官网和 xhslink.com / xhslink.cn 分享链接。关闭后直接发送原文；不影响角色主动浏览小红书的配置。' : '独立识别小红书官网和 xhslink.com / xhslink.cn 分享链接。关闭后直接发送原文。',
                },
            ] as const).filter(item => scope === 'private' || !['voiceInMenuOnly', 'linkCards', 'xhsCards'].includes(item.key)).map(({ key, label, help }) => (
                <div key={key}>
                    <div className="flex items-center gap-1">
                        <div className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-3 text-xs font-bold text-slate-600">
                            <span>{label}</span>
                            <Switch
                                size="sm"
                                aria-label={label}
                                checked={key === 'linkCards' || key === 'xhsCards' ? value[key] !== false : value[key] === true}
                                onChange={next => onChange({ ...value, [key]: next })}
                            />
                        </div>
                        <button
                            type="button"
                            aria-label={`${label}说明`}
                            aria-expanded={openHelp === key}
                            aria-controls={`chat-input-help-${key}`}
                            onClick={() => setOpenHelp(openHelp === key ? null : key)}
                            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-full hover:bg-slate-100 ${openHelp === key ? 'text-primary' : 'text-slate-400'}`}
                        >
                            <Question size={18} weight="bold" />
                        </button>
                    </div>
                    <p id={`chat-input-help-${key}`} hidden={openHelp !== key} className="rounded-xl bg-slate-50 px-3 py-2 text-[11px] leading-relaxed text-slate-500">{help}</p>
                </div>
            ))}
        </div>
    );
};

export default ChatInputSettings;
