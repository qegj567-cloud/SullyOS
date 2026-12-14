import {chatSize,exportSize,reactions} from './stickerCatalog';
export * from './stickerCatalog';
export { deliverStickerPack } from './stickerDelivery';

type StickerSize=typeof chatSize|typeof exportSize;
export async function drawReaction(scene:typeof reactions[number],draw:(scene:number,phase:number)=>HTMLCanvasElement,signal:AbortSignal,size:StickerSize=chatSize){
    const index=reactions.indexOf(scene);
    const {encode}=await import('./stickerPump');
    signal.throwIfAborted();
    return encode(size,scene.frames,40,size===chatSize,signal,(ctx,i)=>{
        // Start on the chosen key pose even in apps that only display a static PNG.
        const phase=((i+scene.start)%scene.frames)/scene.frames;
        ctx.drawImage(draw(index,phase),0,0,size,size);
    });
}
