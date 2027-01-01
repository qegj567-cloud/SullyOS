// Compile the first four SVG studies into stable, font-independent print plates.
// The browser running SullyOS only decodes the two files the user chooses.
import { createRequire } from 'node:module';
import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || 'playwright');
const browser = await chromium.launch({ channel: process.env.SULLY_QA_BROWSER_CHANNEL || 'msedge', headless: true });
const output = new URL('../../../../assets/sully-support/receipts/', import.meta.url);
const proof = fileURLToPath(new URL('.', import.meta.url));
const editions = ['clock', 'snow', 'lights', 'aqua'];
try {
    const page = await browser.newPage({ viewport: { width: 1776, height: 1200 }, deviceScaleFactor: 2, offline: true });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    await page.goto(new URL('index.html', import.meta.url).href);
    await page.evaluate(() => document.fonts.ready);
    await writeFile(proof + 'conductor.svg', await page.evaluate(() =>
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1732 1369" width="1732" height="1369">' +
        document.querySelector('#conductor').outerHTML + '</svg>\n'));
    await page.addStyleTag({ content: `
        main { max-width:none; padding:0 }
        .brand,h1,p,nav,article:nth-child(n+5),.ticket:after { display:none }
        #gallery { margin:0; background:linear-gradient(145deg,#e7e6e3,#ceced3 59%,#eeece8);padding:32px 36px 40px;gap:23px 36px }
        header { margin-bottom:9px } header em { font-size:17px } header b { font-size:19px }
    ` });
    const gallery = page.locator('#gallery');
    const flip = () => page.locator('#turn').evaluate(el => el.click());
    await gallery.screenshot({path: proof + 'four-routes.png', scale:'css'});
    await flip();
    await gallery.screenshot({path: proof + 'four-backs.png', scale:'css'});
    await page.selectOption('#pose', 'pet', {force:true});
    await gallery.screenshot({path: proof + 'four-pets.png', scale:'css'});
    await flip();
    // Leave signature, month, body copy and portraits to the local editor.
    await page.addStyleTag({ content: `
        #gallery { display:block; background:none; padding:0 }
        header,.ticket .pair,.ticket .pets,[data-sign],[data-month],[data-words] { display:none }
        .ticket { width:860px; height:410px; box-shadow:none; background:transparent }
        body { background:none }
    ` });
    for (const side of ['front','back']) {
        if (side === 'back') await flip();
        for (const [i, key] of editions.entries()) {
            const node = page.locator('.ticket').nth(i);
            if (side === 'front') {
                const svg = await node.locator('.cover svg').evaluate(element => {
                    const copy = element.cloneNode(true);
                    copy.prepend(document.querySelector('#shared defs').cloneNode(true));
                    copy.setAttribute('width','1720');
                    copy.setAttribute('height','820');
                    return new XMLSerializer().serializeToString(copy);
                });
                await writeFile(proof + key + '.svg', svg);
            }
            const png = await node.screenshot({omitBackground:true});
            const webp = await page.evaluate(async src => {
                const image = new Image();
                image.src = 'data:image/png;base64,' + src;
                await image.decode();
                if (image.width !== 1720 || image.height !== 820) throw Error('Invalid ticket bounds');
                const canvas = document.createElement('canvas');
                canvas.width = image.width;
                canvas.height = image.height;
                canvas.getContext('2d').drawImage(image, 0, 0);
                return canvas.toDataURL('image/webp', .965).split(',')[1];
            }, png.toString('base64'));
            if (errors.length) throw Error(errors.join('\n'));
            await writeFile(new URL('rail-' + key + '-' + side + '.webp', output), Buffer.from(webp, 'base64'));
        }
    }
} finally { await browser.close(); }
