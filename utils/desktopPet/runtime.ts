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
const subframes=(['lift','pat','wave','walk'] as const).flatMap(name=>{
    const stride=name==='lift'||name==='pat'?3:2;
    return Array.from({length:stride*8},(_,i)=>i).filter(i=>i%stride).map(i=>`${name}_${i}` as const);
});
export const PET_POSES = [
    'blink','happy','lift','wave','touchIn','touchOut','pat','patAlt','land','landUp',
    'liftAlt','waveAlt','peek','peekOut','hideChat','hideOut','dizzy',
    'think','stretch','jump','walk','walkAlt','point','doze','hideTap',
    'lift1','lift2','lift3','lift5','lift6','lift7',
    'wave1','wave2','wave3','wave5','wave6','wave7',
    'walk1','walk2','walk3','walk5','walk6','walk7',
    'pat1','pat2','pat3','pat5','pat6','pat7',
    ...subframes,
] as const;
export type PetFrames<T> = {idle:T} & Partial<Record<typeof PET_POSES[number],T>>;
export function segmentedProject(char:CharacterProfile){
    const project=char.chibiStudio?.vectorPet?.project;
    const body=(project?.figure as {body?:string} | undefined)?.body;
    return body==='01'||body==='02' ? project : undefined;
}

export type PetPlayer = {
    prepareDrag?: () => (()=>void) | undefined;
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

export type ClosetRow = {
    id:string; name:string; category:string; kind:'item'|'outfit'; slots:string[]; shelfLabel?:string;
};
export type ClosetIndex = {categories:string[]; rows:ClosetRow[]};
export type ClosetChange = {action:'add'|'delete'|'assign'|'rename';name:string;id?:string;newName?:string};
export type PetClosetSession = {
    body:QuickLookSummary['body'];
    list:()=>Promise<ClosetIndex>;
    filter:(rows:ClosetRow[],options:{query:string;category?:string;kind?:ClosetRow['kind']})=>ClosetRow[];
    organize:(change:ClosetChange)=>Promise<void>;
    save:(name:string,category?:string)=>Promise<string>;
    preview:(row:ClosetRow)=>Promise<{src:string;fits:boolean}>;
    tryOn:(row:ClosetRow)=>Promise<Project>;
};
type Runtime = {
    petCloset:(space:string,raw?:Project)=>PetClosetSession;
    createSullyProject: () => Project;
    stickerLayers:(raw:Project)=>Promise<{sources:Record<string,string>;wearingSleepCap:boolean;eyesOverHair:boolean;browsOverHair:boolean;tone?:string|null;eyeColors?:string[];browColors?:string[]}>;
    postcardPose:(host:Element,raw:Project,id:string,t:number)=>Promise<SVGSVGElement|null>;
    listPetActions: () => Promise<PetAct[]>;
    mountPetEnsemble: (host:Element, projects:Project[], id:string, onEnd:()=>void)=>Promise<()=>void>;
    mountVectorPet: (host: Element, project: Project) => Promise<PetPlayer>;
    renderPetPoses: (project: Project, frame?: {size:number; units:number; bottomCut:number;dense?:boolean;onLook?:(json:string)=>void;
        encodeFrame?:(canvas:HTMLCanvasElement)=>Promise<string|undefined>}) => Promise<PetFrames<HTMLCanvasElement|string>>;
    exportPetThumbnail: (project: Project, options?: {optional?: boolean}) => Promise<string>;
    exportPetPortrait: (project: Project) => Promise<Blob>;
    seedQuickVectorProject: (lookName?: string, baseProject?: Project | null, options?: SeedQuickOptions, previewList?: QuickLookSummary[]) => Promise<Project>;
    listQuickVectorLooks: (withPreviews?: boolean, body?: QuickLookSummary['body']) => Promise<QuickLookSummary[]>;
};

export const studioBase = import.meta.env.BASE_URL + 'like520/vector-studio/';
export const loadPetRuntime = (): Promise<Runtime> =>
    import(/* @vite-ignore */ new URL(studioBase + 'petRuntime.js' + (import.meta.env.DEV ? '?dock=1' : ''), document.baseURI).href);
