import { getBlobForRef, isBlobRef } from '../../utils/blobRef';
import { resolveBuiltinSullyAssetUrl } from '../../utils/builtinSullyAssets';
import { getRoom, vrRoomInPackage } from '../../utils/vrWorld/constants';
import { VR_ROOM_ART } from './roomArt';
import { CHRISTMAS_COSTUMES } from '../../utils/vrWorld/kanataChristmas';
import snow from '../../assets/kanata-photo-snow.svg';
import train from '../../assets/kanata-photo-train.svg';
import tree from '../../assets/kanata-photo-tree.svg';
import sar from '../../assets/sar-club-room-christmas.png';
import { drawKanataRoom } from './kanataRoomPhotoArt';
import { coverSize, frame, poseWidth, type Pose, type View } from './christmasPhotoLayout';

export type Person = Pose & { name: string; img?: string; avatar?: boolean };
export type Backdrop = { id: string; name: string; src?: string; room?: string };
export const locations: Backdrop[] = [
    { id: 'train', name: '圣诞特快', src: train }, { id: 'tree', name: '壁炉旁', src: tree },
    { id: 'sar', name: 'SAR 活动室', src: sar },
    ...(Object.keys(VR_ROOM_ART) as (keyof typeof VR_ROOM_ART)[]).filter(vrRoomInPackage)
        .map(id => ({ id, name: getRoom(id).name, room: VR_ROOM_ART[id] })),
];

type Ctx = CanvasRenderingContext2D;
const partUrl = (part: string) => import.meta.env.BASE_URL + 'kanata-christmas/' + part + '.svg';
const outfit = (p: Pose) => CHRISTMAS_COSTUMES.find(c => c.id === p.costume);
export function sources(people: Person[]) {
    const required = new Set<string>(), portraits = new Set<string>();
    for (const p of people) {
        if (!p.img || p.avatar) required.add(snow);
        if (p.img) (p.avatar ? portraits : required).add(p.img);
        for (const part of outfit(p)?.parts ?? []) required.add(partUrl(part));
    }
    // A missing profile picture still has a complete snow guest underneath.
    return [...new Set([...required, ...portraits])].map(src => ({ src, optional: !required.has(src) }));
}

export async function loadPhotoArt(value: string, signal: AbortSignal): Promise<HTMLImageElement> {
    const blob = isBlobRef(value) ? await getBlobForRef(value) : null;
    if (isBlobRef(value) && !blob) throw new Error('形象图片尚未恢复。');
    const url = blob ? URL.createObjectURL(blob) : resolveBuiltinSullyAssetUrl(value) ?? value;
    try {
        signal.throwIfAborted();
        const image = new Image();
        image.crossOrigin = 'anonymous';
        const stop = () => image.removeAttribute('src');
        signal.addEventListener('abort', stop, { once: true });
        try {
            image.src = url;
            await image.decode();
            signal.throwIfAborted();
            return image;
        } finally { signal.removeEventListener('abort', stop); }
    } finally { if (blob) URL.revokeObjectURL(url); }
}

// Room art that fails to load must not prevent taking a photo offline. Freeze whichever
// backdrop wins before enabling the shutter, and cancel it on a location change.
export async function backgroundArt(location: Backdrop, signal: AbortSignal) {
    if (location.src) return loadPhotoArt(location.src, signal);
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener('abort', cancel, { once: true });
    const timer = window.setTimeout(cancel, 1400);
    try { return await loadPhotoArt(location.room!, controller.signal); }
    catch (error) {
        signal.throwIfAborted();
        console.warn('[彼方合影] 房间底图加载失败，改用手绘底图', location.id, error);
    } finally { clearTimeout(timer); signal.removeEventListener('abort', cancel); }
    const canvas = document.createElement('canvas');
    canvas.width = frame.width; canvas.height = frame.height;
    drawKanataRoom(canvas.getContext('2d')!, location.id);
    return canvas;
}

export function backgroundSize(image: HTMLImageElement | HTMLCanvasElement) {
    return 'naturalWidth' in image ? coverSize(image.naturalWidth, image.naturalHeight) : coverSize(image.width, image.height);
}

function snowGuest(ctx: Ctx, body: HTMLImageElement, avatar?: HTMLImageElement) {
    ctx.drawImage(body, 0, 0, 472, 472);
    if (!avatar) return;
    // Cover the cheeks too, including when the portrait has transparent corners.
    ctx.save();
    ctx.beginPath(); ctx.ellipse(236, 238, 144, 54, 0, 0, 2 * Math.PI);
    ctx.fillStyle = '#fffdf7'; ctx.fill();
    ctx.translate(138, 105);
    ctx.beginPath(); ctx.arc(98, 98, 98, 0, 2 * Math.PI); ctx.clip();
    const scale = 196 / Math.min(avatar.naturalWidth, avatar.naturalHeight);
    const w = avatar.naturalWidth * scale, h = avatar.naturalHeight * scale;
    ctx.drawImage(avatar, (196 - w) / 2, (196 - h) / 2, w, h);
    ctx.restore();
}

