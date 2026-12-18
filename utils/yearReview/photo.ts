import type { CharacterProfile } from '../../types';
import { petStillImage } from '../desktopPet/state';
import type { Project } from '../desktopPet/runtime';
import type { Look } from '../figureShelf';

export type PhotoSlot = 'user' | 'char' | 'pet';
export type PhotoFigure = { id: string; name: string; look: Look; project?: Project };
export type YearPhoto = Partial<Record<PhotoSlot, PhotoFigure>>;

export function photoMembers(photo: YearPhoto) {
    return (['user', 'char', 'pet'] as const).flatMap(slot => {
        const figure = photo[slot];
        return figure ? [{ slot, figure }] : [];
    });
}

// 造型与出勤、桌面显示状态独立。静态手办可作备选，普通头像不作为合影素材。
export function petPortrait(char: CharacterProfile): PhotoFigure | undefined {
    const vector = char.chibiStudio?.vectorPet;
    if (vector?.project || vector?.img) {
        return { id: char.id, name: char.name, look: { label: '桌宠', src: vector.img || '' }, project: vector.project };
    }
    const src = petStillImage(char);
    if (typeof src !== 'string' || !src) return;
    return { id: char.id, name: char.name, look: { label: '静态形象', src } };
}
