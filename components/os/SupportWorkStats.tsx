import React from 'react';
import type { ReceiptMonth } from '../../utils/supportReceiptQuery';
import './SupportWorkStats.css';

const figures = {
    '202611': [
        ['306', '次提交'],
        ['30+', '项新功能'],
        ['111', '次优化与修复'],
        ['192', '个 DC 答疑区新帖'],
    ],
    '202612': [
        ['1,029', '代码提交'],
        ['30+', '新功能'],
        ['338', '优化与修复'],
        ['176', '完成答疑'],
    ],
} as const;

export function SupportWorkStats({ month }: { month: ReceiptMonth }) {
    return <>
        {month === '202612' && <div className="winter-stats-heading">猫儿的十二月成绩单</div>}
        <dl className="support-work-stats" data-month={month} aria-label={month.slice(4) + ' 月更新与社区答疑'}>
            {figures[month].map(([value, label]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}
        </dl>
    </>;
}
