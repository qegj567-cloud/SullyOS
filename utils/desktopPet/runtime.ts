import type {CharacterProfile} from '../../types';
import type {SongReader} from './singAlong';

export type Project = NonNullable<NonNullable<CharacterProfile['chibiStudio']>['vectorPet']>['project'];

export type QuickLookSummary = {
    name: string;
    style: string;
    collection?: string;
    preview?: (base: Project | null, options: SeedQuickOptions) => Promise<string>;
    body: '01' | '02' | 'original';
};

export type PetExpression = 'normal' | 'happy' | 'sleepy' | 'pout' | 'dizzy' | 'blush';

export type PetAct = {id:string;label:string;count:number;duration:number};
export function segmentedProject(char:CharacterProfile){
    const project=char.chibiStudio?.vectorPet?.project;
    const body=(project?.figure as {body?:string} | undefined)?.body;
    return body==='01'||body==='02' ? project : undefined;
}

export type PetPlayer = {
    play: (motion: string, dir?: number, onStride?: (fraction:number)=>void, onEnd?:()=>void, song?: SongReader) => boolean | void;
    setTalking: (value: boolean) => void;
    setExpression?: (expr: PetExpression) => void;
    dispose: () => void;
};

export type SeedQuickOptions = {
    resetFace?: boolean;
    seed?: string;
    body?: QuickLookSummary['body'];
};

type Runtime = {
    createSullyProject: () => Project;
    stickerLayers:(raw:Project)=>Promise<{sources:Record<string,string>;eyesOverHair:boolean;browsOverHair:boolean;tone?:string|null;eyeColors?:string[];browColors?:string[]}>;
    postcardPose:(host:Element,raw:Project,id:string,t:number)=>Promise<SVGSVGElement|null>;
    listPetActions: () => Promise<PetAct[]>;
    mountPetEnsemble: (host:Element, projects:Project[], id:string, onEnd:()=>void)=>Promise<()=>void>;
    mountVectorPet: (host: Element, project: Project) => Promise<PetPlayer>;
    exportPetThumbnail: (project: Project, options?: {optional?: boolean}) => Promise<string>;
    exportPetPortrait: (project: Project) => Promise<Blob>;
    seedQuickVectorProject: (lookName?: string, baseProject?: Project | null, options?: SeedQuickOptions, previewList?: QuickLookSummary[]) => Promise<Project>;
    listQuickVectorLooks: (withPreviews?: boolean, body?: QuickLookSummary['body']) => Promise<QuickLookSummary[]>;
};

export const studioBase = import.meta.env.BASE_URL + 'like520/vector-studio/';
export const loadPetRuntime = (): Promise<Runtime> =>
    import(/* @vite-ignore */ new URL(studioBase + 'petRuntime.js' + (import.meta.env.DEV ? '?dock=1' : ''), document.baseURI).href);
