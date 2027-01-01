// 860 x 410. Local print studies only. All scenes are parameterised drawings.
const $=id=>document.getElementById(id), many=(n,f)=>Array.from({length:n},(_,i)=>f(i)).join('');
const serif='Bodoni MT, Times New Roman, serif', roman='Georgia, serif', cn='STZhongsong, SimSun, serif', pen='STXingkai, KaiTi, serif', sans='DIN Next LT Pro, Bahnschrift, Arial, sans-serif', mono='Consolas, monospace', hei='Microsoft YaHei, sans-serif';
const round=v=>Math.round(v*10)/10;
let seed=19612;
const r=()=>((seed=seed*16807%2147483647)/2147483647);
const at=(x,y,a,k=1,t=0)=>'<g transform="translate('+round(x)+' '+round(y)+') rotate('+t+') scale('+k+')">'+a+'</g>';
const dim=(o,a)=>'<g opacity="'+o+'">'+a+'</g>';
const p=(d,f,s='none',w=1,attr='')=>'<path d="'+d+'" fill="'+f+'" stroke="'+s+'" stroke-width="'+w+'" '+attr+'/>';
const l=(d,s,w=1,dash='')=>p(d,'none',s,w,dash?'stroke-dasharray="'+dash+'"':'');
const b=(x,y,w,h,f,rx=0,s='none',sw=1)=>'<rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="'+rx+'" fill="'+f+'" stroke="'+s+'" stroke-width="'+sw+'"/>';
const o=(x,y,w,h,f,s='none',sw=1)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+w+'" ry="'+h+'" fill="'+f+'" stroke="'+s+'" stroke-width="'+sw+'"/>';
const c=(x,y,w,f,s='none',sw=1)=>o(x,y,w,w,f,s,sw);
const txt=(x,y,a,n,f,font=sans,spacing=0,align='start',weight=500,extra='')=>'<text x="'+x+'" y="'+y+'" font-size="'+n+'" fill="'+f+'" font-family="'+font+'" letter-spacing="'+spacing+'" text-anchor="'+align+'" font-weight="'+weight+'" '+extra+'>'+a+'</text>';
const script=(x,y,a,n,f)=>txt(x,y,a,n,f,'Edwardian Script ITC, Brush Script MT, cursive');
const foil='url(#iridescent)', gold='url(#wheat)', ice='url(#ice)', white='#fffcf1', night='#0a1e49';
const fx=(x,y,k=1,col=white)=>at(x,y,p('M-8 0Q0 0 0-12Q0 0 8 0Q0 0 0 12Q0 0-8 0',col),k);
const lights=(x,y,k)=>o(x,y,k,k,'url(#light)')+c(x,y,k*.081,white);
// The layered, transparent SVG master is defined in conductor.js.
const spray=(x,y,w,h,n,col,k=1)=>many(n,()=>dim(round(.22+.77*r()),c(round(x+w*r()),round(y+h*r()),round((.36+1.55*r()**3)*k),col)));
const slash=(x,y,w,h,col)=>at(x,y,many(Math.floor(w/5),i=>b(i*5,0,1+Math.floor(r()*3),h,col)));
const fish=(x,y,k,f,eye=night,t=0)=>at(x,y,p('M-21 0Q-5-17 14-5L23-10V10L14 5Q-5 17-21 0Z',f)+c(-12,-1,1.75,eye),k,t);
const thinArrow=(x,y,w,s)=>at(x,y,l('M0 0H'+w+'l-9-8m9 8l-9 8',s,1.9));
const repeat=(x,y,n,step,g)=>many(n,i=>at(x+step*i,y,g));
const mask=(id,shape,stuff)=>'<clipPath id="'+id+'">'+shape+'</clipPath><g clip-path="url(#'+id+')">'+stuff+'</g>';
const grad=(id,cols,dir='v')=>'<linearGradient id="'+id+'" x1="0" y1="0" x2="'+(dir==='v'?0:1)+'" y2="'+(dir==='h'?0:1)+'">'+cols.map((cc,i)=>'<stop offset="'+i/(cols.length-1)+'" stop-color="'+cc+'"/>').join('')+'</linearGradient>';
const glow=(id,col)=>'<radialGradient id="'+id+'"><stop stop-color="'+col+'"/><stop offset=".4" stop-color="'+col+'" stop-opacity=".32"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></radialGradient>';
const full=f=>b(0,0,860,410,f);
const defs='<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>'+conductor+
 grad('iridescent',['#adaabb','#fffde8','#c5d0db','#eee7f4','#afb3c4','#fffce1','#cbe8e8','#eee0ed','#aea9b3'],'d')+
 grad('wheat',['#a26939','#ffe29e','#ffecc7','#cb8d51','#ffdb90','#fff7cc','#c9925c'],'d')+
 grad('ice',['#788ba1','#fcfcff','#a1b3dc','#eaf9ff','#fdfcf7','#8491b7'])+
 grad('lacquer',['#112559','#4779c6','#072455','#122561','#193577','#07173c'])+
 '<radialGradient id="clockBloom"><stop stop-color="#ffffff"/><stop offset=".34" stop-color="#fff"/><stop offset=".57" stop-color="#ffffff" stop-opacity=".88"/><stop offset=".84" stop-color="#ffffff" stop-opacity=".27"/><stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient>'+
 '<radialGradient id="dialEdge"><stop stop-color="#ffffff"/><stop offset=".69" stop-color="#dee7fa"/><stop offset="1" stop-color="#9eafd8"/></radialGradient>'+
 '<filter id="shade" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values=".43 0 0 0 .012  0 .43 0 0 .017  0 0 .5 0 .065  0 0 0 1 0"/></filter>'+
 '<filter id="sunRim" color-interpolation-filters="sRGB"><feFlood flood-color="#fffffd"/><feComposite in2="SourceGraphic" operator="in"/><feGaussianBlur stdDeviation="2.5"/></filter>'+
 grad('reflection',['#fffff2','#a5bded','#405381','#213362','#a9b5df','#ffffe7'],'h')+
 grad('railBlue',['#22375c','#0b204d','#152e63','#08142e','#060e29','#183164','#070c28'])+
 grad('skyA',['#021133','#124a9e','#688fea','#fabcb0'])+
 grad('skyB',['#6b9ec5','#a6cbea','#ebd5d8','#ffe2ca','#ffece3'])+
 grad('cable',['#842c3f','#dd6e72','#faa789','#fe8c84','#d65461','#86223d'])+
 grad('evening',['#23142a','#713d41','#c7713e','#ffa34d'])+
 grad('copper',['#43272c','#a56340','#78412f','#3c1a1b','#1e1119'])+
 grad('fire',['#fd9d49','#fff8bd','#ffbf69'])+
 grad('aqua',['#008e9f','#0c607e','#073c60','#012e44','#011f32'])+
 grad('skirt',['#177993','#46c9c7','#b3fff1bb'])+
 grad('fold',['#abffed','#79e9d9d4','#46b5c1d6','#7fe6d6ed','#f2ffd9'],'d')+
 grad('infinity',['#e3fff1e0','#fffbd6','#e2ffefed','#fffde2'],'d')+
 glow('jellyAura','#78ffdf')+
 grad('bell',['#ffffd7','#9cf8d9f5','#4cd0ced6','#299ebdad','#4ee0d0bf','#cefff0e3'])+
 grad('glass',['#e6ffff99','#93ffff21','#69ceff10','#257ea35a','#c9ffff88'],'d')+
 grad('brass',['#d58428','#ffed93','#fff8d3','#ec9138','#b45120'],'d')+
 grad('shaft',['#b9fff759','#82def608','#a7f6ee00'])+
 glow('gleam','#cdfff2')+
 glow('whiteLight','#ffffff')+

 grad('cup',['#c49767','#fff8d8','#ffeac1','#efbf85','#965046'],'h')+
 grad('green',['#7a987c','#c4cf9d','#f9efcf'])+
 grad('coast',['#247da6','#7ebdcb','#ffd89b','#ff9c5c'])+
 grad('water',['#2489a3','#285e8a','#143e68'])+
 glow('light','#ffbe58')+glow('mist','#fff5d6')+glow('pool','#86fff2')+glow('fog','#ffdacf')+
 '<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="4" stitchTiles="stitch"/></filter>'+
 '<pattern id="noise" patternUnits="userSpaceOnUse" width="180" height="180"><rect width="180" height="180" filter="url(#grain)"/></pattern>'+
 '<pattern id="hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(34)">'+b(0,0,.6,4,'#111633')+'</pattern>'+
 '<pattern id="checks" patternUnits="userSpaceOnUse" width="26" height="26">'+b(0,0,13,13,'#891931')+b(13,13,13,13,'#891931')+'</pattern>'+
 '<pattern id="grid" patternUnits="userSpaceOnUse" width="8" height="8">'+c(2,2,.8,white)+'</pattern></defs></svg>';
