// 系统页的输入框、下拉、多行输入共用这一套样式：白底、细边、聚焦时主题色描边。
// 标签用小号加字距的样式，放在输入框上方。见 docs/ui-conventions.md「输入框」。
export const FIELD_CLASS =
  'w-full min-h-[44px] rounded-2xl bg-white px-4 py-2.5 text-sm text-slate-800 placeholder:text-slate-400 shadow-sm ring-1 ring-slate-200 outline-none transition focus:ring-[1.5px] focus:ring-primary-text disabled:opacity-50';

export const FIELD_LABEL_CLASS = 'mb-1.5 ml-1 block text-[11px] font-bold tracking-[0.12em] text-slate-500';

export const FIELD_HELP_CLASS = 'mt-1.5 mx-1 text-xs leading-relaxed text-slate-500';
