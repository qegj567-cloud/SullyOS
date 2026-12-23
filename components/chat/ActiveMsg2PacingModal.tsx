import React, { useEffect, useState } from 'react';
import Modal, { MODAL_PRIMARY_BUTTON_CLASS } from '../os/Modal';
import Switch from '../os/Switch';
import SettingsDetailPage from '../settings/SettingsDetailPage';
import { CARD_CAPTION_CLASS, CARD_CLASS, CARD_TITLE_CLASS, FIELD_CLASS, ROW_SUB_CLASS, ROW_TITLE_CLASS } from '../os/fieldStyles';
import {
  type AmsgPacingSettings,
  DEFAULT_MAX_ACTIVE_TASKS,
  DEFAULT_MAX_UNANSWERED_SENDS,
  DEFAULT_MIN_SEND_GAP_MINUTES,
  DEFAULT_RECURRING_STOP_AFTER,
  describeMinutes,
  MAX_ACTIVE_TASKS_CEILING,
  resolveAmsgLimits,
} from '../../utils/amsgLimits';

/**
 * 「主动频率」：用户给这个角色定的几条上限（主动消息 2.0 面板里点「调整」打开）。
 *
 * 单独成一页、自带保存按钮：这几项跟「新建任务」那张表单不是一回事，挤在一起的话，
 * 底部按钮只能是「新建任务」，改个上限就得顺手建一条任务才存得下来。
 *
 * 文案只说「会怎样」，不讲实现：用户要知道的是「到了上限会跳过、不补发」「你手动排的
 * 算不算」，不需要知道这些闸在哪一层拦。
 */

interface ActiveMsg2PacingModalProps {
  isOpen: boolean;
  fullPage?: boolean;
  onClose: () => void;
  /** 当前保存着的设置（没设的项 = 用默认值）。 */
  initial: AmsgPacingSettings;
  /** TA 现在排着几次每天/每周重复的消息（关掉「可以排重复的」时会一起取消）。 */
  selfRecurringTaskCount: number;
  /** 保存。返回 true 关掉这一页；false 表示没存成、留在原处（调用方负责提示）。 */
  onSubmit: (next: AmsgPacingSettings) => Promise<boolean>;
}

/** 下拉框的值：'' = 跟默认值走（存 undefined），其余是数字的字符串。 */
type SelectValue = string;

const toSelect = (value: number | undefined): SelectValue => (value === undefined ? '' : String(value));
const fromSelect = (value: SelectValue): number | undefined => (value === '' ? undefined : Number(value));

const range = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => from + i);

const GAP_OPTIONS = [5, 10, 20, 30, 60, 120, 180];
const DAILY_CAP_OPTIONS = [1, 2, 3, 5, 8, 10, 15, 20, 30];

// 整页时下拉放在行右侧，定宽省出左边给标题；FIELD_CLASS 的左右留白对这个宽度太大，收窄一点。
// 弹窗里放不下标题加下拉，下拉换到标题下方占满整宽。
const selectClass = `${FIELD_CLASS} shrink-0 !px-3`;
// 卡片里的一行：标题和右侧控件同一行，说明和警告在下面占满整宽。
const ITEM_CLASS = 'border-t border-slate-100 py-3 first:border-t-0';
const ITEM_HEAD_CLASS = 'flex min-h-[44px] items-center justify-between gap-3';
const WARNING_CLASS = 'mt-1 text-xs leading-[18px] text-orange-700';

const Field: React.FC<{ label: string; hint: string; children: React.ReactNode; warning?: string | null; stacked: boolean }> = ({
  label, hint, children, warning, stacked,
}) => (
  <div className={`${ITEM_CLASS} sully-chat-dialog-item`}>
    <label className={stacked ? 'flex flex-col gap-2' : `${ITEM_HEAD_CLASS} [&>select]:!w-[140px]`}><span className={`${ROW_TITLE_CLASS} min-w-0 sully-chat-dialog-item-title`}>{label}</span>{children}</label>
    <p className={`${ROW_SUB_CLASS} sully-chat-dialog-item-desc`}>{hint}</p>
    {warning ? <p className={`${WARNING_CLASS} sully-chat-dialog-note`}>{warning}</p> : null}
  </div>
);