const sheet=(art,grain=.35)=>'<svg xmlns="http://www.w3.org/2000/svg" class="print" viewBox="0 0 860 410">'+art+
 '<g style="mix-blend-mode:soft-light" opacity="'+grain+'">'+full('url(#noise)')+'</g>'+
 b(1,1,858,408,'none',9,'#ffffff66',2)+'</svg>';
const label=(x,y,t,col,spacing=2)=>txt(x,y,t,15,col,mono,spacing);
const cut=(x,y,w,col)=>at(x,y,l('M0 0h'+w,col,1.2,'6 6'));
const logo=(x,y,col)=>at(x,y,fish(21,-6,.87,col,'#8d849e')+txt(51,0,'SULLYOS',17,col,sans,2.2,'start',700));
const edition='SullyOS 2026 十二月打赏纪念';
const imprint='Georgia, STZhongsong, SimSun, serif';
const dedication=(x,y,color)=>at(x,y,fish(18,-7,.8,color,'#8d849e')+txt(46,0,edition,19,color,imprint,1.35,'start',600));
const signs=(x,y,ink)=>at(x,y,txt(0,0,'2026',25,ink,sans,1)+thinArrow(71,-8,52,ink)+txt(138,0,'2027',25,ink,sans,1));
const fir=(x,y,k,f,s)=>at(x,y,p('M0-85L-11-51L-4-54L-19-33L-10-36L-27-12L-17-16L-32 0H32L17-16L27-12L10-36L19-33L4-54L11-51Z',f)+
 p('M0-85L-11-51L-2-60L2-55L0-72ZM-4-54L-19-33L-5-42L0-40ZM-10-36L-27-12L-8-25L1-21Z',s),k);
const pineLine=(from,y,n,dx,k,f,s)=>many(n,i=>fir(from+i*dx,y+Math.floor(8*r()),round((.38+.72*r())*k),f,s));
function mountain(x,y,k,light,shadow){
 return at(x,y,p('M-205 128L-100 42L-80 52L-55 28L-34 33L0 0L31 21L42 20L72 49L112 36L185 99L210 206H-210Z',shadow)+
 p('M-205 128L-100 42L-80 52L-55 28L-34 33L0 0L31 21L42 20L72 49L112 36L170 87L109 44L130 70L83 58L59 71L66 54L40 27L51 52L30 29L2 6L18 38L-9 27L-39 74L-29 43L-56 53L-54 34L-75 64L-99 51Z',light)+
 l('M-16 36L-34 65M9 17L37 66M76 67L99 52M-65 55L-94 78',light,2),k);
}

