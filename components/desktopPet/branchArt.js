// Branch-line postcards pair a landscape with a separate specimen from the same stop.
// Souvenirs are drawn around (0, 0), also used on the map stickers and rubber stamps.
const path=(d,fill)=>`<path d="${d}" fill="${fill}"/>`;
const box=(x,y,w,h,fill,r=0)=>`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;
const oval=(x,y,rx,ry,fill)=>`<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="${fill}"/>`;
const at=(x,y,s,art)=>`<g transform="translate(${x} ${y}) scale(${s})">${art}</g>`;
const lean=(angle,art)=>`<g transform="rotate(${angle})">${art}</g>`;
const line=(d,c,w=2)=>`<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round"/>`;
const repeat=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join('');
const dark='#485864',warm='#ffdb9c',cream='#f5e6c9';
const seeds=()=>repeat(5,i=>oval(-18+i*8,-8+(i%2)*4,1.8,1.2,cream));
const specimens={
 echo_grotto:()=>path('M-36 16Q-26 -5 -20 -18Q-15 -32 1 -30Q24 -28 31 -8Q40 13 19 23L-31 30Z','#dfb69e')+line('M-23 19Q-17 -4 -5 -13Q9 -22 17 -8Q24 5 9 9Q1 11 -1 4Q-1 -3 6 -3','#ae887e',3),
 semaphore_reef:()=>lean(16,box(-21,-34,3,66,'#9b816e')+path('M-18 -31Q3 -39 30 -23L18 -4Q0 -19 -18 -11Z','#d78879')+path('M-17 -28Q-6 -32 5 -29L-1 -17L-17 -14Z',cream)),
 overflow_weir:()=>path('M-34 -20H28L20 29H-23Z','#acc8be')+path('M-31 -13Q-13 -19 4 -13T26 -13L21 23H-23Z','#79a5a3')+line('M27 -9Q41 -13 35 5Q32 13 25 13','#a5b9ac',4)+repeat(4,i=>box(-23,15-i*8,8,2,cream)),
 debounce_bell:()=>line('M1 -40V-21',dark,2)+path('M-27 9Q-22 1 -21 -9Q-20 -28 -2 -28Q18 -28 21 -9Q21 1 28 9Q0 18 -27 9Z','#b5b6a0')+oval(0,9,27,4,'#8d9a92')+box(0,11,2,13,dark)+path('M-7 23L8 18L12 33L-3 39Z','#dfb383'),
 slowlog_trail:()=>path('M-39 17L-19 20Q-9 20 2 12L21 11L27 -4L31 -4L28 11L35 5L38 6L34 16Q32 25 17 26H-36Z','#c5ad85')+oval(-3,2,22,22,'#bd957d')+line('M-18 10C-26 -4 -13 -20 0 -15S18 -1 9 10Q0 19 -8 8Q-13 1 -4 -3Q2 -5 3 0','#8f776c',3),
 mutex_hammock:()=>lean(-26,oval(-16,-7,18,19,'#c59470')+oval(-16,-8,9,10,cream)+box(-3,-5,42,9,'#c59470',2)+box(26,0,7,11,'#c59470')+box(15,0,5,8,'#c59470')),
 coldboot_nursery:()=>path('M-29 23Q-31 5 -17 -4Q-1 -15 20 -3Q32 5 31 23Q3 38 -29 23Z','#8d817b')+path('M-1 9Q-7 -7 -2 -17Q0 -29 17 -34Q18 -16 2 -11L2 9Z','#91b49b')+path('M0 -9Q-17 -9 -20 -22Q-4 -24 0 -9Z','#b5be97'),
 timezone_inn:()=>repeat(2,i=>at(-16+i*33,0,1,oval(0,0,19,23,i?'#ae947e':'#7b9398')+oval(0,-1,15,18,cream)+line(i?'M0 -12V0L9 4':'M-8 -4L0 0V-12',dark,2.4)+box(-4,-28,8,6,'#a49178',2))),
 pixel_marsh:()=>path('M-35 21Q-23 -18 28 -28Q34 8 9 22Q-8 32 -35 21Z','#86ad8b')+line('M-34 24L21 -18','#5d8479',2.5)+repeat(4,i=>box(-12+i*7,5-i*5,5,5,'#e0d899')),
 last_commit:()=>lean(-10,box(-39,-24,78,48,dark,1)+box(-29,-14,58,28,'#a7b9ac')+path('M-29 9L-14 -6L-2 5L10 -10L29 7V14H-29Z','#708c91')+oval(17,-5,4,4,warm)+repeat(7,i=>box(-34+i*10,-21,5,3,cream)+box(-34+i*10,18,5,3,cream))),
 fifo_pier:()=>oval(0,14,41,11,'#83aeb1')+oval(0,10,39,10,'#cce1d9')+box(-25,-13,50,23,cream,10)+path('M-29 -5Q-22 -31 0 -26Q20 -26 29 -8L22 0Q0 -10 -24 1Z','#d88e77')+seeds(),
 udp_post:()=>lean(19,box(-9,-38,18,20,'#85b3ae',3)+box(-8,-42,16,9,'#ae8668',2)+path('M-9 -23Q-10 -16 -22 -10Q-28 -7 -28 6V29Q-26 38 0 38Q25 37 27 28V6Q27 -4 18 -11L9 -19V-23Z','#93bab3')+path('M-18 23L10 -7L19 2L-8 31Z',cream)+line('M-21 4v16','#dce6cf',3)),
 redirect_ferry:()=>lean(-9,box(-42,-23,84,46,'#d99d83',4)+box(-39,-19,77,37,cream,2)+path('M-25 -2H4V-13L22 0L4 14V5H-25Z','#aa776a')+repeat(5,i=>box(28,-17+i*7,2,4,'#bf9b7c'))),
 stack_mill:()=>oval(0,24,43,10,'#c8c6ad')+repeat(4,i=>oval(0,19-i*8,35-i,10,'#ba825f')+oval(0,16-i*8,35-i,10,'#e9b578'))+path('M-19 -11Q-7 -23 14 -17Q31 -14 19 -9Q9 -7 9 1Q5 5 2 -3T-10 -8Z','#ac724b')+path('M-9 -17L4 -21L13 -16L0 -12Z','#f7da92'),
 recursive_glass:()=>path('M-38 28V-3L0 -33L38 -3V28Z','#8cb7a9')+repeat(3,i=>at(0,9+i*3,1-i*.24,path('M-31 14V-10L0 -32L31 -10V14H27V-8L0 -27L-27 -8V14Z','#e1d8ae')))+path('M0 27Q-13 23 -13 10Q-3 10 1 20Q6 5 15 5Q15 20 1 27Z','#60856c'),
 null_garden:()=>line('M-27 16L-21 -35M27 16L21 -35','#bc9c79',3)+path('M-37 12L25 8L38 15L-23 21Z','#e0b084')+path('M-37 12L-23 21L38 15V20L-23 27L-37 18Z','#a77b63'),
 breakpoint_lift:()=>lean(-18,path('M-31 19L-11 -17L-7 -29L-1 -32L4 -27L0 -12L-19 25Q-29 32 -31 19Z','#9c7980')+path('M4 -18L29 18Q30 26 22 27L1 3L-9 -7Z','#718791')+oval(-2,-8,7,7,'#d97469')+oval(-2,-8,2,2,cream)),
 diff_ice:()=>repeat(2,i=>at(i*28-14,0,1,box(-9,-33,18,66,i?'#93c2bd':'#c8d5df',6)+repeat(5,j=>box(-8,j*10-22,16,2+(j+i)%3,j===2?(i?'#568e80':'#c28282'):cream))+box(-10,25,20,7,'#9babb1',2))),
 bisect_dome:()=>path('M-39 -20L-2 -29L38 -20V24L1 17L-39 28Z','#8693ae')+path('M0 -28L38 -20V24L0 17Z','#6b7d99')+line('M-23 10L-12 -8L1 0L19 -9L26 5','#cdd7d3',1.5)+[[-23,10],[-12,-8],[1,0],[19,-9],[26,5]].map(([x,y])=>oval(x,y,2.6,2.6,warm)).join(''),
 teapot_418:()=>line('M21 -10C48 -25 45 11 20 11','#c68077',7)+path('M-22 -6L-45 -17L-37 1L-20 13Z','#c78074')+oval(0,8,29,22,'#d99d8c')+oval(0,-11,21,5,'#e9b09b')+oval(0,-17,5,4,'#aa756d')+path('M-12 4Q0 18 13 4Q10 19 0 20Q-8 17 -12 4Z',cream),
 rubber_duck:()=>path('M-36 3Q-23 9 -15 3Q-23 -13 -14 -24Q0 -38 14 -22Q21 -10 12 -3Q32 -3 38 -13Q42 13 23 23Q-4 39 -29 23Z','#eac072')+path('M-15 -15L-31 -11L-16 -6Z','#d58e64')+oval(-8,-17,2.5,2.5,dark)+path('M-11 10Q2 16 20 5Q17 25 -5 20Z','#d9a652'),
 cron_laundry:()=>oval(0,2,33,34,'#b98b70')+oval(0,-1,31,31,'#e2bf8c')+oval(0,-1,25,25,'#ba936e')+oval(0,-1,22,22,'#e8cb96')+line('M0 -18V-1L10 5','#806e62',3)+repeat(4,i=>lean(i*90,box(-1,-22,2,4,'#967c65'))),
};
export function branchGlyph(id){return specimens[id]?at(0,0,.23,specimens[id]()):'';}
