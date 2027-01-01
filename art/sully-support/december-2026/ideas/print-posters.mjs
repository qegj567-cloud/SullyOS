// Run after print-routes.mjs, with the same local Playwright installation.
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.SULLY_QA_BROWSER_CHANNEL || 'msedge', headless:true });
const output = new URL('../../../../assets/sully-support/receipts/', import.meta.url);
try {
    const page = await browser.newPage({ viewport:{width:1000,height:1250}, deviceScaleFactor:1.6, offline:true });
    const errors = [];
    page.on('pageerror', err => errors.push(err.message));
    page.on('console', msg => { if (msg.type()==='error') errors.push(msg.text()); });
    await page.goto(new URL('index.html',import.meta.url).href);
    await page.addStyleTag({ content:'main {display:none} #background, #background svg {display:block;width:1000px;height:1250px}' });
    await page.evaluate(() => {
        const box=document.createElement('div');
        box.id='background';
        document.body.appendChild(box);
    });
    for(const [i,name] of ['clock','snow','lights','aqua'].entries()) {
        console.log('Printing',name);
        await page.evaluate(async n => {
            document.querySelector('#background').innerHTML=posterArt(n);
            await document.fonts.ready;
        },i);
        const png=await page.screenshot();
        const webp=await page.evaluate(async src=>{
            const img=new Image();
            img.src='data:image/png;base64,'+src;
            await img.decode();
            if(img.width!==1600||img.height!==2000) throw Error('Poster size');
            const canvas=document.createElement('canvas');
            canvas.width=img.width;
            canvas.height=img.height;
            canvas.getContext('2d').drawImage(img,0,0);
            return canvas.toDataURL('image/webp',.91).split(',')[1];
        },png.toString('base64'));
        if(errors.length) throw Error(errors.join('\n'));
        await writeFile(new URL('rail-'+name+'-paper.webp',output),Buffer.from(webp,'base64'));
    }
} finally {await browser.close();}
