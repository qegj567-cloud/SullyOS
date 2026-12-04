import React from 'react';

/**
 * 「使用情况」页的加载占位：居中的转圈加一行字。
 * 单独一个文件，是因为页面本身懒加载：页面代码还在下载时 Settings.tsx 拿它占位，统计第一次算的时候页面里也用它，两处看起来连贯。
 */
export default function UsageLoading({ text, children }: { text: string; children?: React.ReactNode }) {
    return <div role="status" className="flex flex-col items-center gap-3 px-4 py-12 text-center">
        <span aria-hidden="true" className="h-7 w-7 rounded-full border-[3px] border-slate-200 border-t-primary motion-safe:animate-spin" />
        <p className="text-xs font-semibold text-slate-500">{text}</p>
        {children}
    </div>;
}
