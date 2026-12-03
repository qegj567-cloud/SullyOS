import React from 'react';
import type { WidgetSize } from '../../utils/launcherWidgetKinds';

export function WidgetSizeButton({ size, label, selected, onClick }: {
    size: WidgetSize;
    label: string;
    selected?: boolean;
    onClick: () => void;
}) {
    return (
        <button type="button" aria-label={label} aria-pressed={selected} onClick={onClick}
            className={`inline-flex min-h-[44px] min-w-[54px] flex-col items-center justify-center gap-1 rounded-xl px-2 py-1 text-[11px] font-semibold tabular-nums leading-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-1 active:scale-95 ${selected ? 'bg-[#4b4136] text-white' : 'bg-white text-[#594d40] border border-[#ddd6cd]'}`}>
            <span aria-hidden="true" className="flex min-h-6 items-center justify-center">
                <span className="rounded-[1px] bg-current opacity-65"
                    style={{ width: size.w * 5.5, height: size.h * 5.5 }} />
            </span>
            {size.w}×{size.h}
        </button>
    );
}
