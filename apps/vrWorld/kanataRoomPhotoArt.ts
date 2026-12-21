/** Small, local illustrations in the same flat colours as the two Christmas prints. */
export function drawKanataRoom(ctx: CanvasRenderingContext2D, room: string) {
    const cream = '#fff9ea', rose = '#f68187', honey = '#ffd075', mint = '#8cbca3', lilac = '#b7abd8';
    const box = (x: number, y: number, w: number, h: number, r: number, color: string) => {
        const path = new Path2D();
        path.roundRect(x, y, w, h, r);
        ctx.fillStyle = color; ctx.fill(path);
    };
    const dot = (x: number, y: number, r: number, color: string) => {
        const path = new Path2D();
        path.arc(x, y, r, 0, 2 * Math.PI); ctx.fillStyle = color; ctx.fill(path);
    };
    const shape = (d: string, color: string) => { ctx.fillStyle = color; ctx.fill(new Path2D(d)); };
    const wall: Record<string,string> = {
        library: '#ffe9c4', postoffice: '#c3e4d6', music: '#e1dcf6',
        guestbook: '#ffdfdb', gym: '#c7e7ec', theater: '#ffe6b5',
    };
    ctx.save();
    box(0, 0, 1200, 900, 0, wall[room] || cream);
    box(0, 635, 1200, 265, 0, '#ffdbb5');
    shape('M20 900Q18 732 600 731T1180 900Z', cream);
    if (room === 'library') {
        for (const x of [0, 840]) {
            box(x-30, 65, 420, 610, 40, '#dca27f');
            for (const y of [120, 395]) {
                box(x, y, 360, 220, 20, '#bc886b');
                [mint, cream, rose, honey, lilac].forEach((c,i) => {
                    const h = [157, 174, 150, 121, 180][i];
                    box(x+26+i*62, y+220-h, 60, h, 9, c);
                });
            }
        }
        box(436, 98, 328, 510, 164, '#a9d5e4');
        dot(640,224,53,cream);
    } else if (room === 'music') {
        dot(600, 381, 302, '#837da9'); dot(600,381,154,rose);
        dot(600,381,42,cream);
        for (const x of [113, 955]) {
            ctx.save(); ctx.translate(x,160); ctx.rotate(.13);
            shape('M80 0q78 35 82 110l-52-36v96q0 72-92 50-60-39 62-86Z', cream);
            ctx.restore();
        }
    } else if (room === 'gym') {
        box(244,79,712,406,120,mint);
        box(285,119,630,326,98,cream);
        box(415,198,52,166,16,'#76a6ac'); box(358,255,166,52,16,'#76a6ac');
        dot(748,313,39,rose); dot(830,238,39,honey);
    } else if (room === 'theater') {
        for (let i=0;i<2;i++) {
            ctx.save(); if (i) {ctx.translate(1200,0); ctx.scale(-1,1);}
            shape('M0 0h600q-140 309-460 399 106 146 138 307H0Z', '#f07c83');
            shape('M0 0h448Q285 270 0 340Z', '#ff9d9f');
            box(-30,371,210,64,30,honey);
            ctx.restore();
        }
        shape('M600 122l36 87 95 6-72 64 22 91-81-50-82 50 23-91-73-64 96-6Z',cream);
    } else {
        const letters = room === 'postoffice';
        box(84,87,1032,510,55, letters ? '#85baac' : '#ebb58e');
        for (const i of [0,1,2]) {
            ctx.save(); ctx.translate(298+302*i,284); ctx.rotate([-.12,.07,-.05][i]);
            box(-128,-95,256,200,18,letters ? cream : [cream,'#fff1af','#cde6ed'][i]);
            if (letters) {
                shape('M-124-84Q-120-95-105-95H106Q120-95 124-84L10 5Q0 16-10 5Z','#ffe4bf');
                dot(0,2,27,rose);
            } else {
                dot(0,-83,20,[rose,mint,lilac][i]); box(-83,-22,159,13,6,'#dbab89'); box(-83,12,96,13,6,'#dbab89');
            }
            ctx.restore();
        }
    }
    ctx.restore();
}
