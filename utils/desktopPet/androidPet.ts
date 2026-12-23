import {Capacitor, registerPlugin} from '@capacitor/core';
import type {CharacterProfile, VectorPetStudioSlot} from '../../types';
import {createSpaceStorage, rawSpaceStorage, SESSION_SPACE_ID} from '../userSpaces';
import type {renderAndroidPetFrames} from './androidFrames';
import {androidReactionLines} from './localReactions';
import {isSelfPet} from './self';
import {androidCare,runAndroidCare,type CareCommand} from './androidCare';
import {petEvent,recordLookSync,recordScreenshotRestore} from './actions';
import {clampPetScalePx, resolvePetScalePx, resolveRoamMode, type PetState} from './state';

export interface AndroidPetStatus {
    extendedReactions?: boolean;
    canChangeLook?: boolean;
    livePuppet?: boolean;
    denseFrames?: boolean;
    frameSideLimit?: number;
    frameDensity?: number;
    supported: boolean;
    granted: boolean;
    activePetId: string | null;
    screenshots?: boolean;
    persistentScreenshots?: boolean;
    canShare?: boolean;
    scalePx?: number;
}

type OverlayOptions = {
    petId: string;
    sizeDp: number;
    scalePx: number;
    lines: ReturnType<typeof androidReactionLines>;
    roamMode: ReturnType<typeof resolveRoamMode>;
};

type Appearance = {look?: string; frames: Awaited<ReturnType<typeof renderAndroidPetFrames>>};
type OverlayAction = {open?: boolean; scale?: number; tab?:'journal'|'outing'|'growth'|'snacks'|'chat'|'closet'; lookFailed?:boolean; screenshot?:'pick'|'recent'; directShot?:string; photo?:boolean; shotController?:AbortController};
type Incoming = {petId:string;ticket:string;kind:'care'|'shot'|'photo'|'cancel'|'timeout'|'decline'};
type OverlayHandle = Pick<Incoming,'petId'|'ticket'>;
type PetGrip = Pick<DOMRect,'left'|'top'|'right'|'bottom'>;
interface Plugin {
    setPetGrips(options:{grips:PetGrip[]}):Promise<void>;
    getStatus(): Promise<AndroidPetStatus>;
    requestPermission(): Promise<AndroidPetStatus>;
    start(options: OverlayOptions & Appearance): Promise<AndroidPetStatus>;
    changeLook(options: Pick<OverlayOptions,'petId'|'sizeDp'|'scalePx'> & Appearance): Promise<AndroidPetStatus>;
    update(options: OverlayOptions): Promise<AndroidPetStatus>;
    consumeMenu(options: {petId: string}): Promise<OverlayAction>;
    screenshots(options:{petId?:string;enabled:boolean;scope?:string;restore?:boolean;forgetOnly?:boolean}):
        Promise<AndroidPetStatus & {cancelled?:boolean;folderSaved?:boolean;folderMissing?:boolean}>;
    readScreenshot(options:OverlayHandle):Promise<{image?:string}>;
    finishScreenshot(options:OverlayHandle & {line?:string;motion?:string}):Promise<void>;
    care(options:{petId:string;canShare:boolean;state?:ReturnType<typeof androidCare>}):Promise<void>;
    addListener(event:'petCommand',callback:(data:Incoming)=>void):Promise<{remove():Promise<void>}>;
    claim(options:OverlayHandle):Promise<CareCommand>;
    finishCare(options:OverlayHandle & {state?:ReturnType<typeof androidCare>;error?:string}):Promise<void>;
    stop(): Promise<AndroidPetStatus>;
}

const plugin = registerPlugin<Plugin>('DesktopPet');
export const hasAndroidPet = () => Capacitor.isNativePlatform() &&
    Capacitor.getPlatform() === 'android' && Capacitor.isPluginAvailable('DesktopPet');
