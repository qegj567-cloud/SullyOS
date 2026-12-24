import React, { useEffect, useSyncExternalStore } from 'react';
import { WarningCircle } from '@phosphor-icons/react';
import { useOS } from '../context/OSContext';
import { AppID } from '../types';
import { isBackgroundCloudGenStalled, subscribeCloudGenJobs, sweepStaleCloudGenJobs } from '../utils/cloudGen/registry';
import { requestSettingsFocus } from '../utils/settingsNavigation';

const Notice: React.FC<{ title: string }> = ({ title }) => {
    const { openApp } = useOS();
    // 登记里记的是上次问的结果。显示时再问一次，刚恢复连接的不用等下一次巡查。
    useEffect(() => { void sweepStaleCloudGenJobs().catch(error => console.warn('[记忆宫殿] 问不到云端整理的状态', error)); }, []);
    return <div role="status" style={{
        margin: '12px 0', padding: '10px 12px', borderRadius: 10, textAlign: 'left',
        background: '#fef3c7', border: '1px solid #fde68a', color: '#92400e',
        display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, lineHeight: 1.5,
    }}>
        <WarningCircle size={18} weight="bold" style={{ flexShrink: 0 }} aria-hidden="true" />
        <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700 }}>{title}</div>
            <div>请重新连接 Worker，或关闭主动消息 2.0。</div>
        </div>
        <button type="button" onClick={() => { requestSettingsFocus('amsg2'); openApp(AppID.Settings); }} style={{
            flexShrink: 0, minHeight: 40, padding: '0 12px', borderRadius: 10, border: '1px solid #fde68a',
            background: 'white', color: '#92400e', fontWeight: 700, cursor: 'pointer',
        }}>前往设置</button>
    </div>;
};

/**
 * 自动的记忆整理因为连续三天问不到 Worker 而停住时的提示，问到一次、关掉主动消息 2.0 或换了 Worker 就消失。
 * 给了角色只看这个角色：没有在等结果的角色，问不到时照常在本机整理，并没有停。不给角色的是全局设置页，任一角色停住都提示。
 */
export default function MemoryTidyPausedNotice({ charId }: { charId?: string }) {
    const stalled = useSyncExternalStore(subscribeCloudGenJobs, () => isBackgroundCloudGenStalled(charId));
    if (!stalled) return null;
    return <Notice title={charId ? '无法连接 Worker，自动记忆整理已暂停' : '无法连接 Worker，部分角色的自动记忆整理已暂停'} />;
}