const ActiveMsg2PacingModal: React.FC<ActiveMsg2PacingModalProps> = ({
  isOpen, fullPage = false, onClose, initial, selfRecurringTaskCount, onSubmit,
}) => {
  const [maxUnanswered, setMaxUnanswered] = useState<SelectValue>('');
  const [minGap, setMinGap] = useState<SelectValue>('');
  const [dailyCap, setDailyCap] = useState<SelectValue>('');
  const [recurringStop, setRecurringStop] = useState<SelectValue>('');
  const [maxTasks, setMaxTasks] = useState<SelectValue>('');
  const [allowRecurring, setAllowRecurring] = useState(false);
  const [allowForce, setAllowForce] = useState(false);
  const [saving, setSaving] = useState(false);

  // 每次打开都从保存值重新填：上次没保存就关掉的改动不该留着。只认「打开」这一下：
  // initial 跟着角色配置走，这一页开着时角色在聊天里排了条任务，配置对象就换了一个，
  // 跟着它重填的话用户正在改的几项会被悄悄冲掉。
  useEffect(() => {
    if (!isOpen) return;
    const resolved = resolveAmsgLimits(initial);
    setMaxUnanswered(toSelect(initial.maxUnansweredSends));
    setMinGap(toSelect(initial.minSendGapMinutes));
    // 每日上限的 0 和「没设」是同一个意思（不限），下拉里只留一个「不限」。
    setDailyCap(initial.dailySendCap ? String(initial.dailySendCap) : '');
    setRecurringStop(toSelect(initial.recurringStopAfter));
    setMaxTasks(toSelect(initial.maxActiveTasks));
    setAllowRecurring(resolved.allowSelfRecurring);
    setAllowForce(resolved.allowSelfForce);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const wasAllowingRecurring = resolveAmsgLimits(initial).allowSelfRecurring;
  const willCancelRecurring = wasAllowingRecurring && !allowRecurring && selfRecurringTaskCount > 0;

  const handleSave = async () => {
    setSaving(true);
    try {
      const closed = await onSubmit({
        maxUnansweredSends: fromSelect(maxUnanswered),
        minSendGapMinutes: fromSelect(minGap),
        dailySendCap: fromSelect(dailyCap),
        recurringStopAfter: fromSelect(recurringStop),
        maxActiveTasks: fromSelect(maxTasks),
        allowSelfRecurring: allowRecurring,
        allowSelfForce: allowForce,
      });
      if (closed) onClose();
    } finally {
      setSaving(false);
    }
  };

  const Panel = fullPage ? SettingsDetailPage : Modal;
  // 弹窗的滚动区会把卡片投影裁成一道硬边，弹窗里的卡片只留描边。
  const cardClass = fullPage ? CARD_CLASS : `${CARD_CLASS} shadow-none`;
  return (
    <Panel
      isOpen={isOpen}
      chatDialog="active-pacing"
      title="主动频率"
      onClose={() => { if (!fullPage || !saving) onClose(); }}
      footer={(
        <button onClick={() => void handleSave()} disabled={saving} className={`${MODAL_PRIMARY_BUTTON_CLASS} sully-chat-dialog-primary`}>
          {saving ? '保存中…' : '保存'}
        </button>
      )}
    >
      <div className="space-y-4">
        <p className={`${CARD_CAPTION_CLASS} !mt-0 sully-chat-dialog-desc`}>
          以下设置仅针对 TA 主动发来的消息，不包含正常聊天中 TA 的回复。
        </p>

        <section className={`${cardClass} sully-chat-dialog-section`} aria-label="联系频率">

          <Field
            stacked={!fullPage}
            label="未回复时主动联系"
            hint="一次联系可包含多条消息；你回复后重新计数。达到上限后，TA 自己安排的后续联系会跳过、不补发；你手动安排的不受此项限制。"
            warning={maxUnanswered === '0' ? '选择不限后，你未回复时 TA 可持续联系你，每次均会消耗 API 额度。' : null}
          >
            <select value={maxUnanswered} onChange={(e) => setMaxUnanswered(e.target.value)} className={`${selectClass} sully-chat-dialog-input`}>
              <option value="">默认（{DEFAULT_MAX_UNANSWERED_SENDS} 次）</option>
              {range(1, 10).map((n) => <option key={n} value={String(n)}>{n} 次</option>)}
              <option value="0">不限</option>
            </select>
          </Field>

          <Field
            stacked={!fullPage}
            label="两次联系至少间隔"
            hint="仅限制 TA 自己安排的联系，避免连续刷屏。"
          >
            <select value={minGap} onChange={(e) => setMinGap(e.target.value)} className={`${selectClass} sully-chat-dialog-input`}>
              <option value="">默认（{describeMinutes(DEFAULT_MIN_SEND_GAP_MINUTES)}）</option>
              {GAP_OPTIONS.map((m) => <option key={m} value={String(m)}>{describeMinutes(m)}</option>)}
              <option value="0">不限制</option>
            </select>
          </Field>

          <Field
            stacked={!fullPage}
            label="每天最多联系"
            hint="包含你手动安排的消息（固定内容除外）。达到上限后，当天剩余的会跳过、不补发，次日重新计数。"
          >
            <select value={dailyCap} onChange={(e) => setDailyCap(e.target.value)} className={`${selectClass} sully-chat-dialog-input`}>
              <option value="">不限（默认）</option>
              {DAILY_CAP_OPTIONS.map((n) => <option key={n} value={String(n)}>{n} 次</option>)}
            </select>
          </Field>

          <Field
            stacked={!fullPage}
            label="重复消息未回暂停"
            hint="对每天、每周重复的消息生效，包含你手动安排的消息（固定内容除外）。暂停后，你回复任意消息即可恢复。"
          >
            <select value={recurringStop} onChange={(e) => setRecurringStop(e.target.value)} className={`${selectClass} sully-chat-dialog-input`}>
              <option value="">默认（{DEFAULT_RECURRING_STOP_AFTER} 次）</option>
              {range(1, 10).map((n) => <option key={n} value={String(n)}>{n} 次</option>)}
              <option value="0">不暂停</option>
            </select>
          </Field>

          <Field
            stacked={!fullPage}
            label="最多同时安排"
            hint="你和 TA 安排的消息共用此名额，每天、每周重复的仅计一次。"
          >
            <select value={maxTasks} onChange={(e) => setMaxTasks(e.target.value)} className={`${selectClass} sully-chat-dialog-input`}>
              <option value="">默认（{DEFAULT_MAX_ACTIVE_TASKS} 次）</option>
              {range(1, MAX_ACTIVE_TASKS_CEILING).map((n) => <option key={n} value={String(n)}>{n} 次</option>)}
            </select>
          </Field>
        </section>

        <section className={`${cardClass} sully-chat-dialog-section`} aria-label="TA 的排程权限">
          <div className="py-3">
            <h4 className={`${CARD_TITLE_CLASS} sully-chat-dialog-section-title`}>TA 可安排的消息</h4>
            <p className={`${ROW_SUB_CLASS} sully-chat-dialog-section-desc`}>仅限制 TA 自己安排的消息。</p>
          </div>

          <div className={`${ITEM_CLASS} sully-chat-dialog-item`}>
            <div className={ITEM_HEAD_CLASS}>
              <span className={`${ROW_TITLE_CLASS} min-w-0 sully-chat-dialog-item-title`}>允许每天／每周重复</span>
              <Switch size="sm" className="sully-chat-dialog-switch" aria-label="允许每天／每周重复" checked={allowRecurring} onChange={next => setAllowRecurring(next)} />
            </div>
            <p className={`${ROW_SUB_CLASS} sully-chat-dialog-item-desc`}>关闭时，TA 仅可安排一次性的消息。</p>
              {willCancelRecurring ? (
                <p className={`${WARNING_CLASS} sully-chat-dialog-note`}>
                  TA 已安排 {selfRecurringTaskCount} 次重复消息，保存后将一并取消。
                </p>
              ) : null}
          </div>

          <div className={`${ITEM_CLASS} sully-chat-dialog-item`}>
            <div className={ITEM_HEAD_CLASS}>
              <span className={`${ROW_TITLE_CLASS} min-w-0 sully-chat-dialog-item-title`}>允许到点必发</span>
              <Switch size="sm" className="sully-chat-dialog-switch" aria-label="允许到点必发" checked={allowForce} onChange={next => setAllowForce(next)} />
            </div>
            <p className={`${ROW_SUB_CLASS} sully-chat-dialog-item-desc`}>开启后，约定的消息到点必定发送；关闭时，TA 会结合聊天决定是否开口。</p>
          </div>
        </section>
      </div>
    </Panel>
  );
};

export default React.memo(ActiveMsg2PacingModal);