export const androidPetStatus = () => plugin.getStatus();
export const openAndroidPetPermission = () => plugin.requestPermission();

// WebView gesture rectangles are view-local physical pixels. Send only
// visible grips, never the full side or the coordinates of a moving finger.
export function watchPetGrips(area:HTMLElement){
    if(!hasAndroidPet())return;
    let previous='';
    const publish=(grips:PetGrip[])=>{
        void plugin.setPetGrips({grips}).catch(()=>{}); // older shells
    };
    const measure=()=>{
        const px=(x:number)=>Math.round(x*window.devicePixelRatio);
        const grips=Array.from(area.querySelectorAll<HTMLElement>('.pet-at[data-side-grip]:not([hidden]) .pet-actor'),node=>{
            const b=node.getBoundingClientRect();
            return {left:px(b.left),top:px(b.top),right:px(b.right),bottom:px(b.bottom)};
        });
        const next=JSON.stringify(grips);
        if(next!==previous){previous=next;publish(grips);}
    };
    const observer=new ResizeObserver(measure);
    observer.observe(area);
    // Horizontal docking transitions can start outside the back-swipe strip.
    const onTransition=(event:TransitionEvent)=>{
        if(event.propertyName==='transform' && event.target instanceof HTMLElement && event.target.matches('[data-side-grip]'))measure();
    };
    area.addEventListener('transitionend',onTransition);
    return ()=>{
        observer.disconnect();
        area.removeEventListener('transitionend',onTransition);
        publish([]);
    };
}

// Only a random handle, size, local reactions and appearance cross at startup. A new page
// (including a space switch) must never inherit another session's pet.
// Native starts the same deadline on consent. Its clock wins if the bridge
// is slow. This fallback also bounds a stalled WebView/bridge callback.
const SHOT_TIMEOUT_MS=150_000;
type PendingShot={ticket:string;controller:AbortController;until:number;timer:number};
type Session = {
    id:string; name:string; token:string; scale:number; settings:string; ready:boolean;
    extendedReactions:boolean;
    source:CharacterProfile; dp:typeof import('./androidFrames').androidPetSizeDp;
    nextLook?:VectorPetStudioSlot; updatingLook?:Promise<void>;
    care?:string; shot?:PendingShot; lastShot?:string;
};
let owner: Session | undefined;
let released: readonly string[] = [];
type OverlayListener = (id:string,action:OverlayAction)=>void;
let onOverlay: OverlayListener | undefined;
let deferredCheck: (() => void) | undefined;
export function listenAndroidPet(listener: OverlayListener) {
    onOverlay = listener;
    const check = deferredCheck;
    deferredCheck = undefined;
    check?.();
    return () => { if (onOverlay === listener) onOverlay = undefined; };
}
export function androidPetOwner(status: AndroidPetStatus) {
    return owner && status.activePetId === owner.token ? owner.id : undefined;
}

export function androidPetIsCurrent(id:string,ticket?:string) {
    return !!owner?.ready && owner.id===id && released.includes(id) &&
        (!ticket || (owner.shot?.ticket===ticket && !owner.shot.controller.signal.aborted && performance.now()<owner.shot.until));
}

// The space-local key is device state, excluded from backups. Never expose a
// directory, account or character ID to the other side of the native bridge.
const folders=rawSpaceStorage && createSpaceStorage(rawSpaceStorage,SESSION_SPACE_ID);
const folderKey='sullyos_canary_desktop_pet_screenshots_v1';
function folderScope(storage=folders){
    try{
        const value=storage?.getItem(folderKey);
        if(value && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value))return value;
    }catch{ /* Device storage may be unavailable. */ }
}
// Invoked only after a user deletion or full reset has committed, before
// removing the local key. Other spaces can own a grant for the same tree.
export async function forgetPetScreenshotFolder(spaceId:string){
    if(!rawSpaceStorage || !hasAndroidPet())return;
    const scope=folderScope(createSpaceStorage(rawSpaceStorage,spaceId));
    if(!scope)return;
    if(spaceId===SESSION_SPACE_ID && owner)await stopAndroidPet();
    await plugin.screenshots({enabled:false,scope,forgetOnly:true});
}
function clearScope(scope:string){
    if(folderScope()===scope)folders?.removeItem(folderKey);
}
export const remembersScreenshotFolder=()=>!!folderScope();
export const hasSavedScreenshotFolder=(status?:AndroidPetStatus)=>!!status?.persistentScreenshots && remembersScreenshotFolder();

