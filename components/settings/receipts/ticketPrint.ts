import { resolveRefToDataUrl } from '../../../utils/blobRef';
import { loadPetRuntime, type Project } from '../../../utils/desktopPet/runtime';
import type { ReceiptMonth } from '../../../utils/supportReceiptQuery';
import clockFront from '../../../assets/sully-support/receipts/rail-clock-front.webp';
import clockBack from '../../../assets/sully-support/receipts/rail-clock-back.webp';
import snowFront from '../../../assets/sully-support/receipts/rail-snow-front.webp';
import snowBack from '../../../assets/sully-support/receipts/rail-snow-back.webp';
import lightsFront from '../../../assets/sully-support/receipts/rail-lights-front.webp';
import lightsBack from '../../../assets/sully-support/receipts/rail-lights-back.webp';
import aquaFront from '../../../assets/sully-support/receipts/rail-aqua-front.webp';
import aquaBack from '../../../assets/sully-support/receipts/rail-aqua-back.webp';

import clockPaper from '../../../assets/sully-support/receipts/rail-clock-paper.webp';
import snowPaper from '../../../assets/sully-support/receipts/rail-snow-paper.webp';
import lightsPaper from '../../../assets/sully-support/receipts/rail-lights-paper.webp';
import aquaPaper from '../../../assets/sully-support/receipts/rail-aqua-paper.webp';

export const routes = [
    { title:'借一分钟', line:'钟慢了一分钟，刚好够我说声谢谢。', ink:'#0a1e49', paper:clockPaper, front:clockFront, back:clockBack, note:'猫把今年最后一分钟留给你了。\n谢谢你陪我们坐到这一站。' },
    { title:'初雪缆车', line:'靠窗的位置给你。今年的第一场雪，一起看吧。', ink:'#2b4966', paper:snowPaper, front:snowFront, back:snowBack, note:'第一片雪，落在我们这节车厢。\n谢谢你送来的暖意。' },
    { title:'灯火到站', line:'远远就认出你了。看，我两只爪子都举起来了。', ink:'#48282c', paper:lightsPaper, front:lightsFront, back:lightsBack, note:'我在亮灯的那扇窗等你。\n谢谢你又来找我玩。' },
    { title:'水族夜行', line:'我数过了，第三只水母游过去的时候，正好可以许愿。', ink:'#09374b', paper:aquaPaper, front:aquaFront, back:aquaBack, note:'熄灯以后，整片海从窗前游过。\n谢谢你请我看鱼。' },
] as const;
export type TicketRoute = typeof routes[number];
export type TicketPhoto = { kind: 'chibi'; portraits: (string | undefined)[] } | { kind: 'pet'; portraits: Project[] };

async function decode(url: string) {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
}

const photoWindow = { x:40, y:74, width:411, height:264, radius:31, sill:308 };
const photoCenter = Math.round(photoWindow.x + photoWindow.width / 2);

// Work in ticket coordinates. Leave space at the rounded corners and keep the
// same sill for the SVG viewport, the live canvas and both PNG layouts.
function petFrame(count: number) {
    const spacing = count === 3 ? 132 : 184;
    const halfWidth = Math.floor((photoWindow.width - spacing * (count - 1)) / 2) - 9;
    const top = photoWindow.y + 10;
    return { spacing, halfWidth, top, height: photoWindow.y + photoWindow.height - top };
}

async function desktopPortrait(project: Project, count: number) {
    const runtime = await loadPetRuntime();
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:-9999px;top:0;width:472px;height:472px';
    document.body.append(host);
    try {
        const svg = await runtime.postcardPose(host, project, 'lieBubble', 1.5);
        if (!svg || !svg.dataset.ledge) throw Error('Missing pose');
        // A standalone SVG image clips everything outside its viewBox, even
        // with overflow="visible". Measure the posed artwork before decoding.
        const anchorX = 236;
        const anchorY = 472 * Number(svg.dataset.ledge);
        const bounds = svg.getBBox();
        const { halfWidth, top, height } = petFrame(count);
        const above = photoWindow.sill - top;
        const scale = Math.min(
            (count === 3 ? 173 : 251) / 324,
            (above - 2) / Math.max(1, anchorY - bounds.y),
            (halfWidth - 2) / Math.max(1, anchorX - bounds.x, bounds.x + bounds.width - anchorX),
        );
        svg.setAttribute('viewBox', [anchorX - halfWidth / scale, anchorY - above / scale,
            2 * halfWidth / scale, height / scale].join(' '));
        svg.setAttribute('width', String(2 * halfWidth * 3));
        svg.setAttribute('height', String(height * 3));
        const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
        try { return await decode(url); } finally { URL.revokeObjectURL(url); }
    } finally { host.remove(); }
}