// 01. An enamel station clock and the last minute on the flip board.
function clockwork(){
 const dial=at(211,153,c(0,2,215,'#061035',ice,4)+c(0,0,204,'url(#lacquer)',ice,3)+
   c(0,0,184,ice)+c(0,0,172,'#edf4fc',night,3)+c(0,0,150,'url(#dialEdge)','#b1c4de',1.5)+
   many(60,i=>at(0,0,b(i%5?-1:-2.5,-168,i%5?2:5,i%5?8:18,night,.4),1,i*6))+
   many(12,i=>txt(round(130*Math.sin(i*Math.PI/6)),round(9-130*Math.cos(i*Math.PI/6)),i||12,29,night,roman,0,'middle'))+
   many(24,i=>at(0,0,c(0,-196,2.7,ice),1,15*i))+
   l('M-133-126A184 184 0 0 1 108-149M128 132A184 184 0 0 1 31 181',white,3)+
   c(0,0,98,'none','#a4aecb',.8)+c(0,0,94,'none','#a4aecb',.8)+
   at(0,0,p('M-5 23L-3-86L0-104L4-85L5 23Z',night),1,-.5)+
   at(0,0,p('M-4 27L-2-133L0-153L3-133L4 27Z','#1c4883'),1,-6)+
   at(0,0,l('M0 26V-135','#ec644d',2.4)+c(0,-129,5,'#ec644d'),1,66)+c(0,0,9,gold,night,2));
 const sky=full('url(#skyA)')+spray(0,0,860,290,130,'#e1efff')+
   many(14,i=>l('M-10 '+(10+i*23)+'Q186 '+(60+i*16)+' 457 384','#7eb1f633',1.2));
 const board=at(449,115,many(4,i=>at([0,86,199,285][i],0,b(0,0,81,109,'url(#lacquer)',9,'#90abe6',1.5)+
    b(4,5,73,99,'#0b1940',6)+txt(40,84,'2359'[i],85,white,sans,-2,'middle',650)+l('M3 53H78','#061332',3)+l('M5 55H76','#476295',1)))+
    c(183,39,4.5,ice)+c(183,70,4.5,ice));
 const sunrise=dim(.84,o(150,91,196,163,'url(#clockBloom)'))+
    dim(.34,o(223,64,166,104,'url(#clockBloom)'))+
    dim(.56,o(163,135,230,6,'url(#whiteLight)'))+dim(.82,o(168,122,151,27,'url(#whiteLight)'))+
    dim(.32,p('M164 72L22 280H88ZM164 72L161 288H196ZM164 72L292 280H314Z','#fff'));
 const ledge=b(0,285,425,49,'url(#railBlue)')+b(0,283,425,8,'url(#reflection)')+
    b(0,283,425,2,white)+b(0,292,425,2,'#050b28')+
    p('M146 280Q219 277 267 282L374 295H95Z','#0b1338a8')+
    o(219,286,106,5,'#051331ad')+l('M0 308H420M0 326H420','#8bb5ff27',1.3);
 const shadowCat='<g filter="url(#sunRim)">'+cat(208,204,207,-5)+'</g>'+
    '<g filter="url(#shade)">'+cat(209,207,205,-5)+'</g>'+
    at(209,207,at(-102.5,-81,
      l('M41 17Q42 2 47 1Q58-1 70 7Q82 4 91 6Q111 0 120 7M7 43Q4 28 15 23Q22 17 32 24M144 59Q166 47 182 61','#fef9eddb',1.25)+
      p('M145 59Q161 52 171 58Q180 66 181 72Q161 57 145 59ZM186 61Q198 62 202 83Q197 72 194 71Z','#b2c0de65')+
      p('M168 70Q181 91 156 112Q181 100 168 70Z','#8da6ce47')+
      l('M172 71Q184 101 150 118M194 66Q206 80 201 92','#c8dafa6b',1.6)),1,-5);
 return sky+dial+sunrise+ledge+shadowCat+
    dim(.4,o(166,119,124,87,'url(#clockBloom)'))+
    dim(.55,o(80,285,70,15,'url(#whiteLight)'))+
    dim(.26,c(257,205,5,'#aec2f3'))+dim(.18,o(283,234,22,22,'url(#whiteLight)'))+
    dim(.64,spray(100,75,181,120,47,white,.87))+
    p('M429 0H860V335H429Z','#09245b')+b(420,0,7,336,ice)+b(429,0,5,336,'#081439')+
    dedication(452,43,white)+fx(810,36,.9,foil)+
    l('M450 61H819','#7791ca',1)+label(452,93,'DEPARTURE',white)+label(622,93,'CAR 12',ice)+txt(813,93,'12.31',16,white,mono,2,'end')+
    board+txt(450,294,'借一分钟',48,foil,cn,7,'start',700)+at(764,278,thinArrow(-36,0,75,white))+
    fx(419,79,1.8)+fx(71,296,1.3)+fx(366,78,1)+
    b(0,334,860,76,foil)+dim(.6,b(0,334,860,76,'url(#hatch)'))+
    txt(34,382,'THE LAST MINUTE',23,night,sans,2.5,'start',720)+signs(348,381,night)+slash(670,355,159,34,night);
}
// 02. A tiny glazed ropeway over a snowy col.
function mountains(){
 return full('url(#skyB)')+o(336,144,210,161,'url(#fog)')+c(334,145,52,'#fff2d8')+
   dim(.72,mountain(285,205,1.08,'#ffeadf','#c6b6c1')+mountain(717,142,1.24,'#ffdfce','#aa9faa'))+
   mountain(104,166,1.2,'#ffece5','#8da4c1')+mountain(416,240,1.3,'#fff0e8','#9da4c1')+
   p('M-10 250Q155 227 445 341Q600 283 860 211V410H0Z','#879ab3')+
   pineLine(0,330,49,18,.8,'#647e9e','#fff1f2')+
   p('M0 276Q114 271 349 361Q507 370 860 233V410H0Z','#e9e2ee')+
   pineLine(592,365,20,16,1.23,'#526d8b','#e5e8ec')+
   p('M0 284C289 302 396 410 871 294V410H0Z','#fff2e9')+
   spray(0,0,860,312,145,white,1.4);
}
function lift(x,y,k,passenger){
 const shell=b(-104,-84,208,174,'url(#cable)',14,'#9f4856',2.2)+
    b(-98,-71,196,120,'#872f45',11,gold,2)+b(-92,-64,184,110,'#ffecdf',8,'#ffb09b',1.8);
 const view=passenger?mask('liftWindow',b(-91,-63,182,108,white,8),
    o(-10,-10,119,91,'url(#light)')+cat(14,33,201,-2)):b(-2,-63,4,104,'#914661');
 const sill=p('M-108 44Q-105 36-93 37T-61 38Q-45 39-38 36Q-24 33-6 36T21 37Q39 34 58 37Q76 39 88 35Q106 33 109 43Q114 54 108 61Q101 64 100 56Q100 47 93 48T60 50Q38 50 32 47T-10 48Q-25 50-46 47T-76 49Q-91 52-99 49Q-113 53-108 44Z',white)+
    l('M-83 47Q-64 43-51 45M58 47Q72 49 89 45','#e8dce1',1.5);
 const cabin=b(-81,87,162,8,'#733953',3)+shell+view+
    p('M-90 13L-61-63H-48L-84 33ZM60 44L91-28V-6L71 44Z','#ffffff3b')+
    b(-104,44,208,8,'#8a3148',2)+l('M-97 72H97','#ffb77b',2)+sill+
    c(0,72,15,'#823047',gold,1.6)+fish(0,72,.46,'#ffeac7')+
    p('M-105-70Q-105-88-92-88Q-49-92-14-89Q21-93 54-90Q81-91 95-87Q107-84 105-73L80-75L63-75L58-69L54-76L-67-76L-72-71L-79-76Z',white);
 return at(x,y,l('M0-85V-105L21-122L17-145','#553c55',7)+l('M-1-86V-106L20-123L16-144',white,1.5)+
    at(14,-141,b(-29,-6,58,12,'#314553',5)+c(-18,-4,6,ice)+c(18,-4,6,ice),1,-11)+
    cabin+(passenger?'':b(-106,-89,212,183,'#f2e4ff77',15)),k);
}
function snow(){
 const ink='#283f62';
 return mountains()+l('M-12 147L880-10M-12 153L880-4',ink,1.9)+
    dim(.8,lift(248,145,.307,false))+lift(558,186,.97,true)+
    fir(847,301,2.4,'#3c6079','#ffe6df')+fir(779,321,1.46,'#53758e','#efe6e5')+
    spray(0,0,860,325,122,'#fffefa',1.6)+fx(337,69,1.35)+fx(485,127,1)+
    dedication(38,51,'#1b3658')+txt(38,100,'S N O W    L I N E',22,white,sans,2.6)+
    p('M-1 277C168 264 285 299 433 292S678 336 868 290V410H-1Z','#fff2e9')+
    txt(36,333,'初雪缆车',51,ink,cn,6,'start',700)+script(314,329,'First Snow',55,'#bb5363')+
    label(681,329,'CABIN  12',ink,2)+cut(32,349,790,ink)+
    label(38,385,'12.31   23:59',ink)+thinArrow(211,380,55,ink)+label(288,385,'01.01   00:00',ink)+
    txt(640,385,'雪线往返',19,ink,cn,5)+fish(805,378,.85,'#c3535d',white);
}