export async function setAndroidPetScreenshots(status:AndroidPetStatus,enabled:boolean) {
    const saved=status.persistentScreenshots?folderScope():undefined;
    const clearInactive=!enabled && !status.activePetId && !!saved;
    if(!clearInactive && (!owner || !androidPetOwner(status) || isSelfPet(owner.id)))throw Error('请先开启角色桌宠');
    const petId=clearInactive?undefined:owner!.token;
    if(!status.persistentScreenshots)return plugin.screenshots({petId,enabled});
    let scope=saved;
    if(enabled && !scope && folders){
        // Verify storage *before* asking Android to persist a read grant.
        const candidate=crypto.randomUUID();
        try{
            folders.setItem(folderKey,candidate);
            scope=candidate;
        }catch{ /* A full device can still use a session-only picker. */ }
    }
    let keep=!!saved;
    try{
        const next=await plugin.screenshots({petId,enabled,scope});
        if(!next.cancelled)keep=enabled && !!next.folderSaved;
        return next;
    }finally{
        if(scope && !keep)clearScope(scope);
    }
}

async function restoreScreenshotFolder(status:AndroidPetStatus,petId:string){
    const scope=status.persistentScreenshots && folderScope();
    if(!scope)return;
    try{
        const next=await plugin.screenshots({petId,enabled:true,restore:true,scope});
        if(next.activePetId!==petId || owner?.token!==petId)return recordScreenshotRestore('stale');
        status.screenshots=next.screenshots;
        if(next.folderMissing)clearScope(scope);
        recordScreenshotRestore(next.folderMissing?'missing':next.screenshots?'restored':'unavailable');
    }catch{
        recordScreenshotRestore(owner?.token===petId?'bridge':'stale');
        // A temporary provider failure must not stop the pet or lose the
        // saved choice. A future session can try again without a picker.
    }
}

export async function readAndroidPetScreenshot(id:string,ticket='') {
    const active=owner;
    if(!active||isSelfPet(id)||!androidPetIsCurrent(id,ticket))return;
    const {image}=await plugin.readScreenshot({petId:active.token,ticket});
    if(active===owner && androidPetIsCurrent(id,ticket) && image?.startsWith('data:image/jpeg;base64,'))return image;
}

export async function finishAndroidPetScreenshot(id:string,ticket:string,line?:string,motion?:string) {
    if(!owner||owner.id!==id||owner.shot?.ticket!==ticket)return;
    const active=owner;
    window.clearTimeout(owner.shot.timer);
    active.lastShot=ticket;
    active.shot=undefined;
    await plugin.finishScreenshot({petId:active.token,ticket,line:line?.slice(0,240),motion}).catch(()=>{});
}

function sendCare(state?:PetState) {
    const active=owner;
    if(!active?.ready||!plugin.care)return;
    const data=state&&androidCare(state,active.id);
    const key=JSON.stringify(data??null);
    if(active.care===key)return;
    active.care=key;
    return plugin.care({petId:active.token,canShare:!isSelfPet(active.id),state:data}).catch(()=>{active.care=undefined;});
}

