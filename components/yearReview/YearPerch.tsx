/**
 * 报告里不站在雪堆上、而是和数字待在一起的小人：趴在数字和卡片的上沿，坐在卡片和柱子上。
 * 哪些页这样排、为什么数字上只趴不坐，见 docs/year-review.md「和数字待在一起的小人」。
 */
import React, { useEffect, useState } from 'react';
import { loadPetRuntime, type Project } from '../../utils/desktopPet/runtime';
import type { YearReviewPageId } from '../../utils/yearReview/copy';
import type { YearReviewNumbers } from '../../utils/yearReview/numbers';
import { photoMembers, type PhotoFigure, type PhotoSlot, type YearPhoto } from '../../utils/yearReview/photo';
import TokenImg from '../os/TokenImg';
import { LivePet } from './YearPhotoScene';
import './yearPhoto.css';

/** 桌宠动作目录里的编号；sit 是专门给这里用的坐姿。 */
export type PerchPose = 'sit' | 'lieBubble' | 'hideChat' | 'doze';

/** 静态图取动作里的哪一秒 */
const STILL_AT: Record<PerchPose, number> = { sit: 0, lieBubble: 1.5, hideChat: 1.2, doze: 2 };
/** 整张画布的边长。头顶到坐面约 107 像素，到趴着的手约 82 像素 */
const SIZE = 180;
/** 上方要让出来的高度，已经扣掉段落之间原有的空 */
export const ROOM: Record<PerchPose, number> = { sit: 94, lieBubble: 62, hideChat: 62, doze: 66 };

/** 这一页的小人能不能和数字待在一起。只有分片桌宠摆得出这些姿势，有一个不是就两人都留在雪堆上。 */
export function perching(page: YearReviewPageId, numbers: YearReviewNumbers, photo: YearPhoto): boolean {
    const members = photoMembers(photo);
    if (!members.length || !members.every(({ figure }) => ['01', '02'].includes((figure.project?.figure as { body?: string } | undefined)?.body ?? ''))) return false;
    switch (page) {
        case 'withChar': case 'firstTalk': case 'bestMonth': case 'letter': return true;
        case 'recalled': case 'story': case 'lights': return true;
        case 'neural': return !!numbers.bond?.milestone;
        case 'wishes': return !!numbers.bond?.wishes.fulfilled;
        case 'total': return numbers.total.messages > 0;
        case 'hours': return numbers.hours.peakHour !== null;
        default: return false;
    }
}

interface Still { src: string; /** 搭着的那条边在画布上的高度，0 到 1 */ ledge: number; /** 退回的站姿图，缩到不碰上面的字 */ size?: number }
const stills = new WeakMap<Project, Map<PerchPose, Promise<Still>>>();

/** 画一张定住的姿势：先垫在底下，减弱动态效果、动画没载入和存图时用的就是它。 */
function drawStill(project: Project, pose: PerchPose): Promise<Still> {
    const drawn = stills.get(project) ?? new Map<PerchPose, Promise<Still>>();
    stills.set(project, drawn);
    let still = drawn.get(pose);
    if (!still) {
        still = (async () => {
            const host = document.createElement('div');
            // 有的浏览器只量得出页面里的图形
            host.style.cssText = 'position:fixed;left:-9999px;top:0;width:472px;height:472px';
            document.body.append(host);
            try {
                const svg = await (await loadPetRuntime()).postcardPose(host, project, pose, STILL_AT[pose]);
                if (!svg) throw Error('missing pose');
                const ledge = Number(svg.dataset.ledge);
                svg.setAttribute('viewBox', '0 0 472 472');
                const canvas = document.createElement('canvas');
                canvas.width = canvas.height = SIZE * 3;
                for (const side of ['width', 'height']) svg.setAttribute(side, String(SIZE * 3));
                const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
                try {
                    const image = new Image();
                    image.src = url;
                    await image.decode();
                    canvas.getContext('2d')!.drawImage(image, 0, 0, canvas.width, canvas.height);
                } finally {
                    URL.revokeObjectURL(url);
                }
                return { src: canvas.toDataURL('image/png'), ledge };
            } finally {
                host.remove();
            }
        })();
        // 失败的不留，下次翻到再试
        still.catch(() => drawn.delete(pose));
        drawn.set(pose, still);
    }
    return still;
}

/** 放在一个 relative 容器里。x 是小人中线的位置，edge 是搭着的那条边离容器顶端多远，dir 是往哪边看。 */
export function Perch({ figure, pose, x, edge = '0px', dir = 1, delay }: { figure?: PhotoFigure; pose: PerchPose; x: string; edge?: string; dir?: 1 | -1; /** 等多少秒再来，给它要搭着的东西留出入场的时间 */ delay?: number }) {
    const project = figure?.project;
    const [still, setStill] = useState<Still | null>(null);
    useEffect(() => {
        if (!project) return;
        let active = true;
        setStill(null);
        drawStill(project, pose).then(
            next => { if (active) setStill(next); },
            // 离线缺部件时退回站着的缩略图，脚踩在边上
            () => { if (active) setStill({ src: figure.look.src, ledge: .95, size: ROOM[pose] + 20 }); },
        );
        return () => { active = false; };
        // figure 换人时 project 一定跟着换
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [project, pose]);
    if (!project) return null;
    // 存图要等这个标记消失
    if (!still) return <span hidden data-perch-pending="" />;
    const size = still.size ?? SIZE;
    return <span className="yr-perch" role="img" aria-label={figure.name}
        style={{ width: size, height: size, left: x, top: edge, marginLeft: -size / 2, marginTop: -still.ledge * size, animationDelay: delay ? `${delay}s` : undefined }}>
        {!still.size && <LivePet project={project} motion={pose} dir={dir} />}
        <TokenImg value={still.src} alt="" draggable={false} />
    </span>;
}

interface Spot { slot: PhotoSlot; pose: PerchPose; x: string; dir?: 1 | -1; delay?: number }

/** 一段能让小人搭着的内容。photo 不给、或者要来的人都没出镜时，原样显示内容。 */
export function Ledge({ photo, spots, edge = '0px', children }: { photo: YearPhoto | null; spots: Spot[]; edge?: string; children: React.ReactNode }) {
    const here = photo ? spots.filter(spot => photo[spot.slot]) : [];
    if (!here.length) return <>{children}</>;
    return <div className="relative" style={{ marginTop: `max(0px, calc(${Math.max(...here.map(spot => ROOM[spot.pose]))}px - ${edge}))` }}>
        {children}
        {here.map(({ slot, ...spot }) => <Perch key={slot} figure={photo![slot]} edge={edge} {...spot} />)}
    </div>;
}
