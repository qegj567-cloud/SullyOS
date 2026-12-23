/** 标签忠实反映用户点击的端点角色，不按消息先后擅自互换“起点/终点”。 */
export function getRangeEndpointLabel(
    messageId: number,
    startId: number | null,
    endId: number | null,
): '' | '起点' | '终点' | '起点 / 终点' {
    const isStart = messageId === startId;
    const isEnd = messageId === endId;
    if (isStart && isEnd) return '起点 / 终点';
    if (isStart) return '起点';
    if (isEnd) return '终点';
    return '';
}

export function getRangeSelectionHint(startId: number | null, endId: number | null, selectedCount: number): string {
    if (startId != null && endId != null) return `已选 ${selectedCount} 条`;
    if (startId != null) return '已选起点，请选择终点';
    if (endId != null) return '已选终点，请选择起点';
    return '未选择';
}