// 03. Low winter rooftops, compartments and a single lit dining window.
function town(){
 return full('url(#evening)')+spray(0,0,860,200,180,'#ffce99',.72)+
    many(27,i=>at(i*34,126+Math.floor(r()*62),
      b(-15,0,44,167,'#482534')+p('M-19 0L-4-25L32 0Z','#301a25')+
      many(12,j=>b((j%4)*10-11,7+15*Math.floor(j/4),5,8,r()>.44?'#ffd18d':'#63374b'))))+
    many(14,i=>at(i*70,205+Math.floor(r()*54),
      b(-35,0,71,190,'#21141e')+b(-21,-47,6,37,'#180f1b')+p('M-39 1L-5-38L39 1Z','#21141e')+
      many(12,j=>at((j%4)*16-26,7+21*Math.floor(j/4),
        r()>.36?b(0,0,9,14,'#ffb568')+l('M4 0V14M0 5H9','#833a26',1)+o(4,7,25,25,'url(#light)'):b(0,0,9,14,'#512e2b')))))+
    p('M0 285L860 310V410H0Z','#180e18');
}
function carriageWindow(x,w,withCat){
 return at(x,144,b(-4,-6,w+8,173,'#251318',15,gold,2)+b(1,0,w-2,160,'url(#fire)',12,'#984e2a',4)+
   b(4,123,w-8,34,'#713132',14)+
   p('M5 31Q7 3 33 4L54 4L29 101L42 150L8 142Z','#ad502d')+
   at(w,0,p('M-6 30Q-9 3-36 4L-50 4L-29 101L-40 150L-8 142Z','#983629'))+
   l('M5 99H30M'+(w-30)+' 99h23',gold,4)+
   (withCat?mask('trainWindow',b(4,3,w-8,146,white,9),
       cat(w/2+40,144,308,-2,true)+
       dim(.09,b(0,0,w,149,'#ffb439'))+
       p('M5 3H39Q33 67 21 97L36 150H2ZM279 6H249Q246 53 257 104L244 152H279Z','#882a21')+
       l('M4 99H24M257 104H277',gold,4)):at(w/2,64,l('M0-64V0','#593122',2.2)+p('M-31 0Q-25-28 0-26Q26-26 31 0Z','#883b23',gold,2)+o(0,0,30,6,white)+lights(0,3,65)))+
   b(0,149,w,9,'url(#wheat)',4)+dim(.22,p('M16 99L59 3H72L22 115Z',white)));
}
function amber(){
 return town()+b(12,12,836,386,'none',6,gold,1.6)+
    b(18,18,824,374,'none',5,'#e0af79',.8)+
    b(31,29,276,352,'#24171c',6,gold,1.5)+
    at(169,71,fish(0,0,1.05,gold)+l('M-106 0H-33M33 0H106',gold,1.4)+fx(-71,0,.66)+fx(71,0,.66))+
    txt(169,117,'SULLYOS',19,gold,roman,5,'middle')+
    txt(169,177,'灯火到站',44,gold,cn,3,'middle',650)+
    txt(169,215,'HOMEBOUND',19,white,serif,3,'middle')+
    l('M56 238H282M56 243H282',gold,1.2)+
    txt(169,282,'12 . 31    /    23 : 59',20,white,roman,1,'middle')+
    txt(169,319,'窗 边 席   ·   12 号 车',17,gold,cn,2,'middle')+
    at(169,349,fx(0,0,.8,gold)+l('M-54 0H-18M18 0H54',gold,1.2))+
    mask('cc',b(321,21,513,368,'#fff',4),
      b(309,100,541,283,'url(#copper)',16)+b(310,112,550,9,'url(#wheat)')+
      b(309,311,548,67,'url(#copper)')+b(309,319,554,5,gold)+b(309,366,553,3,gold)+
      carriageWindow(214,192,false)+carriageWindow(432,281,true)+carriageWindow(737,182,false)+
      repeat(323,128,43,12,c(0,0,1.3,gold))+repeat(324,357,44,12,c(0,0,1.2,gold))+
      txt(574,350,edition,18,'#ffe8b3',imprint,2.2,'middle',600)+
      l('M290 19Q638 125 886 12','#2a1720',2)+
      many(17,i=>{const x=324+i*32,y=29+Math.sin(i*Math.PI/16)*40;
        return at(x,y,l('M0 0v15','#251222',1.6)+b(-3,9,6,8,gold,1)+lights(0,18,23)+c(0,18,2.9,'#fff7d7'))})+
      spray(330,25,501,343,87,white,.82));
}
// 04. SullyOS's infinity motif in a hand-cut glass bell, with short folded lobes.
function jelly(x,y,k,rot){
 const pearl='#f2ffdc', edge='#ccfff0', mint='#b5fff1';
 const cap='M-78-1C-79-36-46-69-5-70C34-73 75-46 79-9Q82 5 71 9Q64 14 51 10Q34 20 21 14Q1 21-17 15Q-34 20-49 12Q-77 22-78-1Z';
 const skirt=dim(.79,p('M-60-6C-40 6-60 48-34 53Q-20 59-15 44C3 74 20 59 21 45Q51 57 54 34L56 3Z','url(#skirt)'))+
    p('M-59-1Q-62 21-51 31C-43 37-43 48-37 54Q-23 45-32 29C-38 19-25 7-23 1Z','url(#fold)',edge,.85)+
    p('M-59 6Q-59 30-42 34Q-34 36-37 54C-19 40-32 25-34 19Z','#72ead085')+
    p('M7 3C18 21 0 25 14 43C21 52 39 49 45 65C53 47 47 39 39 31Q29 24 40 3Z','url(#fold)',mint,1)+
    p('M15 12Q26 22 27 34Q29 43 42 47L45 65Q60 48 38 28L39 5Z','#086c9352')+
    p('M-39 4C-31 33-13 24-17 47C-20 64-4 76 13 72C-2 63 12 51 7 38C-2 21-14 30 0-2Z','url(#fold)',pearl,1.15)+
    p('M-17 27Q-6 32-16 49Q-18 70 13 72Q-8 69-3 52Q4 38-17 27Z','#00688055')+
    p('M27 5C28 23 51 49 64 39C51 27 75 13 59-4Z','url(#fold)',edge,.8)+
    p('M51 2C69 25 42 23 64 39Q43 41 41 17Z','#198ea660')+
    l('M-37 52Q-28 38-41 26M10 71C-10 58 14 49-1 33M44 62Q48 53 36 42',pearl,1.35);
 const facets=p('M-75-5L-53-39L-43-5L-17-29L-31 11L-64 4ZM-58-41L-8-66L-24-41ZM-3-69L20-42L42-51L69-22L52-8L34-36L-13-48Z','#fdffff28')+
    p('M-18-3L-38-26L-17-47L-7-18ZM13-55L52-38L43-6L16-24ZM29-1L58-13L67 3L32 9Z','#05698a38')+
    p('M-62-26L-40-50L-51-28ZM12-63L28-56L37-49Z','#eaffff9e')+
    l('M-57-40L-29-50L-11-65M15-53L48-44L65-18L52-8','#fbffff60',.78);
 const infinity='M0-23C-10-36-19-41-29-37C-42-32-40-11-26-10C-15-9-7-15 0-23C12-37 20-42 30-38C42-33 41-14 29-11C18-8 11-14 0-23Z';
 return at(x,y,
    dim(.83,o(0,-6,143,142,'url(#jellyAura)'))+dim(.64,o(0,2,76,15,'#2d99ac',mint,1.4))+
    skirt+dim(.91,p(cap,'url(#bell)',edge,1.65))+
    o(-19,-42,77,41,'url(#gleam)')+facets+
    dim(k > .8 ? .91 : .5,dim(.32,l(infinity,'#007b94',10))+l(infinity,'url(#infinity)',6.25))+
    l('M-76-10C-68-50-26-72 10-66Q46-61 63-37','#fffbcf',2.1)+
    l('M-75 6Q-64 13-50 6Q-35 14-18 9Q-1 16 19 8Q32 15 50 4Q64 9 77 1','#ccfff3e1',1.2)+
    l('M-76 5Q-70 21-49 12Q-34 20-17 15Q1 21 21 14Q34 20 51 10Q64 14 71 9','#f7ffec',1.9)+
    spray(-55,-38,107,43,43,pearl,.89)+fx(46,-37,.82,pearl)+fx(-58,-14,.54,white),k,rot);
}
function bubble(x,y,s){
 return c(x,y,s,'#c1ffff18','#a6ffffa3',Math.min(1.25,s*.14))+
    o(x-s*.32,y-s*.53,s*.25,s*.14,'#deffffed')+c(x+s*.37,y+s*.48,s*.1,'#d9fffa');
}
function diver(){
 const rim='url(#brass)';
 return at(683,181,
   o(18,25,195,178,'url(#pool)')+c(0,0,73,'#083960','#83edec',2.2)+
   c(0,0,69,'#66bfce',rim,4)+c(0,0,65,'#98e1dc')+
   // The face is behind glass but the raised paws are in the water.
   '<g style="--hind-paw:115px">'+catLayer('conductor',-86,-44,235)+'</g>'+
   c(0,0,65,'url(#glass)','#ebfffe',1.6)+
   l('M-59-20A62 62 0 0 1 10-61','#f2ffff',3)+
   p('M-44-33Q-24-60 8-56Q-22-48-29-29Q-37-20-44-33Z','#ffffffb8')+
   p('M20-54Q54-39 58-8L52 8Q43-23 9-37Z','#dfffff54')+
   l('M44 44Q60 26 61 4M-57 21Q-53 33-44 40','#87f6ff',2.4)+
   at(0,0,p('M-44 48Q-2 71 46 47L45 60Q3 84-43 61Z','#29374b','#0e293f',2)+
      l('M-44 50Q0 74 46 49',rim,6)+l('M-40 55Q2 77 43 54','#ffe6a2',1.25)+
      c(0,66,10,rim,'#192947',2)+fish(0,66,.32,night,white))+
   catLayer('cat-paws',-86,-44,235)+
   at(61,-22,b(-5,-17,17,31,'#184262',5,rim,2)+b(1,-13,9,23,rim,3)+l('M4-7V7',night,1.8),1,-2)+
   fx(-43,-49,1.08)+fx(50,-30,.6),.97,10);
}
function reef(){
 return full('url(#aqua)')+o(513,-51,522,238,'url(#pool)')+
   dim(.51,many(15,i=>at(79*i+round(32*r()),0,p('M0-1H'+round(4+r()*56)+'L-153 357H-229Z','url(#shaft)'),1,4)))+
   many(51,i=>l('M'+round(r()*873)+' '+round(r()*32)+'q14 7 29 0t37-2','#bcfff54d',round(.5+r()*1.7)))+
   spray(0,0,860,347,310,'#cfefeb',.83);
}
function aquarium(){
 const a='#defee9';
 return reef()+jelly(605,70,.47,17)+jelly(323,276,.42,-11)+jelly(462,166,1.29,-17)+
    diver()+bubble(749,144,5)+bubble(757,123,8)+bubble(744,100,3)+bubble(773,79,11)+bubble(790,55,4)+
    bubble(564,247,4)+bubble(574,231,2.5)+bubble(588,297,6)+bubble(544,212,2)+
    dedication(41,52,a)+txt(38,150,'水族夜行',64,a,cn,5)+
    txt(42,190,'AQUARIUM   LOCAL',21,'#aaf9eb',sans,4)+
    b(35,288,179,36,'#0b3c4c',18,a,1.2)+txt(124,312,'NIGHT 12',19,a,mono,2,'middle')+
    b(0,346,860,64,foil)+dim(.34,b(0,346,860,64,'url(#hatch)'))+
    txt(38,388,'陆地',25,night,cn,4)+thinArrow(118,380,77,night)+txt(220,388,'海底',25,night,cn,4)+
    label(365,384,'12.31    23:59    —    00:00',night)+slash(712,360,110,35,night);
}

