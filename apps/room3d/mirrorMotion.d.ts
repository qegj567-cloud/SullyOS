export type MirrorFrame = {
    yaw: number;
    tilt: number;
    nod: number;
    hands: [number, number, number][];
};
export function mirrorFrame(kind: string, time: number): MirrorFrame;
