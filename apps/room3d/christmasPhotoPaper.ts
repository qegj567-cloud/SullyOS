type Paper = CanvasRenderingContext2D;
const white='#fffdf6',gold='#d39b42',pine='#236052',berry='#c74949',wine='#922b39';
const paths=new Map<string,Path2D>();

/** Keep the vector outlines between viewfinder updates, at any output size. */
function shape(ctx:Paper,d:string,fill:string,stroke?:string,width=1){
 let path=paths.get(d);
 if(!path){path=new Path2D(d);paths.set(d,path);}
 if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke(path);}
 if(fill){ctx.fillStyle=fill;ctx.fill(path);}
}

function place(ctx:Paper,x:number,y:number,angle:number,scale:number,draw:(ctx:Paper)=>void){
 ctx.save();ctx.translate(x,y);ctx.rotate(angle);ctx.scale(scale,scale);draw(ctx);ctx.restore();
}

function sticker(ctx:Paper,d:string,fill:string){
 ctx.save();ctx.translate(0,3);
 shape(ctx,d,'','#6e48212e',14);
 ctx.restore();shape(ctx,d,fill,white,12);
}

function dot(ctx:Paper,x:number,y:number,r:number,color:string){
 ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();
}

function star(ctx:Paper){
 shape(ctx,'M0 -23L6 -8L22 -7L10 4L14 20L0 12L-14 20L-10 4L-22 -7L-6 -8Z','#f6ca62',white,7);
 shape(ctx,'M0 -23L0 0L-22 -7L-6 -8Z M0 0L10 4L14 20Z','#ffeb9e');
 shape(ctx,'M0 0L22 -7L10 4L14 20L0 12L-14 20Z',gold);
}

function bell(ctx:Paper){
 const outline='M-30 15Q-21 7 -22 -8C-22 -42 22 -42 22 -8Q21 7 30 15Q36 23 27 24H-27Q-36 23 -30 15Z';
 dot(ctx,0,24,10,white);dot(ctx,0,24,7,'#80513b');
 shape(ctx,outline,'#dfa13b',white,7);
 shape(ctx,'M-26 14Q-19 9 -20 -9Q-18 -37 6 -28Q-3 -19 5 14Z','#ffd673');
 shape(ctx,'M-13 -8Q-12 -19 -5 -21','',white,4);
 shape(ctx,'M-27 15H27','',white,2);
 shape(ctx,'M-26 22H26','','#ac6935',3);
}

function bowAndBells(ctx:Paper){
 sticker(ctx,'M-8 -4C-35 17 -35 56 -82 45L-69 29L-76 14Q-45 29 -16 -9Z M8 -4Q34 36 63 26L54 48L62 62Q24 62 7 17Z',berry);
 shape(ctx,'M-59 29Q-42 35 -13 3 M10 1Q21 30 44 40','','#ef8471',4);
 place(ctx,-19,34,.52,.87,bell);
 place(ctx,16,42,-.32,1,bell);
 sticker(ctx,'M0 0C-31 -31 -68 -47 -61 -8C-60 17 -52 19 -7 5H7C52 19 60 17 61 -8C68 -47 31 -31 0 0Z',berry);
 shape(ctx,'M-8 2Q-56 -11 -53 7Q-51 16 -8 5 M8 2Q56 -11 53 7Q51 16 8 5',wine);
 shape(ctx,'M-16 -7Q-51 -28 -52 -14 M16 -7Q51 -28 52 -14','','#f08373',4);
 shape(ctx,'M-12 -7Q0 -14 12 -7V9Q3 15 -12 9Z',berry,wine,3);
 shape(ctx,'M-7 -5Q0 -9 6 -5','','#ffad88',3);
}

function bauble(ctx:Paper){
 shape(ctx,'M-7 -20V-29H7V-20Z',gold,white,5);
 dot(ctx,0,0,25,white);dot(ctx,0,0,21,berry);
 shape(ctx,'M-20 -4L-11 4L0 -4L11 4L20 -4','',white,3);
 dot(ctx,-8,-11,3,'#ffb49a');dot(ctx,0,10,2,'#ffe094');
}

