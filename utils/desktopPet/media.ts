import type {VectorPetStudioSlot} from '../../types';
import {fillImages} from '../backupImagePatch';

/** Same saved revision only. A media archive may fill stripped images, never replace a subsequently edited project. */
export function restorePetMedia(current?:VectorPetStudioSlot,media?:VectorPetStudioSlot):VectorPetStudioSlot|undefined{
    if(!current || !media || current.updatedAt!==media.updatedAt)return current;
    return {...current,img:current.img || media.img,project:fillImages(current.project,media.project)};
}