let listening:Promise<unknown>|undefined;
async function receive({petId,ticket,kind}:Incoming) {
    const active=owner;
    if(!active||active.token!==petId||!ticket||!androidPetIsCurrent(active.id))return;
    if(kind==='cancel'||kind==='timeout'){
        if(active.shot?.ticket===ticket){
            const {controller}=active.shot;
            active.lastShot=ticket;
            active.shot=undefined;
            controller.abort(kind==='timeout'?new DOMException('识图超时','TimeoutError'):undefined);
        }
        return;
    }
    if(kind==='decline'){petEvent('桌面截图拒绝');return;}
    if((kind==='shot'||kind==='photo')&&!isSelfPet(active.id)){
        // Resuming may deliver an already handled command. A stale command
        // must never start a second request or abort a newer one.
        if(active.shot?.ticket===ticket || active.lastShot===ticket)return;
        if(active.shot)active.lastShot=active.shot.ticket;
        active.shot?.controller.abort();
        petEvent('桌面截图确认');
        const controller=new AbortController();
        const timer=window.setTimeout(()=>controller.abort(new DOMException('识图超时','TimeoutError')),SHOT_TIMEOUT_MS);
        // Local cancellation still needs the final empty receipt so the
        // native window also stops waiting. Native cancellation cleared it above.
        controller.signal.addEventListener('abort',()=>window.clearTimeout(timer),{once:true});
        active.shot={ticket,controller,timer,until:performance.now()+SHOT_TIMEOUT_MS};
        if(onOverlay)onOverlay(active.id,{directShot:ticket,shotController:controller,...(kind==='photo'?{photo:true}:{})});
        else await finishAndroidPetScreenshot(active.id,ticket);
        return;
    }
    if(kind!=='care')return;
    const handle={petId,ticket};
    let state:ReturnType<typeof androidCare>;
    try {
        const cmd=await plugin.claim(handle);
        if(!cmd.kind)return;
        state=await runAndroidCare(active,cmd,()=>owner===active && androidPetIsCurrent(active.id));
    } catch(err) {
        // Never put a database exception or a profile field on another app's screen.
        const message=err instanceof Error?err.message:'';
        const error=['伙伴已休息','操作已失效','点心已变，请重新选择','行囊已变，请重新确认','团子币不够，口袋饼干可以免费领','团子币不够，可以改带免费饼干',
            '先修习对应课程再来吧','伙伴正在忙，等回来再出发吧','相册已满，请先整理一张明信片','这段插曲已结束'].includes(message)?message:'保存失败，请返回应用查看';
        await plugin.finishCare({...handle,error}).catch(()=>{});
        petEvent('桌面养成失败');
        return;
    }
    // The IDB transaction committed. A lost receipt must not report a failed save
    // or repeat a purchase. The native ticket accepts this same receipt only once.
    const receipt={...handle,state};
    await plugin.finishCare(receipt).catch(()=>plugin.finishCare(receipt).catch(()=>{}));
}

export async function stopAndroidPet() {
    if(owner){owner.ready=false;owner.shot?.controller.abort();}
    const result = await plugin.stop();
    if (result.activePetId) throw Error('stop');
    owner = undefined;
    return result;
}

class UnsupportedLookChange extends Error {}
async function prepareAppearance(char:CharacterProfile,scalePx:number,valid:()=>boolean,token?:string) {
    const {renderAndroidPetFrames, androidPetSizeDp} = await import('./androidFrames');
    // Old shells accept only 256px PNGs. Use the overlay display's density,
    // not the WebView's zoom-adjusted CSS pixel ratio.
    const status = await plugin.getStatus();
    if (!valid() || (token && status.activePetId !== token)) return;
    if (token && !status.canChangeLook) throw new UnsupportedLookChange();
    const {livePuppet,denseFrames,frameSideLimit,frameDensity} = status;
    const body=(char.chibiStudio?.vectorPet?.project?.figure as {body?:string}|undefined)?.body;
    let look:string|undefined;
    // A live puppet still needs the original crops and a bounded, offline
    // fallback. Keep the smaller set instead of retaining 98 HD bitmaps too.
    const wantsLive = livePuppet && (body==='01'||body==='02');
    const compact = wantsLive && await renderAndroidPetFrames(char,false,256,json=>{
        if(json.length<=2*1024*1024)look=json;
    });
    if (!valid()) return;
    const frames = compact && look && compact.lift ? compact : frameSideLimit && frameDensity && frameSideLimit>256 && frameDensity>0
        ? await renderAndroidPetFrames(char,denseFrames===true,
            Math.max(256,Math.min(frameSideLimit,Math.round(androidPetSizeDp(char,scalePx)*frameDensity))))
        : await renderAndroidPetFrames(char,denseFrames===true);
    if (!valid()) return;
    return {appearance:{frames,...(look && frames.lift && {look})},androidPetSizeDp,extendedReactions:status.extendedReactions===true};
}

