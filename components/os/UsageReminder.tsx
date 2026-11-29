import React, { useEffect, useState } from 'react';
import ConfirmDialog from './ConfirmDialog';
import { createUsageTimer, isUsageReminderEnabled, USAGE_REMINDER_CHECK_MS } from '../../utils/usageReminder';

/** 连续使用每满 2 小时弹一次；点掉即消失，不进聊天记录，不埋点。见 docs/in-use-notices.md。 */
export default function UsageReminder() {
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const timer = createUsageTimer();
        const visible = () => document.visibilityState === 'visible';
        // 开关每次检查时现读，设置里切换后不用通知这里。
        const check = () => { if (visible() && timer.check(isUsageReminderEnabled())) setOpen(true); };
        const onVisibility = () => { timer.setVisible(visible()); check(); };
        timer.setVisible(visible());
        document.addEventListener('visibilitychange', onVisibility);
        const interval = window.setInterval(check, USAGE_REMINDER_CHECK_MS);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.clearInterval(interval);
        };
    }, []);
    const close = () => setOpen(false);
    return <ConfirmDialog isOpen={open} title="连续使用提醒" message="已经连续使用 2 小时了，休息一下吧。"
        confirmText="知道了" cancelText="" onConfirm={close} onCancel={close} />;
}