// 05. A burgundy dining-car coupon. The cat is a drawing on the cup.
function diner(){
 const f='#861c2f',a='#fff1d4';
 const saucer=o(0,94,163,34,'#5d192d')+o(0,85,173,36,'url(#cup)',f,3)+o(0,81,164,29,'none',f,3)+o(0,80,126,20,'#ab6039');
 const cup=saucer+
   p('M110-40C218-79 202 44 116 47L111 29C173 27 185-48 102-16Z','url(#cup)',f,3)+
   p('M-124-56Q-115 63-52 81Q0 96 49 81Q116 63 125-56Z','url(#cup)',f,3)+
   p('M-112-5Q-80 18-29 18L-25 26Q-78 27-110 5ZM111-5Q75 18 33 18L27 26Q77 27 109 5Z',f)+
   o(0,-57,125,23,'#fff0d2',f,3)+o(0,-54,116,17,'#482122')+o(0,-53,96,12,'#b8714c')+
   l('M-95-49Q12-75 95-49M-77-49Q7-62 79-49','#f2cc98',3)+
   l('M-116-28Q0 3 116-28M-114-22Q0 9 114-22',f,1.8)+
   cat(2,18,111,-7)+
   l('M-90 16Q-72 65-32 69',white,6);
 const steam=dim(.85,l('M-48-86C-102-134-7-137-44-185M4-88C-37-132 47-134 12-176M51-83C30-105 77-116 65-141','#fff5da',4))+
   fish(-14,-154,.87,'#fff1cc',f,-14)+fx(-91,-140,.76)+fx(95,-113,.99);
 return full(a)+b(0,0,860,32,'url(#checks)')+b(0,378,860,32,'url(#checks)')+
    b(0,37,860,3,f)+b(0,370,860,3,f)+
    b(26,55,375,299,f,146)+b(32,61,363,287,'none',140,'#eda178',1.4)+
    at(202,228,steam+cup,.92,-5)+
    at(438,0,l('M0 54V357',f,1.2,'5 6'))+
    txt(481,88,'SULLYOS   /   DINING CAR',17,f,mono,2)+
    txt(815,88,'12',24,f,serif,0,'end',700)+
    l('M480 105H820M480 110H820',f,1.5)+
    txt(473,185,'午夜餐车',64,f,'STXinwei, STZhongsong, serif',8,'start',600)+
    at(498,239,txt(0,0,'Midnight Café',53,f,'Brush Script MT, cursive'),1,-4)+
    cut(480,260,340,f)+txt(480,296,'招牌热可可',23,f,cn,3)+txt(823,296,'× 02',23,f,mono,1,'end')+
    txt(480,337,'12.31   23:59',18,f,mono,1)+thinArrow(643,330,44,f)+txt(820,337,'TABLE  01',17,f,mono,1,'end');
}
// 06. A hand-franked early spring letter, snowdrops drawn as botanical specimens.
function flower(x,y,k,tilt){
 return at(x,y,
   p('M-6 0Q-58-50-48-121Q-4-86-6 0Z','#547965')+
   l('M-8-5Q-23-73-47-119','#c5cfa2',1.6)+
   p('M1-2Q18-136 80-157Q31-111 1-2Z','#366755')+
   l('M1 0Q36-118 74-151','#a8c397',1.5)+
   l('M-2 0Q-8-184 67-225Q97-241 91-204','#31583f',3)+
   many(5,i=>at(91-15*i,-206+6*i+i*i*5,
     at(0,0,l('M-6-8Q3-11 1 6','#477750',2.8)+
     p('M0 0Q-24 7-15 31Q-12 25-6 30L0 37Q8 30 15 32Q23 8 0 0Z','#f4f8ff','#889577',1)+
     p('M0 0Q-7 16 0 33Q7 31 14 31Q14 12 0 0Z','#cfd9ba')+
     l('M2 1Q17 14 12 27M-2 1Q-12 16-8 25',white,2.7)+
     o(0,0,4.6,6,'#719366'),1,-21+i*10),round(.62+i*.112),-4)),k,tilt);
}
function postage(){
 const g='#1d483b', paper='#f6f1dc',cinn='#ae4242';
 const stamp=b(-91,-100,182,200,white,3,g,1.4)+
   repeat(-79,-99,15,11.2,c(0,0,3.4,paper,g,.65))+repeat(-79,99,15,11.2,c(0,0,3.4,paper,g,.65))+
   many(17,i=>c(-90,-89+i*11,3.4,paper,g,.65)+c(90,-89+i*11,3.4,paper,g,.65))+
   b(-80,-88,160,176,'url(#green)',1,g,2)+b(-73,-80,146,160,'none',0,white,1)+
   txt(-62,-49,'12',28,g,roman,0,'start',650)+fish(45,-58,.69,g,white)+cat(3,4,127,-6)+
   b(-79,59,158,28,g)+txt(1,80,'CAT  POST',17,white,serif,2,'middle');
 const cancel=c(0,0,49,'none',cinn,2.6)+c(0,0,42,'none',cinn,1.3)+
   txt(0,-14,'春 信',15,cinn,cn,1,'middle')+txt(0,9,'12.31',20,cinn,mono,1,'middle',600)+fish(0,24,.6,cinn,white)+
   many(3,i=>at(-205,i*10-12,l('M0 0q28-14 55 0t53 0t54 0',cinn,1.7)));
 return full(paper)+b(14,14,832,382,'none',3,g,1.6)+b(21,21,818,368,'none',1,'#668572')+
    dim(.31,many(22,i=>l('M12 '+(174+i*5)+'Q125 '+(212-i*5)+' 282 409','#819878',.83)))+
    at(86,402,flower(0,0,1.18,-22)+flower(14,-9,1.39,-3)+flower(0,7,1.04,20))+
    logo(49,61,g)+txt(311,64,'THE   SPRING   MAIL',18,g,roman,3)+
    txt(255,158,'开往春天',57,g,cn,8,'start',650)+
    script(260,216,'For  the  first  bloom',52,g)+
    at(711,144,stamp,1,6)+dim(.8,at(624,232,cancel,.93,-10))+
    l('M246 283H806M246 345H806',g,1.3)+
    txt(249,326,'十二月',26,g,cn,3)+thinArrow(362,315,65,g)+txt(459,326,'花开时',26,g,cn,3)+
    label(637,323,'01A   /   01B',g)+label(251,374,'POSTAL   EXPRESS     ·     2026 — 2027',g,2.7)+
    at(793,373,flower(0,0,.74,6),1,15);
}

