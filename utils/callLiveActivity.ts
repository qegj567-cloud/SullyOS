import { registerPlugin } from '@capacitor/core';
import { trackEvent } from './analytics';
import { IS_IOS_PACKAGE } from './iosPackage';

// iOS 包通话期间在灵动岛和锁屏上显示「通话中」（ios/App/App/CallActivityPlugin.swift）。取舍见 docs/ios-live-activity.md。

export interface OngoingCall { charId: string; charName: string; startedAt: number }

type StartStatus = 'shown' | 'disabled' | 'unsupported';

const CallActivity = registerPlugin<{
  start(call: OngoingCall): Promise<{ status: StartStatus }>;
  end(): Promise<void>;
}>('CallActivity');

/** 通话要么在电话 App 里进行，要么挂起着，两处各报各的。 */
type CallHolder = 'callApp' | 'suspended';
const held: Record<CallHolder, OngoingCall | null> = { callApp: null, suspended: null };

/** 现在挂着哪一通。undefined 是这次页面加载还没同步过：第一次同步哪怕没有通话也要结束一次，清掉上次残留的。 */
let shownKey: string | null | undefined;
let queue: Promise<void> = Promise.resolve();

const syncActivity = async (): Promise<void> => {
  const call = held.callApp ?? held.suspended;
  const key = call && `${call.charId} ${call.startedAt}`;
  if (key === shownKey) return;
  shownKey = key;
  try {
    if (!call) { await CallActivity.end(); return; }
    const { status } = await CallActivity.start(call);
    trackEvent('通话实时活动', { 结果: status === 'shown' ? '已显示' : status === 'disabled' ? '系统设置关闭' : '系统版本过低' });
  } catch (error) {
    console.warn('[callLiveActivity] 更新通话实时活动失败', error);
    if (call) trackEvent('通话实时活动', { 结果: '失败' });
  }
};

/**
 * 登记或撤下一处的通话。挂起和返回通话时，一处撤下、另一处登记发生在同一次界面更新里，
 * 排到微任务再对齐，两步合成一步，实时活动不会闪一下。
 */
export const setOngoingCall = (holder: CallHolder, call: OngoingCall | null): void => {
  if (!IS_IOS_PACKAGE) return;
  held[holder] = call;
  queue = queue.then(syncActivity);
};

/** 点灵动岛或锁屏上的「通话中」打开 App 时收到的地址，和 CallActivityAttributes.returnURL 是同一条。 */
export const isCallReturnUrl = (url: string): boolean => url.startsWith('sullyos-call://');