export async function ticketPortraits(photo: TicketPhoto) {
    if (photo.kind === 'pet') return Promise.all(photo.portraits.map(project => desktopPortrait(project, photo.portraits.length)));
    return Promise.all(photo.portraits.map(async src => {
        if (!src) return null;
        const url = await resolveRefToDataUrl(src);
        if (!url || (!/^(?:data:image\/|blob:)/.test(url) && new URL(url, location.href).origin !== location.origin)) throw Error('Unavailable local image');
        return decode(url);
    }));
}

export async function ticketPlates(route: TicketRoute) {
    const [face, plate] = await Promise.all([decode(route.front), decode(route.back)]);
    return { face, plate, route };
}

const graphemes = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('zh', { granularity:'grapheme' }) : null;
function drawNote(ctx: CanvasRenderingContext2D, note: string) {
    // Only measure as far as the last printable line, even for a long pasted note.
    const paragraphs = note.split(/\r?\n/, 8);
    if (paragraphs.length > 7) return false;
    fit: for (let size = 21; size >= 15; size -= 1) {
        ctx.font = size + 'px STKaiti,KaiTi,serif';
        const lines: string[] = [];
        const maxLines = Math.floor(140 / (size * 1.2));
        for (const paragraph of paragraphs) {
            if (lines.length >= maxLines) continue fit;
            let current = '';
            for (const part of graphemes?.segment(paragraph) ?? paragraph) {
                const char = typeof part === 'string' ? part : part.segment;
                const width = ctx.measureText(current + char).width;
                if (current && width > 298 && !(width <= 324 && '，。！？、：；…」）》”.!?'.includes(char))) {
                    lines.push(current);
                    if (lines.length >= maxLines) continue fit;
                    current = '';
                }
                current += char;
            }
            lines.push(current);
        }
        const lineHeight = Math.min(32, Math.floor(140 / lines.length));
        if (lineHeight < size * 1.2) continue;
        lines.forEach((line, i) => ctx.fillText(line, 524, 157 + size + i * lineHeight, 298));
        return true;
    }
    return false;
}

// Match the 860 × 410 coordinates of the SVG artwork. Both modes share one window.
export interface TicketPrint {
    plates: Awaited<ReturnType<typeof ticketPlates>>;
    people: (HTMLImageElement | null)[];
    names: string[];
    pets: boolean;
    signature: string;
    note: string;
    month: ReceiptMonth;
}

