/** 药盒计划、饮水设置或打卡变了，提醒要跟着重算（见 docs/life-reminders.md）。单独成文件，免得 DB 引进整套客户端。 */
export const LIFE_REMINDER_INPUTS_CHANGED = 'life-reminder-inputs-changed';

export const notifyLifeReminderInputs = (): void => {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new Event(LIFE_REMINDER_INPUTS_CHANGED));
  }
};
