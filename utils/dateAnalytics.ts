import { trackEvent } from './analytics';

/** 调用用途只接受本入口固定值，绝不发送模型名、错误原文或用户输入。 */
export function trackDateGeneration(purpose: string, result: boolean | '停止' | '退出'): void {
    const stage = purpose === '见面开场' ? '开场'
        : purpose === '重随见面开场' ? '重生成开场'
        : purpose === '见面对话' ? '回复'
        : purpose === '重随见面回复' ? '重生成回复'
        : purpose === '剧情见面生成' ? '剧情推进'
        : purpose === '重随剧情见面' ? '剧情重写' : undefined;
    const outcome = result === true ? '成功' : result === false ? '失败'
        : result === '停止' ? '停止' : result === '退出' ? '退出' : undefined;
    if (stage && outcome) trackEvent('见面生成结果', { 阶段: stage, 结果: outcome });
}