// 07. A punch-card graphic: five foil punches in the shape of the conductor's paw.
function punch(){
 const f='#181621',a='#ff642d';
 const paw=at(640,166,c(0,0,159,'none',f,1)+c(0,0,152,'none',f,1.3)+
   many(72,i=>at(0,0,b(-1,-147,2,i%6?4:11,f),1,5*i))+
   many(4,i=>at([-94,-36,33,93][i],[-27,-78,-77,-24][i],
     o(1,3,25,36,f)+o(0,0,25,35,foil,f,1.8),1,[-27,-10,13,26][i]))+
   p('M-75 59C-69 26-43-20-1-21C29-22 62 9 78 59C91 103 53 111 26 99Q0 89-27 98C-67 114-88 93-75 59Z',foil,f,3)+cat(5,44,110,-1),1.01,13);
 return full(a)+dim(.16,full('url(#grid)'))+
   b(0,0,84,410,f)+at(29,382,txt(0,0,'S U L L Y O S     R A I L',19,a,sans,2,'start',700),1,-90)+
   at(49,378,slash(0,0,340,18,foil),1,-90)+
   txt(111,53,'零 点 加 开',26,f,hei,5,'start',900)+
   l('M114 74H441',f,2)+
   txt(106,233,'00:00',177,f,'Impact, Arial Black, sans-serif',-4,'start',500,'textLength="339" lengthAdjust="spacingAndGlyphs"')+
   b(111,255,337,48,f,2)+txt(279,289,'EXTRA   SERVICE',28,a,sans,3,'middle',690)+paw+
   cut(107,330,730,f)+txt(113,381,'DEC 31',28,f,sans,1,'start',720)+thinArrow(238,371,71,f)+
   txt(345,381,'JAN 01',28,f,sans,1,'start',720)+txt(820,381,'02  /  ADMIT TWO',22,f,mono,1,'end',700);
}
// 08. Three-ink woodcut of a coastal railway at daybreak.
function seaside(){
 const sky=full('url(#coast)')+c(575,190,74,'#fff1b8')+
    dim(.39,many(27,i=>at(round(860*r()),100+i*4,o(0,0,round(r()*78+4),1.5,white))))+
    b(0,217,860,193,'url(#water)')+
    many(153,i=>dim(round(r()*.6+.19),b(round(435+r()*257),round(217+r()*127),round(5+r()*37),1.45,'#ffe1a1')))+
    many(129,i=>dim(round(r()*.42),b(round(r()*859),round(220+r()*164),round(5+r()*79),1,'#e0ffff')))+
    p('M-8 242L72 184L148 190L262 241L389 256L461 298L0 358Z','#1c4d6a')+
    p('M638 253L697 212L740 208L790 164L860 168V410H827L771 287Z','#133652')+
    many(8,i=>at(round(i%2?535+r()*119:770+r()*80),round(52+r()*104),l('M-10-3Q-3-4 0 4Q2-3 12-6','#233c54',2.8),round(.53+r()*.74),-8));
 return sky+at(712,216,b(-26,-92,52,92,'#bb4b2e')+p('M-21-90H13L17-68H-23ZM-24-43H21L24-20H-25Z',white)+
   b(-30,-99,60,10,'#192f40')+b(-21,-133,42,35,'#fdc377',3,night,3)+l('M-10-132V-100M10-132V-100',night,3)+
   p('M-31-133L-3-154L31-133Z','#e85c33',night,2)+l('M0-152V-165',night,3)+lights(0,-115,45));
}
function sunrise(){
 const f='#102c47',a='#ffedc2';
 const train=b(-44,193,446,109,'#fbdf9f',25,f,3)+
    p('M351 193H416Q443 197 459 223L494 270Q504 300 472 303H351Z','#fee5bc',f,3)+
    b(-8,201,465,6,'#ca4a32')+b(-31,272,519,23,'#da5031')+b(-15,277,504,5,a)+
    many(5,i=>b(i*54-6,216,43,44,'#184462',7,f,3)+l('M'+(i*54)+' 256l25-38','#4d8397',6))+
    b(269,204,47,92,'#f3ab65',3,f,2)+b(275,212,35,48,f,3)+
    p('M331 211H423L461 266H331Z','#448297',f,3)+
    at(392,217,p('M-73 46V-25Q-73-53-42-53H36Q58-53 65-29L87 46Z',a,f,3)+
       cat(1,-3,107,4)+l('M-70 40H82',f,3))+
    b(-20,299,508,13,f,5)+c(456,284,8,white,f,2)+lights(456,284,20)+
    many(6,i=>c(i*76+47,313,15,'#0d2943')+c(i*76+47,313,7,'#50859b'));
 return seaside()+logo(35,43,a)+txt(30,122,'日出之前',68,white,cn,7,'start',700)+
    txt(35,160,'COAST   LINER',19,a,sans,6)+
    l('M-14 207L500 346L876 309',f,11)+
    p('M0 314L860 327V410H0Z',f)+
    at(-24,8,train,1,-2)+
    b(0,324,860,86,a)+l('M0 333H860',f,1.3)+
    signs(36,380,f)+txt(331,379,'12.31    →    01.01',20,f,mono,2)+
    b(652,348,164,45,'none',22,f,1.4)+txt(735,378,'靠 海 双 座',19,f,hei,1,'middle',750);
}

