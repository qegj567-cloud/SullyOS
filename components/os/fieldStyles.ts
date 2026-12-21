// 系统页的输入框、下拉、多行输入共用这一套样式：白底、细边、聚焦时主题色描边。
// 标签用小号加字距的样式，放在输入框上方。必填项没填好时给输入框加 aria-invalid，描边变红。见 docs/ui-conventions.md「输入框」。
export const FIELD_CLASS =
  'w-full min-h-[44px] rounded-2xl bg-white px-4 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 shadow-sm ring-1 ring-slate-200 outline-none transition focus:ring-[1.5px] focus:ring-primary-text aria-[invalid=true]:ring-[1.5px] aria-[invalid=true]:ring-red-500 disabled:opacity-50';

export const FIELD_LABEL_CLASS = 'mb-1.5 ml-1 block text-[11px] font-bold tracking-[0.12em] text-slate-500';

export const FIELD_HELP_CLASS = 'mt-1.5 mx-1 text-xs leading-relaxed text-slate-500';

// 卡片里的一个小节标题（如「角色语音引擎」），下面接说明文字或选项列表。
export const SECTION_HEADING_CLASS = 'text-sm font-semibold text-slate-700';

// 折叠行：上方一道细分隔线，标题在左、箭头在右，整行可点。<details> 的 summary 或普通按钮都用这个。
export const COLLAPSE_ROW_CLASS = 'flex w-full min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 text-left text-[13px] font-semibold text-slate-600 [&::-webkit-details-marker]:hidden';

// 设置分区卡片（设计系统 SettingsCard）：一张卡片是一个白色的面，里面只有行，行与行之间一条细线，不再套带描边的小框。
// 卡片头放在卡片里面；没有头的卡片，第一行不画上分隔线。见 docs/ui-conventions.md 第三节控件表。
export const CARD_CLASS = 'rounded-3xl border border-slate-200/80 bg-[#fffefe] px-4 shadow-[0_8px_24px_rgba(15,23,42,0.05)]';
export const CARD_HEADER_CLASS = 'flex min-h-[48px] items-center justify-between gap-3 py-2.5';
export const CARD_TITLE_CLASS = 'text-[15px] font-bold leading-5 text-slate-700';
export const CARD_META_CLASS = 'shrink-0 text-xs text-slate-500';
// 行：左边标题和可选说明，右边放开关、数值、计数或进入下一级的箭头（CaretRight，slate-400）。整行可点时用 button 加 w-full text-left。
export const ROW_CLASS = 'flex min-h-[48px] w-full items-center gap-3 border-t border-slate-100 py-2.5 text-left first:border-t-0';
export const ROW_TITLE_CLASS = 'block text-sm font-semibold leading-5 text-slate-700';
export const ROW_SUB_CLASS = 'mt-0.5 block text-xs leading-[18px] text-slate-500';
// 卡片外、卡片下方的补充说明（会删数据、会花钱、会发给模型这类才写）。
export const CARD_CAPTION_CLASS = 'mx-1 mt-2 text-xs leading-[18px] text-slate-500';
// 行内的小按钮（刷新、调整、重新检查），属于次要操作一档。
export const INLINE_BUTTON_CLASS = 'inline-flex min-h-[36px] shrink-0 items-center justify-center gap-1 rounded-xl bg-slate-100 px-3 text-[13px] font-bold text-slate-600 transition-colors hover:bg-slate-200 disabled:opacity-50';
// 提示块：浅底、无描边，放在卡片里或卡片之间。文字里的换行原样显示（报错原因一条一行）。
export const CALLOUT_DANGER_CLASS = 'whitespace-pre-line rounded-2xl bg-red-50 px-4 py-3 text-[13px] leading-5 text-red-700';
export const CALLOUT_WARNING_CLASS = 'whitespace-pre-line rounded-2xl bg-orange-50 px-4 py-3 text-[13px] leading-5 text-orange-800';
export const CALLOUT_INFO_CLASS = 'whitespace-pre-line rounded-2xl bg-slate-50 px-4 py-3 text-[13px] leading-5 text-slate-600';
