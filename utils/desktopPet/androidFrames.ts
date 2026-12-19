import type {CharacterProfile} from '../../types';
import {getBlobForRef,isBlobRef} from '../blobRef';
import {loadPetRuntime,PET_POSES,segmentedProject,type PetFrames} from './runtime';
import {petImage,PET_SIZE_PX} from './state';

const LEGACY_SIZE=256;
// The default 98 cropped poses occupy ~50 MiB at 576px. Avoid rendering
// a full-density set that the native service would have to downsample.
const MAX_SIZE=576;
// Bound the aggregate string before the WebView duplicates it for Capacitor.
const MAX_FRAME_CHARS=1024*1024;
const MAX_TOTAL_CHARS=12*1024*1024;
const ARTBOARD=472;
const FRAME_UNITS=544;
const BOTTOM_CUT=244;
const PNG_PREFIX='data:image/png;base64,';
const NO_IMAGE='请先在造型室保存造型，或换用本机手办或头像';

// DesktopPetStage uses 1.05 × the setting for still art. A segmented puppet
// uses 3.5 of those slots per 788 drawing units. Convert the whole PNG (bleed
// included) to dp; Android crops its touch window to the painted area.
export function androidPetSizeDp(char:CharacterProfile,scalePx:number){
    const live=(Number.isFinite(scalePx)?scalePx:PET_SIZE_PX.md)*1.05;
    const dp=segmentedProject(char)?live*3.5/788*FRAME_UNITS:live;
    return Math.min(360,Math.max(40,Math.round(dp)));
}

async function stillFrame(src:string,avatar:boolean,units:number,size:number){
    let temporary:string|undefined;
    try{
        if(isBlobRef(src)){
            const blob=await getBlobForRef(src);
            if(!blob)throw Error(NO_IMAGE);
            temporary=URL.createObjectURL(blob);
            src=temporary;
        }else if(!/^data:image\//i.test(src)){
            const url=new URL(src,document.baseURI);
            if(url.origin!==location.origin || (url.protocol!=='blob:' &&
                (url.protocol!==location.protocol || !/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(url.pathname))))throw Error(NO_IMAGE);
            src=url.href;
        }
        const image=new Image();
        image.src=src;
        await image.decode();
        const canvas=document.createElement('canvas');
        canvas.width=canvas.height=size;
        const ctx=canvas.getContext('2d')!;
        const w=image.naturalWidth,h=image.naturalHeight;
        if(!w || !h)throw Error(NO_IMAGE);
        const side=size*ARTBOARD/units;
        const scale=side/(avatar?Math.min(w,h):Math.max(w,h));
        if(avatar){
            ctx.arc(size/2,size/2,side/2,0,2*Math.PI);
            ctx.clip();
        }
        ctx.imageSmoothingQuality='high';
        ctx.drawImage(image,(size-w*scale)/2,(size-h*scale)/2,w*scale,h*scale);
        return canvas;
    }finally{
        if(temporary)URL.revokeObjectURL(temporary);
    }
}

// Never normalize to the union of painted pixels. A peek moves the art to
// the screen edge and would otherwise shrink every other pose.
function encoder(size:number){
    let total=0;
    return async (frame:HTMLCanvasElement|string)=>{
        // The runtime may have already encoded and released this frame.
        if(typeof frame==='string')return frame;
        if(frame.width!==size || frame.height!==size)throw Error(NO_IMAGE);
        // WebView's toBlob can wait several seconds per frame for an idle
        // slot when the foreground pet is animated. Give each bounded PNG
        // its own task so input can run between frames, without waiting for
        // idle callbacks or keeping extra Blob and FileReader copies.
        await new Promise<void>(resolve=>setTimeout(resolve,0));
        const pixels=frame.getContext('2d')!.getImageData(0,0,size,size).data;
        let i=3;
        while(i<pixels.length&&!pixels[i])i+=4;
        if(i>=pixels.length)return;
        const data=frame.toDataURL('image/png');
        if(!data.startsWith(PNG_PREFIX))throw Error('无法生成桌宠图片');
        const result=data.slice(PNG_PREFIX.length);
        total+=result.length;
        if(size>LEGACY_SIZE && (result.length>MAX_FRAME_CHARS || total>MAX_TOTAL_CHARS))
            throw Error('桌宠高清帧过大');
        return result;
    };
}

async function encode(frames:PetFrames<HTMLCanvasElement|string>,png:ReturnType<typeof encoder>):Promise<PetFrames<string>>{
    const idle=await png(frames.idle);
    if(!idle)throw Error(NO_IMAGE);
    const result:PetFrames<string>={idle};
    // Let the WebView process input between encodes. Avoid scheduling every
    // canvas at once, especially on low-memory devices with custom textures.
    for(let i=0;i<PET_POSES.length;i+=2){
        await Promise.all(PET_POSES.slice(i,i+2).map(async key=>{
            const value=frames[key] && await png(frames[key]);
            if(value)result[key]=value;
        }));
    }
    return result;
}

// The caller has already applied stagePet, including the selected still mode.
export async function renderAndroidPetFrames(char:CharacterProfile,dense=true,requestedSide=LEGACY_SIZE,onLook?:(json:string)=>void):Promise<PetFrames<string>>{
    const vector=char.chibiStudio?.vectorPet;
    const units=segmentedProject(char)?FRAME_UNITS:ARTBOARD;
    const side=Number.isFinite(requestedSide)?Math.max(LEGACY_SIZE,Math.min(MAX_SIZE,Math.round(requestedSide))):LEGACY_SIZE;
    const sizes=side>384?[side,384,LEGACY_SIZE]:side>LEGACY_SIZE?[side,LEGACY_SIZE]:[LEGACY_SIZE];
    if(vector?.project){
        try{
            const runtime=await loadPetRuntime();
            // Reduce pixels before dropping any motion samples. Each attempt
            // keeps one scale across cycles, cropped poses and the grip.
            const render=async(size:number,dense:boolean)=>{
                const png=encoder(size);
                const options={size,units,bottomCut:BOTTOM_CUT*size/LEGACY_SIZE,encodeFrame:png,dense,...(onLook && {onLook})};
                return encode(await runtime.renderPetPoses(vector.project,options),png);
            };
            for(const size of sizes){
                try{return await render(size,dense);}
                catch{/* Retry the complete sequence at the legacy resolution. */}
            }
            if(dense)return await render(LEGACY_SIZE,false);
        }catch{
            // Match PetFigure's fallback when a restored look is missing its artwork.
        }
    }
    for(const src of new Set([vector?.img,petImage(char),char.avatar])){
        if(!src)continue;
        for(const size of sizes){
            try{return await encode({idle:await stillFrame(src,src===char.avatar,units,size)},encoder(size));}
            catch{/* A missing local thumbnail may still have a usable avatar. */}
        }
    }
    throw Error(NO_IMAGE);
}
