import { describeGenerationError } from './generationRuns';

/** 只有一行文字可写的位置用：原因和建议连成一句。用户停止、未同意发送时为空串。 */
export const generationErrorText = (error: unknown): string => {
    const advice = describeGenerationError(error);
    return advice ? [advice.title, advice.action].filter(Boolean).join('。') : '';
};
