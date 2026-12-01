/**
 * 桌面组件 extra 分区不经过数据库的读法：彼方的自主登入排程（localStorage）和设备电量。
 */
import { Capacitor } from '@capacitor/core';
import { Device } from '@capacitor/device';
import { VRScheduler } from '../vrWorld/scheduler';
import { normalizeBattery, type WidgetBatteryReading } from '../launcherWidgetData/extra';

export interface VRLoginSchedule {
    /** 下次自主登入的时刻；没有排程或没有触发记录时为 null */
    nextAt: number | null;
    /** 连续没调通模型的次数，攒到 VR_FAIL_LIMIT 会停掉自动活动 */
    failStreak: number;
}

/** 某角色的彼方自主登入排程，全走调度器自己的读法。 */
export function readVRLoginSchedule(charId: string): VRLoginSchedule {
    return {
        nextAt: VRScheduler.getNextFireAt(charId),
        failStreak: VRScheduler.getFailStreak(charId),
    };
}

/** 浏览器 Battery Status API 的那一小块。 */
interface BatteryManagerLike extends EventTarget { level: number; charging: boolean }

const NATIVE_BATTERY_POLL_MS = 60_000;

/**
 * 订阅设备电量，返回取消订阅的函数。onChange(null) = 这台设备读不到。
 * - 原生壳（iOS 安装包、安卓 APK）：@capacitor/device 的 getBatteryInfo，每分钟读一次，只在页面可见时读，回到前台立刻补读。
 * - 网页：navigator.getBattery，监听 levelchange / chargingchange。@capacitor/device 的网页实现只是包了一层 getBattery 读一次快照、不给事件，所以网页直接用浏览器的。
 * - 两样都没有（iOS Safari、Firefox）：读不到。
 */
export function subscribeBattery(onChange: (reading: WidgetBatteryReading | null) => void): () => void {
    let stopped = false;
    const emit = (reading: WidgetBatteryReading | null) => { if (!stopped) onChange(reading); };

    if (Capacitor.isNativePlatform()) {
        const read = () => {
            if (document.visibilityState !== 'visible') return;
            Device.getBatteryInfo()
                .then(info => emit(normalizeBattery(info.batteryLevel, info.isCharging)))
                .catch(() => emit(null));
        };
        read();
        const timer = setInterval(read, NATIVE_BATTERY_POLL_MS);
        document.addEventListener('visibilitychange', read);
        return () => {
            stopped = true;
            clearInterval(timer);
            document.removeEventListener('visibilitychange', read);
        };
    }

    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
    if (typeof nav.getBattery !== 'function') {
        emit(null);
        return () => { stopped = true; };
    }
    let battery: BatteryManagerLike | null = null;
    const update = () => { if (battery) emit(normalizeBattery(battery.level, battery.charging)); };
    nav.getBattery().then(manager => {
        // 取消订阅发生在 getBattery 还没返回时：不再挂监听，免得挂上就再也摘不掉
        if (stopped) return;
        battery = manager;
        manager.addEventListener('levelchange', update);
        manager.addEventListener('chargingchange', update);
        update();
    }).catch(() => emit(null));
    return () => {
        stopped = true;
        battery?.removeEventListener('levelchange', update);
        battery?.removeEventListener('chargingchange', update);
    };
}
