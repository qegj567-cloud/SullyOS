type Slot={x:number;y:number;w:number;h:number;pose?:string;t?:number};
export type CardArt={
 id:string;title:string;archiveNo:string;coord:string;stampInk:string;tapeColor:string;tapePattern:string;
 note:string;note02:string;souvenir:string;slotSingle:Slot;poseSingle:{pose:string;t:number};
 poseDual:(Slot & {pose:string;t:number})[];
};
export const POSTCARDS:CardArt[];
export function renderArchiveStampSVG(card:CardArt,uid:string):string;
export function buildPostcardArtworkSVG(card:CardArt,uid:string,options:{dual:boolean;paperGrain:boolean;special?:boolean;sceneryOnly?:boolean}):string;

export function portraitFloor(slot:Slot,special:boolean):number;
export function landscapeSlots(card:CardArt,dual:boolean,special:boolean): (Slot & {pose:string;t:number})[];