// One render at a time. Only the newest committed outfit is worth handing off.
// The token (including across a space switch) wins over the character's ID.
async function refreshLook(active:Session) {
    const current=()=>owner===active && androidPetIsCurrent(active.id);
    try {
        while(active.nextLook && current()) {
            const slot=active.nextLook;
            active.nextLook=undefined;
            const source={...active.source,chibiStudio:{...active.source.chibiStudio,vectorPet:slot}};
            const valid=()=>current() && !active.nextLook;
            let phase:'prepare'|'apply'='prepare';
            try {
                const built=await prepareAppearance(source,active.scale,valid,active.token);
                if(!built || !valid()){
                    recordLookSync(current() && active.nextLook?'superseded':'stale');
                    continue;
                }
                phase='apply';
                const scalePx=active.scale;
                const result=await plugin.changeLook({petId:active.token,...built.appearance,scalePx,
                    sizeDp:built.androidPetSizeDp(source,scalePx)});
                if(current() && result.activePetId===active.token){
                    active.source=source;
                    recordLookSync('applied');
                }else recordLookSync('stale');
            } catch(error) {
                if(!valid())recordLookSync(current()?'superseded':'stale');
                else{
                    recordLookSync(error instanceof UnsupportedLookChange?'unsupported':phase);
                    onOverlay?.(active.id,{lookFailed:true});
                }
            }
        }
    } finally {
        if(active.nextLook){
            active.nextLook=undefined;
            recordLookSync('stale');
        }
        active.updatingLook=undefined;
    }
}

function costume(event:Event) {
    const detail=(event as CustomEvent<{id:string;slot:VectorPetStudioSlot}>).detail;
    const active=owner;
    if(!active || !detail?.slot?.project || !androidPetIsCurrent(detail.id))return;
    if(active.nextLook)recordLookSync('superseded');
    active.nextLook=detail.slot;
    active.updatingLook??=refreshLook(active);
}

// A save is already durable. Give the phone a chance to display it before
// the WebView is backgrounded, without blocking the wardrobe on a stalled bridge.
export async function waitForAndroidPetLook(id:string,slot:VectorPetStudioSlot):Promise<boolean> {
    const active=owner;
    if(!active || !androidPetIsCurrent(id))return false;
    if(active.updatingLook){
        let timer:number|undefined;
        try {
            await Promise.race([active.updatingLook,new Promise<void>(done=>{timer=window.setTimeout(done,6000);})]);
        } catch {
            return false;
        } finally {
            window.clearTimeout(timer);
        }
    }
    return owner===active && androidPetIsCurrent(id) && active.source.chibiStudio?.vectorPet===slot;
}