function drawBack(ctx: CanvasRenderingContext2D, {plates, people, names, pets, signature, note, month}: TicketPrint) {
    ctx.drawImage(plates.plate, 0, 0, 860, 410);
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(photoWindow.x, photoWindow.y, photoWindow.width, photoWindow.height, photoWindow.radius);
    ctx.clip();
    const frame = petFrame(people.length);
    people.forEach((image, i) => {
        const triple = people.length === 3;
        const center = photoCenter + (i - (people.length-1)/2) * (pets ? frame.spacing : triple ? 132 : 173);
        if (!image) {
            // Initial seal for people with no figure yet. Never substitute a stranger's portrait.
            ctx.save();
            ctx.translate(center,211);
            if (triple) ctx.scale(.77,.77);
            ctx.rotate((i%2 ? 1 : -1)*.09);
            ctx.fillStyle = '#fffaeb';
            ctx.beginPath();
            ctx.arc(0,0,69,0,2*Math.PI);
            ctx.fill();
            ctx.fillStyle = plates.route.ink;
            ctx.strokeStyle = plates.route.ink;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.arc(0,0,62,0,2*Math.PI);
            ctx.stroke();
            ctx.textAlign='center';
            ctx.font='bold 51px STZhongsong,serif';
            ctx.fillText(Array.from(names[i])[0] || '旅',0,14,96);
            ctx.font='bold 12px monospace';
            ctx.fillText('★   0'+(i+1)+'   ★',0,42,90);
            ctx.restore();
        } else if (pets) {
            ctx.drawImage(image, center - frame.halfWidth, frame.top, 2 * frame.halfWidth, frame.height);
        } else {
            const scale = (triple ? 160 : 228) / Math.max(image.naturalWidth, image.naturalHeight);
            const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
            ctx.drawImage(image, center - w / 2, (triple ? 228 : 212) - h / 2, w, h);
        }
    });
    ctx.restore();
    ctx.fillStyle = plates.route.ink;
    ctx.font = 'bold 34px STZhongsong,STSong,SimSun,serif';
    if (ctx.measureText(signature).width > 375) {
        const chars = graphemes ? Array.from(graphemes.segment(signature), x=>x.segment) : Array.from(signature);
        const middle = Math.ceil(chars.length/2);
        ctx.font = 'bold 26px STZhongsong,STSong,SimSun,serif';
        ctx.fillText(chars.slice(0,middle).join(''),520,105,300);
        ctx.fillText(chars.slice(middle).join(''),520,137,300);
    } else ctx.fillText(signature, 520, 126, 300);
    ctx.font = 'bold 17px "Courier New",monospace';
    ctx.fillText(month.slice(0,4) + ' . ' + month.slice(4), 523, 359);
    return drawNote(ctx, note.trim() || plates.route.note);
}

export function paintPreview(view: HTMLCanvasElement, ticket: TicketPrint, width: number) {
    const height = Math.round(width * 410 / 860);
    if (view.width !== width) view.width = width;
    if (view.height !== height) view.height = height;
    const ctx = view.getContext('2d')!;
    ctx.setTransform(1,0,0,1,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.scale(width / 860, height / 410);
    ctx.imageSmoothingQuality = 'high';
    return drawBack(ctx, ticket);
}

// Keep the original artwork at 1720 x 820 per face. Placement and shadows belong to
// the keepsake only, so the interactive card never pays the cost of drawing the scene.
function placePaper(ctx: CanvasRenderingContext2D, x: number, y: number, degrees: number, print: () => void) {
    ctx.save();
    ctx.translate(x,y);
    ctx.rotate(degrees * Math.PI / 180);
    ctx.translate(-430,-205);
    ctx.beginPath();
    ctx.roundRect(0,0,860,410,9);
    ctx.save();
    ctx.fillStyle = '#f9f5eb';
    ctx.shadowColor = 'rgba(5,13,35,.26)';
    ctx.shadowOffsetY = 24;
    ctx.shadowOffsetX = 7;
    ctx.shadowBlur = 34;
    ctx.fill();
    ctx.shadowColor = 'rgba(7,10,25,.45)';
    ctx.shadowOffsetY = 5;
    ctx.shadowOffsetX = 1;
    ctx.shadowBlur = 7;
    ctx.fill();
    ctx.restore();
    ctx.clip();
    print();
    ctx.restore();
}

export async function ticketPng(ticket: TicketPrint, poster: boolean) {
    const canvas = document.createElement('canvas');
    canvas.width = poster ? 2000 : 1720;
    canvas.height = poster ? 2500 : 1680;
    try {
        const ctx = canvas.getContext('2d')!;
        ctx.scale(2,2);
        const front = () => ctx.drawImage(ticket.plates.face, 0, 0, 860, 410);
        const back = () => {
            if (!drawBack(ctx, ticket)) throw Error('Ticket text overflow');
        };
        if (poster) {
            const paper = await decode(ticket.plates.route.paper);
            ctx.drawImage(paper,0,0,1000,1250);
            placePaper(ctx,516,900,1.95,back);
            placePaper(ctx,485,450,-2.25,front);
        } else {
            front();
            ctx.translate(0,430);
            back();
        }
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw Error('PNG');
        return blob;
    } finally {
        canvas.width = canvas.height = 0;
    }
}