const studies=[
 ['借一分钟','猫把今年最后一分钟留给你了。','BLUE HOUR',clockwork,night,foil,()=>full('url(#skyA)')+spray(0,0,860,410,234,white)+repeat(31,95,8,55,l('M0 0V220','#e0edff66',3))],
 ['初雪缆车','第一片雪，落在我们这节车厢。','SNOW LINE',snow,'#2b4966','#fff3e8',mountains],
 ['灯火到站','我在亮灯的那扇窗等你。','HOMEBOUND',amber,'#48282c','#ffedc2',town],
 ['水族夜行','熄灯以后，整片海从窗前游过。','AQUARIUM LOCAL',aquarium,'#09374b','#d9f4e7',()=>reef()+jelly(100,143,.52,-17)+jelly(400,151,.43,17)],
 ['午夜餐车','鱼干收到啦，今晚的热可可我请。','DINING CAR',diner,'#881e30','#ffeaca',()=>full('#fbceaf')+dim(.3,full('url(#checks)'))+o(252,223,242,168,'url(#mist)')],
 ['开往春天','这张票，可以一直坐到花开。','SPRING MAIL',postage,'#274f40','#f6f2dc',()=>full('url(#green)')+flower(93,316,1,0)+flower(411,367,1.2,-19)],
 ['零点加开','刚好多开一班，刚好空了两座。','EXTRA SERVICE',punch,'#15161f','#ff7540',()=>full(foil)+dim(.33,full('url(#hatch)'))+txt(51,298,'00',289,'#ff6c32','Impact, sans-serif')],
 ['日出之前','一起去接明年的第一道光吧。','COAST LINER',sunrise,'#133452','#ffefca',()=>at(-110,0,seaside(),1)]
];
function reverse(i){
 const [title,quote,line,,ink,paper,scene]=studies[i];
 const photo=mask('snap'+i,b(40,74,411,264,ink,31),
    scene()+dim(.23,b(30,0,427,366,'#ffffff'))+
    b(34,308,440,55,ink)+b(33,307,440,5,foil)+
    '<g class="pair">'+[0,1].map(j=>'<image data-person="'+j+'" x="'+(j?218:45)+'" y="98" width="228" height="228" href="../../../../assets/sully-support/receipts/'+(j?'kimono':'buns')+'.webp"/>').join('')+'</g>'+
    '<g class="pets">'+[0,1].map(j=>'<image data-pet="'+j+'" x="'+(j?215:31)+'" y="119" width="251" height="217" href="../pet-'+(j?'holly':'sully')+'.png"/>').join('')+'</g>');
 return full(paper)+dim(.27,full('url(#hatch)'))+b(0,0,486,410,ink)+
    txt(37,44,title,23,paper,cn,3)+txt(446,43,line,14,paper,mono,2,'end')+
    b(32,66,427,280,'none',36,foil,3)+photo+
    label(40,383,'CAR 12',paper)+label(382,383,'12.31',paper)+fish(244,377,.9,paper,ink)+
    (i<4?txt(522,48,edition,18,ink,imprint,1,'start',600):label(522,47,'SULLYOS    /    12',ink))+fx(812,41,1.15,ink)+cut(520,68,307,ink)+
    txt(520,126,'小满 × 冬青',34,ink,cn,1,'start',700,'data-sign=""')+
    '<g data-words="">'+[0,1,2,3].map(j=>txt(524,181+32*j,'',21,ink,'STKaiti, KaiTi, serif',.6)).join('')+'</g>'+
    cut(519,309,306,ink)+'<g data-month="">'+label(523,359,'12 . 31',ink)+'</g>'+script(699,379,'Sully',58,ink);
}
function draw(){
 $('shared').innerHTML=defs;
 $('gallery').innerHTML=studies.map(([name,quote,line,draw],i)=>
    '<article><header><span>0'+(i+1)+'</span><b>'+name+'</b><em>'+quote+'</em></header>'+
    '<button type="button" class="ticket" aria-label="翻看'+name+'"><div class="cover">'+sheet(draw(),[.32,.68,.46,.34,.42,.5,.34,.64][i])+'</div>'+
    '<div class="reverse">'+sheet(reverse(i))+'</div></button></article>').join('');
}
function fit(el,s,width){
 el.textContent=s;
 el.removeAttribute('textLength');
 if(el.getComputedTextLength()>width){
   el.setAttribute('textLength',width);
   el.setAttribute('lengthAdjust','spacingAndGlyphs');
 }
}
function personalise(){
 const name=$('name').value.trim()||'小满',char=$('role').value.trim();
 const note=$('note').value.trim();
 document.querySelectorAll('article').forEach((node,i)=>{
   fit(node.querySelector('[data-sign]'),name+(char?' × '+char:''),300);
   const words=Array.from(note);
   const greetings=[
     ['猫把今年最后一分钟留给你了。','谢谢你陪我们坐到这一站。'],
     ['第一片雪，落在我们这节车厢。','谢谢你送来的暖意。'],
     ['我在亮灯的那扇窗等你。','谢谢你又来找我玩。'],
     ['熄灯以后，整片海从窗前游过。','谢谢你请我看鱼。'],
     ['鱼干收到啦，','今晚的热可可我请。','谢谢你，明年也来坐坐呀。'],
     ['这张票，可以一直坐到花开。','谢谢你给猫儿的小鱼干。'],
     ['刚好多开一班，刚好空了两座。','谢谢你，明年见。'],
     ['谢谢你陪我们走过这一年。','一起去接明年的第一道光吧。']
   ];
   const lines=note?[]:greetings[i];
   while(words.length){
     let n=Math.min(13,words.length);
     if(words.length>n&&'。，！、？'.includes(words[n]))n++;
     lines.push(words.splice(0,n).join(''));
   }
   node.querySelectorAll('[data-words] text').forEach((t,j)=>fit(t,lines[j]||'',294));
 });
}
draw();
const articles=[...document.querySelectorAll('article')];
$('turn').onclick=()=>{
 const flip=articles.some(el=>!el.classList.contains('flipped'));
 articles.forEach(a=>a.classList.toggle('flipped',flip));
 $('turn').textContent=flip?'全部看正面':'全部看背面';
 personalise();
};
$('pose').onchange=()=>document.body.classList.toggle('pet',$('pose').value==='pet');
for(const article of articles){
 const btn=article.querySelector('.ticket');
 btn.onclick=()=>{article.classList.toggle('flipped');personalise();$('turn').textContent=articles.every(a=>a.classList.contains('flipped'))?'全部看正面':'全部看背面'};
 btn.onpointermove=e=>{const box=btn.getBoundingClientRect();btn.style.setProperty('--shine',((e.clientX-box.left)/box.width*130-15)+'%')};
 btn.onpointerleave=()=>btn.style.removeProperty('--shine');
}
for(const key of ['name','role','note'])$(key).oninput=personalise;
document.fonts.ready.then(personalise);
