import type {CharacterProfile} from '../../types';
import type {Place} from '../../components/events/christmas/fifth/catalog';

export const lines=['opening','greeting','reaction','giftReply','wake','wish','banter0','banter1','banter2','banter3','banter4'] as const;
export const quips=['whisper','comeback','playAlong','outside'] as const;
export type FaceLine=typeof lines[number]|`${Place|'cafe'|'lamp'}.${typeof quips[number]}`;
export type Faces=Partial<Record<FaceLine,string>>;
export type Cast={name:string;avatar:string;sprites:Record<string,string>;pose?:CharacterProfile['spriteConfig'];demo:boolean};
const standard=['normal','default','happy','angry','sad','shy'];
const safeKey=(key:string)=>key!=='chibi'&&/^[\p{L}\p{N}_ \-·]{1,28}$/u.test(key)&&!/(?:https?|www|blobref|^sk-|^__|^constructor$|^prototype$)/i.test(key);

// DateSession 的取图顺序。只在内存里保留同一套立绘的引用，绝不把整套图片传给模型或放进约会记录。
export function dateCast(char:CharacterProfile,demo=false):Cast {
    const set=char.activeSkinSetId&&char.dateSkinSets?.find(s=>s.id===char.activeSkinSetId);
    const source=(set&&Object.keys(set.sprites||{}).length?set.sprites:char.sprites)||{};
    const ordered=new Set([...standard,...(char.customDateSprites||[]),...Object.keys(source)]);
    const sprites:Record<string,string>=Object.create(null);
    for(const k of ordered){
        if(k!=='chibi'&&Object.hasOwn(source,k)&&typeof source[k]==='string'&&source[k])sprites[k]=source[k];
    }
    return {name:char.name||'TA',avatar:char.avatar||'',sprites,pose:char.spriteConfig,demo};
}
export function chooseFace(cast:Cast,wanted:string,unavailable:string[]=[]){
    const keys=Object.keys(cast.sprites);
    const key=[wanted,...keys].find(k=>Object.hasOwn(cast.sprites,k)&&!unavailable.includes(cast.sprites[k]));
    return key?{key,src:cast.sprites[key]}:undefined;
}
export function faceKeys(cast:Cast){return Object.keys(cast.sprites).filter(safeKey).slice(0,32);}
export function facePrompt(keys:string[],part:'casting'|'opening'|'shops'|'letter'|'window'){
    if(!keys.length||part==='casting')return '';
    if(part==='letter')return '\n立绘只用于信外的 reaction 和 cafe 的 whisper、comeback、playAlong、outside。为这些台词在开头用英文方括号标出情绪名，从 '+JSON.stringify(keys)+' 选。信件正文和玩家选项不加标签。';
    const targets=part==='opening'?'opening、greeting 和每店、lamp 的 whisper、comeback、playAlong、outside':
        part==='shops'?'每店的 whisper、comeback、playAlong、outside':'giftReply、banter 的每句和 wish';
    return '\n本次可用的见面立绘情绪名只有 '+JSON.stringify(keys)+'。为角色说的 '+targets+' 各选一个能演出此刻神情的名称，在对应字符串开头放英文方括号标签，例如“['+keys[0]+']台词”。随语气变化，允许嘴硬和表情不一致。其他字段，特别是玩家选项、信件正文、旁白和银幕提问回应不加标签。';
}
export function voiceTrack(keys:string[],faces:Faces){
    return (value:unknown,line:FaceLine)=>{
        if(typeof value!=='string')return value;
        const tag=value.match(/^\s*[\[【]([^\]】\n]{1,40})[\]】]\s*/u);
        if(!tag)return value;
        const k=keys.find(key=>key===tag[1].trim())||keys.find(key=>key.toLowerCase()===tag[1].trim().toLowerCase());
        if(k)faces[line]=k;
        return k||keys.length||standard.includes(tag[1])?value.slice(tag[0].length):value;
    };
}
export function validFaces(x:unknown){
    return x==null||typeof x==='object'&&!Array.isArray(x)&&Object.entries(x).every(([line,k])=>
        ((lines as readonly string[]).includes(line)||/^(shop|portrait|cinema|awards|theatre|cafe|lamp)\.(whisper|comeback|playAlong|outside)$/.test(line))
        &&typeof k==='string'&&safeKey(k));
}
