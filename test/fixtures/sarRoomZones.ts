import rows from './sarRoomZones.json';
import type {SARStandingZone} from '../../utils/vrWorld/sarRoomLayout';

/** Sample the original artist's mask at the actor's feet, in source-image pixels. */
export function sarRoomZoneAt(x:number,y:number):SARStandingZone|null {
    if(!Number.isFinite(x)||!Number.isFinite(y))return null;
    const row=rows[Math.round(y)];if(!row)return null;
    const run=row.find(([start,end])=>Math.round(x)>=start&&Math.round(x)<=end);
    return run?run[2]===2?'fishing':'common':null;
}
