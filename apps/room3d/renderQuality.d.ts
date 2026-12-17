export function roomPixelRatio(quality: string, deviceRatio: number, coarse?: boolean): number;
export function idleResidentsKeepDrawing(present: boolean, busy: boolean, motion: boolean, reducedMotion: boolean): boolean;
export function roomLightBudget(quality: string, coarse?: boolean, overview?: boolean): {
    windows: number;
    keyShadow: boolean;
    shadowSize: number;
    outline: boolean;
};