function drawPerson(ctx: Ctx, actor: Person, art: Map<string, HTMLImageElement>, dino: HTMLImageElement) {
    const size = poseWidth(actor) * 12;
    ctx.save();
    ctx.translate(actor.x * 12, actor.y * 9);
    ctx.scale(size / 472, size / 472);
    ctx.translate(-236, -472);
    ctx.fillStyle = 'rgba(45,24,18,.26)';
    ctx.beginPath(); ctx.ellipse(236, 427, 143, 24, 0, 0, 2 * Math.PI); ctx.fill();
    ctx.save();
    if (actor.flip) { ctx.translate(472, 0); ctx.scale(-1, 1); }
    const outfitArt = outfit(actor), image = actor.img ? art.get(actor.img) : undefined;
    const isSnow = !image || actor.avatar;
    ctx.save();
    if (outfitArt?.clip) {
        ctx.beginPath(); ctx.ellipse(236, 472*.52, 118, 472*.22, 0, 0, 2*Math.PI); ctx.clip();
    }
    if (isSnow) snowGuest(ctx, art.get(snow)!, image);
    else {
        const s = 472 / Math.max(image.naturalWidth, image.naturalHeight);
        const w = image.naturalWidth * s, h = image.naturalHeight * s;
        ctx.drawImage(image, (472-w)/2, (472-h)/2, w, h);
    }
    ctx.restore();
    for (const part of outfitArt?.parts || []) {
        const snowHat = isSnow && part === 'hat';
        if (isSnow && (snowHat || part === 'beard')) {
            // The white trim would disappear into the snow without a little shade.
            ctx.shadowColor = 'rgba(141, 173, 205, .34)';
            ctx.shadowOffsetY = size * .015;
        }
        ctx.drawImage(art.get(partUrl(part))!, snowHat ? 24 : 0, snowHat ? 14 : 0, 472, 472);
        ctx.shadowOffsetY = 0;
    }
    ctx.restore();
    if (actor.id === 'aiven') {
        ctx.translate(184, 370); ctx.rotate(-.09);
        ctx.shadowColor = 'rgba(78,30,22,.65)'; ctx.shadowBlur = 8; ctx.shadowOffsetY = 3;
        ctx.drawImage(dino, -96, -78, 176, 165);
    }
    ctx.restore();
}

export function drawPhoto(ctx: Ctx, bg: HTMLImageElement | HTMLCanvasElement,
    view: View, people: Person[], art: Map<string, HTMLImageElement>, dino: HTMLImageElement) {
    ctx.fillStyle = '#fffaf0';
    ctx.fillRect(0, 0, frame.w, frame.h);
    ctx.save(); ctx.translate(frame.x, frame.y);
    ctx.beginPath(); ctx.rect(0, 0, frame.width, frame.height); ctx.clip();
    const size = backgroundSize(bg);
    const w = size.width * view.zoom * frame.width / 100, h = size.height * view.zoom * frame.height / 100;
    ctx.drawImage(bg, (frame.width - w) / 2 + frame.width * view.x / 100,
        (frame.height - h) / 2 + frame.height * view.y / 100, w, h);
    for (const p of [...people].sort((a,b) => a.y-b.y)) drawPerson(ctx, p, art, dino);
    ctx.restore();

    ctx.save();
    ctx.translate(93, 1064); ctx.rotate(-.035);
    ctx.font = 'bold 60px "Kaiti SC", STKaiti, KaiTi, serif';
    ctx.fillStyle = '#354c40'; ctx.fillText('彼方圣诞特快', 0, 0);
    ctx.font = '42px "Kaiti SC", STKaiti, KaiTi, serif';
    ctx.fillText('全程一米四。', 416, 2);
    ctx.restore();
    ctx.save(); ctx.translate(1052, 1032); ctx.rotate(.045);
    ctx.fillStyle = '#bc7167'; ctx.font = '42px monospace';
    ctx.textAlign = 'center'; ctx.fillText('2026.12.25',0,15);
    ctx.restore();
}

export function capturePhoto(canvas: HTMLCanvasElement) {
    return new Promise<Blob>((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('没有拍好，请再试一次。')), 'image/png'));
}
