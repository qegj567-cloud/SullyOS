import React, { createContext, useContext, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { PencilLine } from '@phosphor-icons/react';
import { getContractActivities, isContractActivityHidden, scheduleActivityKey, subscribeContractActivity } from '../../utils/contractActivity';
import { listCloudGenJobs, subscribeCloudGenJobs } from '../../utils/cloudGen/registry';
import './ContractActivityFooter.css';

const HasFooter = createContext(false);

/** Keep feedback visible after leaving the initiating app. Standalone surfaces can mount the same outlet. */
export function ContractActivityProvider({ children }: { children: React.ReactNode }) {
    return <><ContractActivityFooter /><HasFooter.Provider value>{children}</HasFooter.Provider></>;
}

export default function ContractActivityFooter() {
    const parentHandles = useContext(HasFooter);
    return parentHandles ? null : <ActivityOutlet />;
}

function activeCloudScheduleLabels(): string {
    return JSON.stringify(listCloudGenJobs().filter(job => job.purpose === 'schedule' && job.status === 'running' && !isContractActivityHidden(scheduleActivityKey(job.charId)))
        .map(job => job.acceptedAt ? `${job.charName || '角色'}正在云端安排日程…` : `正在为${job.charName || '角色'}提交日程…`));
}

function ActivityOutlet() {
    const labels = useSyncExternalStore(subscribeContractActivity, getContractActivities, getContractActivities);
    const cloud = useSyncExternalStore(subscribeCloudGenJobs, activeCloudScheduleLabels, () => '[]');
    if (!labels.length && cloud === '[]') return null;
    const visible = new Set<string>([...labels, ...JSON.parse(cloud)]);
    return createPortal(<div className="sully-contract-activity" role="status" aria-live="polite" aria-atomic="true">
        <PencilLine className="sully-contract-activity-pen" size={14} aria-hidden="true" />
        <div>{Array.from(visible).map(label => <div key={label}>{label}</div>)}</div>
    </div>, document.body);
}
