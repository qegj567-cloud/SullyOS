import React from 'react';
import './NovemberWorkStats.css';

const figures = [
    ['306', '次提交'],
    ['30+', '项新功能'],
    ['111', '次优化与修复'],
    ['192', '个 DC 答疑区新帖'],
] as const;

export function NovemberWorkStats() {
    return <dl className="november-work-stats" aria-label="11 月更新与社区答疑">
        {figures.map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
    </dl>;
}