export async function startAndroidPet(char: CharacterProfile, scalePx: number, valid: () => boolean, state?: PetState) {
    const built=await prepareAppearance(char,scalePx,()=>valid() && released.includes(char.id) && !document.hidden);
    if (!built) return;
    const {appearance,androidPetSizeDp,extendedReactions}=built;
    const lines = androidReactionLines(state, char.id, extendedReactions);
    const roamMode = resolveRoamMode(state ?? {});
    if(plugin.addListener)await (listening??=plugin.addListener('petCommand',receive).catch(()=>{listening=undefined;}));
    if(!valid()||document.hidden||!released.includes(char.id))return;
    const current:Session = {id:char.id,name:char.name,token:crypto.randomUUID(),source:char,dp:androidPetSizeDp,
        scale:scalePx,settings:JSON.stringify({lines,roamMode}),extendedReactions,ready:false};
    owner?.shot?.controller.abort();
    owner = current;
    let result: AndroidPetStatus;
    try {
        result = await plugin.start({petId: current.token, ...appearance, scalePx, sizeDp:androidPetSizeDp(char,scalePx), lines, roamMode});
        if (result.activePetId !== current.token) throw Error('start');
        current.ready = true;
        if(owner===current){
            await sendCare(state);
            result.canShare=!isSelfPet(char.id);
            if(result.canShare && owner===current && valid() && released.includes(char.id))
                await restoreScreenshotFolder(result,current.token);
        }
    } catch (error) {
        if (owner === current) owner = undefined;
        throw error;
    }
    if (!released.includes(char.id) || !valid()) {
        if (owner === current) await stopAndroidPet();
        return;
    }
    return result;
}

export function syncReleasedAndroidPets(ids: readonly string[], state?: PetState) {
    released = ids;
    const active = owner;
    if (!active) return;
    if (!ids.includes(active.id)) { void stopAndroidPet().catch(() => {}); return; }
    if (!active.ready || !state) return;
    sendCare(state);
    const scalePx = resolvePetScalePx(state);
    const lines = androidReactionLines(state, active.id, active.extendedReactions);
    const roamMode = resolveRoamMode(state);
    const encoded = JSON.stringify({lines,roamMode});
    if (active.scale === scalePx && active.settings === encoded) return;
    active.scale = scalePx;
    active.settings = encoded;
    void plugin.update({petId: active.token, scalePx, sizeDp: active.dp(active.source,scalePx), lines, roamMode}).catch(() => {
        // Avoid keeping an outdated set of lines alive if an update failed.
        if (owner === active && active.settings === encoded && active.scale === scalePx) void stopAndroidPet().catch(() => {});
    });
}

export function watchAndroidPet() {
    if (!hasAndroidPet()) return;
    let disposed = false, checking = false;
    const check = async () => {
        if (document.hidden || checking || disposed) return;
        checking = true;
        const active = owner;
        try {
            const status = await androidPetStatus();
            if (disposed || active !== owner || document.hidden) return;
            if (status.activePetId && !androidPetOwner(status)) { await stopAndroidPet(); return; }
            if (!active?.ready) return;
            if (!status.activePetId) { active.shot?.controller.abort(); owner = undefined; return; }
            // Returning via 更多 while a dialog covers the stage must not consume the menu.
            if (!onOverlay) { deferredCheck = check; return; }
            if (Number.isInteger(status.scalePx) && clampPetScalePx(status.scalePx) === status.scalePx
                && status.scalePx !== active.scale) {
                active.scale = status.scalePx;
                onOverlay(active.id, {scale: active.scale});
            }
            const action = await plugin.consumeMenu({petId:active.token});
            if ((action.open||action.screenshot) && !disposed && owner===active) onOverlay?.(active.id,action);
        } catch { /* The settings sheet also offers a manual retry. */ }
        finally { checking = false; }
    };
    const leave = () => { if (owner) void stopAndroidPet().catch(() => {}); };
    void check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    window.addEventListener('pagehide', leave);
    window.addEventListener('desktop-pet-costume', costume);
    return () => {
        disposed = true;
        if (deferredCheck === check) deferredCheck = undefined;
        document.removeEventListener('visibilitychange', check);
        window.removeEventListener('focus', check);
        window.removeEventListener('pagehide', leave);
        window.removeEventListener('desktop-pet-costume', costume);
        leave();
    };
}
