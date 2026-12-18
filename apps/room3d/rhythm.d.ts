type RhythmFrameBase = {
    offset: number[];
    hands: number[][];
    keys: unknown[];
    phase: number;
    lift: number;
};
/** 站着打的节奏（rhythmStanding）才同时带上手的朝向和按键面法线。 */
export type RhythmFrame = RhythmFrameBase & (
    | { directions?: undefined; normal?: undefined }
    | { directions: number[][]; normal: number[] }
);
/** activity 是家具活动的姿势数据，节奏信息在它的 rhythm / rhythmStanding 字段上。 */
export function rhythmFrame(activity: object | null | undefined, time: number): RhythmFrame | null;
export function standingRhythmFrame(activity: object, time: number): RhythmFrame | null;
