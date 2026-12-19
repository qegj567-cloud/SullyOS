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
