import type {Pet,Task} from './state';

// These short-lived gestures belong to the visible actor, never to the save.
export function createPokeCounter() {
    let actor = '';
    const times: number[] = [];
    return {
        reset() { times.length = 0; },
        poke(id: string, now: number) {
            if (actor !== id) times.length = 0;
            actor = id;
            while (times.length && now - times[0] > 1200) times.shift();
            times.push(now);
            if (times.length < 3) return false;
            times.length = 0;
            return true;
        },
    };
}

export const sleeping = (motion: string) => ['sleepy', 'doze', 'show:doze', 'dock:doze'].includes(motion);

export function petTask(pet?: Pick<Pet, 'task' | 'outing'>):Task|null {
    const kind = pet?.outing?.kind ?? pet?.task?.kind;
    return !kind || kind==='travel' ? null : kind;
}

export function atComputer(pet?: Pick<Pet, 'task' | 'outing'>) {
    const kind=petTask(pet);
    return kind === 'study' || kind === 'work';
}

// The old image player and the articulated rig share care thresholds.
export function tiredAct(pet: Pick<Pet, 'energy' | 'satiety' | 'mood'>, quiet: boolean, dock: boolean,
    last?: string, random = Math.random): 'doze' | 'sigh' | undefined {
    if (last !== 'doze' && (quiet || (pet.energy <= 36 && random() < .3))) return 'doze';
    if (!dock && last !== 'sigh' && (pet.satiety <= 34 || pet.mood <= 34) && random() < .2) return 'sigh';
}

// The play clock is shared by the care page and the floating stage.
export const EAT_MS = 2800;
export const JUMP_MS = 1100;
