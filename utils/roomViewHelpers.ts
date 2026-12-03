// 小小窝（RoomApp）界面上的几处纯计算，单独放出来方便测试。

/**
 * 「今日计划」面板该显示哪种状态。
 * - ready：有计划（哪怕条目被删光了）
 * - generating：正在生成
 * - failed：生成过但没拿到计划（模型没按格式回、走了简化版），给重试
 * - idle：今天还没生成过
 * 今天的房间已经生成过却没有计划，也算失败：再等也不会自己冒出来。
 */
export type RoomTodoPanelStatus = 'ready' | 'generating' | 'failed' | 'idle';

export function getRoomTodoPanelStatus(input: {
    hasTodo: boolean;
    generating: boolean;
    failed: boolean;
    dayGenerated: boolean;
}): RoomTodoPanelStatus {
    if (input.hasTodo) return 'ready';
    if (input.generating) return 'generating';
    if (input.failed || input.dayGenerated) return 'failed';
    return 'idle';
}

/** 完成度百分比；条目删光时是 0，不是 NaN。 */
export function getRoomTodoCompletion(items: ReadonlyArray<{ done: boolean }>): number {
    if (items.length === 0) return 0;
    return Math.round((items.filter(item => item.done).length / items.length) * 100);
}

/**
 * 角色说话气泡默认以角色为中心；角色走到屏幕边上时，算出气泡要往里挪多少像素，
 * 让整个气泡留在房间可视范围内（两边各留 margin）。气泡比房间还宽时贴左边。
 */
export function clampBubbleShift(centerX: number, bubbleWidth: number, containerWidth: number, margin = 8): number {
    const half = bubbleWidth / 2;
    const min = margin + half;
    const max = containerWidth - margin - half;
    if (max < min) return min - centerX;
    return Math.min(max, Math.max(min, centerX)) - centerX;
}
