import type { CharacterProfile } from '../../types';
import { isSelfPet } from '../desktopPet/self';
import type { Project } from '../desktopPet/runtime';
import type { Look } from '../figureShelf';

export type PhotoSlot = 'user' | 'char';
export type PhotoFigure = { id: string; name: string; look: Look; project?: Project };
export type YearPhoto = Partial<Record<PhotoSlot, PhotoFigure>>;

export function photoMembers(photo: YearPhoto) {
    return (['user', 'char'] as const).flatMap(slot => {
        const figure = photo[slot];
        return figure ? [{ slot, figure }] : [];
    });
}

// 桌宠是手办柜中同一个人的另一套造型，出勤状态不影响合影。
export function petPortrait(char: CharacterProfile): PhotoFigure | undefined {
    const vector = char.chibiStudio?.vectorPet;
    if (!vector?.project && !vector?.img) return;
    const id = isSelfPet(char.id) ? 'user' : 'char-' + char.id;
    return { id, name: char.name, look: { label: '桌宠', src: vector.img || '' }, project: vector.project };
}
