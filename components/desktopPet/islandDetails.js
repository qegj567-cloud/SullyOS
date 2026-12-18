// Silhouettes in landscape coordinates. Foreground pieces overlap the portrait layer.
const path=(d,fill)=>`<path d="${d}" fill="${fill}"/>`;
const box=(x,y,w,h,c,r=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${c}"/>`;
const dot=(x,y,r,c)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`;
const transform=(t,art)=>`<g transform="${t}">${art}</g>`;
const series=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const bird=(x,y)=>transform(`translate(${x} ${y})`,path('M0 0Q6 -7 13 -1Q19 -8 25 -3Q19 -4 13 2Q7 -2 0 0Z','#f9f4e8'));
const leaf=(x,y,s,c)=>transform(`translate(${x} ${y}) rotate(-18) scale(${s})`,path('M0 0L-5 -5 -1 -4 -3 -10 1 -6 4 -14 6 -6 11 -9 8 -3 14 -4 8 1 3 2 2 7 1 2Z',c));
const reeds=(x,y)=>transform(`translate(${x} ${y})`,path('M0 0Q-13 -25 -16 -35Q-3 -25 2 -4Q3 -28 11 -42Q9 -17 5 -2Q16 -23 24 -24L9 0Z','#8caa92'));
const railing=(x,y)=>transform(`translate(${x} ${y})`,series(4,i=>box(i*33,-13,7,38,'#a78d78',2))+box(-6,-12,116,6,'#d7baa1',2));
export function sceneryDetails(id){
 switch(id){
 case 'cliff_404':return [
   box(95,151,50,4,'#b4c3c9')+box(110,183,10,18,'#8ba7ab',3)+box(125,205,8,13,'#cbbea7',3)+series(5,i=>bird(270+i*33,102+i%3*12))+
   path('M295 249L305 230V249Z','#faf2d9')+path('M293 251H316L308 255H298Z','#ae8c7c'),
   railing(0,374)+reeds(461,412)+reeds(497,407)+dot(454,386,4,'#ead481')];
 case 'binary_maple':return [
   series(38,i=>leaf(12+i*79%510,110+i*19%158,.32+i%3*.16,['#eaaa60','#cd745a','#e78b64'][i%3]))+
   series(5,i=>box(181+i*13,319+i*8,36+i*4,4,'#cfad85',2)),
   path('M0 4Q57 27 103 6L111 8Q61 40 0 17Z','#a98569')+
   series(13,i=>leaf(i*13,15+i%3*9,1.3-i%4*.16,['#c17a5d','#d99769','#e8ac6c'][i%3]))+railing(421,378)];
 case 'cache_bookshop':return [
   box(55,161,157,6,'#b69d88',3)+box(125,188,60,13,'#f5e2bb')+box(129,217,25,34,'#aabaad')+series(4,i=>box(133+i*6,218,2,32,'#e4c5a3'))+
   box(181,209,39,39,'#b6c8bd')+box(198,208,3,41,'#d5b999')+box(181,227,39,3,'#d5b999')+
   series(3,i=>box(202+i*5,267-i*5,40-i*4,4,['#aea886','#cf937a','#d3b27e'][i]))+
   path('M244 280H284L276 246H251Z','#af8e74')+box(254,251,19,20,'#eee0b9'),
   series(4,i=>box(9+i*16,374-i%2*15,14,42+i%2*18,['#adaf94','#d39c83','#e2bf94','#acb7b2'][i],2))+leaf(483,391,.9,'#c5a265')];
 case 'gc_teahouse':return [
   series(7,i=>box(54+i*22,187,20,23+i%2*4,'#8ba99b',2))+box(62,219,48,33,'#e1debd')+series(4,i=>box(64+i*12,218,2,35,'#b6ac8a'))+
   path('M256 252Q260 228 266 216Q269 207 263 195Q278 208 272 220Q268 232 265 252Z','#f7ecd8')+series(6,i=>path(`M${280+i*22} ${280+i%2*6}q15 -5 29 -1q-14 -2 -29 1Z`,'#f4e5c9')),
   box(0,378,106,8,'#a68c6f')+box(8,383,8,34,'#b59d7f')+box(88,383,8,34,'#b59d7f')+path('M15 359H53Q51 378 34 378Q19 376 15 359Z','#9eaf93')+dot(69,370,7,'#e8d3a7')];
 case 'cdn_torii':return [
   series(5,i=>box(80+i*17,299+i*9,87,5,'#c4b6a5',2))+series(5,i=>path(`M${i*23+83} 170q7 12 16 0l-3 10 -7 5Z`,'#efdfba'))+
   series(6,i=>dot(294+i*34,193+i%2*12,5,'#f5f4e9')),
   path('M0 386Q23 373 62 389T143 403V420H0Z','#eaf1ea')+reeds(487,403)+dot(477,374,4,'#daa373')];
 case 'git_bridge':return [
   series(7,i=>path(`M${65+i*40} ${263-30*Math.sin(i*Math.PI/6)}l19 -2 1 3 -18 2Z`,'#f8f6e9'))+
   series(19,i=>dot((i*101)%530,78+(i*41)%190,1+i%3,'#eff5f4'))+
   series(7,i=>box(193+i*17,319+i%2*11,16,2,'#c4e1dd',2)),
   path('M0 358Q32 354 54 374Q73 369 105 385Q53 388 0 384Z','#b5c8ca')+path('M0 354Q29 349 54 369Q78 366 105 380Q43 386 0 377Z','#ecf3f0')+pineBranch()];
 case 'idb_oasis':return [
   path('M356 60A24 24 0 1 0 384 84Q359 88 356 60Z','#ffe8ac')+
   series(16,i=>dot(95+i*69%400,62+i*17%104,i%3===0?2:1,'#ffe8c6'))+
   series(8,i=>box(133+i*25,279+i%3*3,15,2,'#d8ecd0',1))+series(8,i=>path(`M${250+i*19} ${305+i*1.6}q12 -6 25 -1q-14 -2 -25 3Z`,'#d9b890')),
   reeds(45,390)+reeds(81,396)+path('M415 401Q444 374 485 380L540 394V420H415Z','#d7ad81')];
 default:return [
   series(7,i=>box(143+i%2*15,139+i*12,13+i,2,'#f1bd89'))+
   series(26,i=>dot((i*67)%520,53+(i*19)%106,i%3===0?2:1,'#f5e1be'))+
   series(10,i=>box(13+i*53,291+i%3*4,18,2,'#d9c7a6',1)),
   railing(0,384)+box(461,327,4,72,'#9e8d83')+dot(463,322,8,'#fae1a7')+dot(463,322,4,'#fff3c9')];
 }
}
function pineBranch(){return path('M540 345L514 356 531 354 497 371 514 366 490 383 530 370 509 387 540 376Z','#90aa9e');}