function fir(ctx:Paper){
 sticker(ctx,'M-22 9H22L16 44H-16Z','#a8463c');
 shape(ctx,'M-13 30H13','','#f3b564',4);
 sticker(ctx,'M0 -127Q-12 -96 -35 -74Q-32 -68 -20 -68L-49 -35Q-42 -30 -28 -30L-65 12Q-35 29 0 19Q35 29 65 12L28 -30Q42 -30 49 -35L20 -68Q32 -68 35 -74Q12 -96 0 -127Z',pine);
 shape(ctx,'M0 -127Q-12 -96 -35 -74L-20 -68L-47 -36L-27 -30L-62 10Q-20 6 8 -19L-11 -19L11 -57L-1 -57L7 -91Z','#43816a');
 shape(ctx,'M-35 -74Q-8 -77 0 -107Q11 -91 30 -79L35 -74Q14 -64 -3 -83Q-21 -63 -35 -74Z M-43 -41Q-17 -44 -1 -59Q18 -45 41 -45L49 -35Q20 -28 0 -47Q-29 -27 -49 -35Z M-65 12Q-39 10 -22 -6Q-8 6 10 -7Q35 6 54 0L65 12Q39 24 12 7Q-5 21 -23 11Q-45 22 -65 12Z',white);
 place(ctx,0,-125,-.16,.97,star);
 for(const [x,y] of [[-17,-52],[11,-76],[26,-16],[-36,2]])dot(ctx,x,y,6,'#f0765d');
 for(const [x,y] of [[4,-63],[13,-33],[-16,-23],[3,2]])dot(ctx,x,y,4.7,'#ffda79');
}

function gingerbread(ctx:Paper){
 const outline='M-22 -25C-64 -55 -25 -110 13 -90C42 -77 41 -43 22 -26L44 -33C67 -41 75 -7 55 0L30 8L45 47C52 73 21 82 12 62L0 42L-13 63C-25 82 -53 69 -44 46L-30 7L-55 -1C-78 -12 -63 -43 -42 -33Z';
 sticker(ctx,outline,'#cb793e');
 shape(ctx,'M-22 -25C-64 -55 -25 -110 13 -90C42 -77 41 -43 22 -26L44 -33Q56 -38 61 -24L25 -6L23 8L39 48Q40 64 26 64L0 30L-28 64Q-43 63 -38 47L-24 7L-26 -5L-60 -21Q-57 -40 -42 -33Z','#e9a55b');
 shape(ctx,'M-51 -32Q-40 -27 -48 -21Q-52 -16 -42 -11L-43 -1 M51 -32Q40 -27 48 -21Q52 -16 42 -11L43 -1 M-42 45Q-32 50 -30 43T-19 44L-11 48 M42 45Q32 50 30 43T19 44L11 48','',white,5);
 for(const x of [-12,12]){dot(ctx,x,-59,3.8,'#703e30');dot(ctx,x*1.55,-50,4.2,'#e47b5a');}
 shape(ctx,'M-7 -51Q0 -41 7 -51','','#703e30',3);
 shape(ctx,'M-27 -24Q-2 -16 26 -26L28 -14L42 13L24 17L15 -9Q-6 -3 -28 -13Z',berry,wine,2);
 shape(ctx,'M-14 -20L-16 -11M1 -20L0 -10M16 -21L17 -13M26 0L34 -2M29 9L38 6','','#ffe8bb',5);
 dot(ctx,0,4,5,white);dot(ctx,0,22,5,white);
}

/** The square exposure spans (48,48) to (752,752) on an 800 × 1000 sheet. */
export function drawChristmasStickers(ctx:Paper,width:number,height:number){
 ctx.save();ctx.scale(width/800,height/1000);ctx.lineJoin='round';ctx.lineCap='round';
 shape(ctx,'M42 42H758V758H42Z','','#d9b880',2);
 ctx.setLineDash([5,7]);
 shape(ctx,'M22 22H778V978H22Z','','#d8aa6b',2);
 ctx.setLineDash([]);
 shape(ctx,'M77 24V123M135 24V71','',white,6);
 shape(ctx,'M77 24V123M135 24V71','',gold,2);
 place(ctx,77,129,0,.96,bauble);place(ctx,135,84,.15,.89,star);
 place(ctx,701,62,.24,1.08,bowAndBells);
 place(ctx,99,858,-.09,1.08,fir);
 place(ctx,705,837,.20,1.05,gingerbread);
 shape(ctx,'M290 795H367M433 795H510','','#dfbe81',1.8);
 place(ctx,400,795,0,.55,star);
 for(const [x,y,r] of [[42,190,8],[123,159,9],[612,125,7],[738,188,12],[59,681,11],[144,711,8],[668,694,12],[728,710,6],[50,928,7],[159,896,10],[640,910,9],[744,935,6]]){
  ctx.save();ctx.translate(x,y);ctx.scale(r,r);
  shape(ctx,'M0 -1.5Q.1 -.1 1 0Q.1 .1 0 1.5Q-.1 .1 -1 0Q-.1 -.1 0 -1.5Z','#f4cb70',white,.4);ctx.restore();
 }
 ctx.restore();
}
