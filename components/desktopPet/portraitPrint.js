// Second camera, at the traveller's height. One ink scale per print, with a
// separate light for the silhouette. The original pose/time recipe is retained.
import {citadel,flight,meridian,roseWindow,town} from './postcardTown';
import {at,birds,dust,fade,line,oval,path,rect,repeat,star,ring,round,pine,arcade,vine,windowGrid,inks} from './postcardInk';
import {develop} from './postcardLight';

const black='#070707',shade='#272727',half='#555555',wash='#929292',pale='#dadada',lit='#ffffff';
const moon=(x,y,r)=>oval(x,y,r,r,lit);
const arc=(x,y,r)=>at(x,y,r/100,path('M-89 -46A100 100 0 1 0 90 -44A92 92 0 0 1-89 -46',lit),-44);
const specks=(x,y,w,h)=>dust(29,x,y,w,h,pale,1.6);
const drift=(x,y,s)=>at(x,y,s,fade(.66,repeat(23,i=>rect(-47+i*79%91,i*47%54,3+i*37%23,.7+i%3*.53,lit))));
const gulls=(x,y,s=1)=>at(x,y,s,birds(0,0,shade),-9);
const poles=(x,y,s)=>at(x,y,s,repeat(3,i=>at(36*i,0,1-i*.14,rect(0,-103,10,111,shade)+rect(0,-103,2,109,pale)+rect(-2,-101,14,4,black))));
const mistwood=(x,y,n,s,c)=>at(x,y,s,repeat(n,i=>pine(i*28,10*Math.sin(i*3),.54+(i*7%13)/15,c)));
const flakes=(n,c)=>repeat(n,i=>at(13+(i*i*41+13*i)%518,9+i*83%398,.35+i%7*.18,path('M0 0Q-8 6 1 13Q6 9 0 0',c),i*71));
const bough=(x,y,s,c)=>at(x,y,s,path('M-47 430Q56 330 34 251C13 163 67 110 107 92Q172 48 195 8L155 49Q213 43 296 4Q248 48 166 66L106 111Q86 132 74 160Q150 114 203 134Q163 126 126 149Q87 166 64 204Q45 246 70 326Q45 395 119 420H-47Z',c)+
    line('M66 263Q65 190 152 185L191 164M209 45L269 49L281 36M108 118L148 84L167 38',c,4)+
    repeat(62,i=>at((i*29)%294,5+i*43%55,.28+i%8*.11,oval(0,0,55,39,c),i*47)));
const bank=(x,y,s,c)=>at(x,y,s,repeat(18,i=>at(i*13,4*Math.sin(i),.41+(i*11%17)*.047,
    path('M0 0Q-3-44 -31-81Q4-56 0 0M1 0Q3-60 28-53Q7-42 1 0M0 0L-2-79L4 0Z',c),i*19%53-26)));
const hedge=(x,y,s,c)=>at(x,y,s,repeat(12,i=>at(i*21,4*Math.sin(i),.35+i%4*.19,
    path('M0 0Q-46 -52 1 -125Q39 -73 0 0Z',c),i*33%104-49)));
const flip=art=>'<g transform="translate(540 0) scale(-1 1)">'+art+'</g>';
const beam=(d)=>fade(.24,path(d,lit));
const slats=(y,c=black)=>fade(.51,repeat(6,i=>rect(0,y+3*i*i,540,1+i*.22,c)));
const terrace=(y,c)=>path('M0 '+(y+27)+'L238 '+y+'H540V420H0Z',c)+line('M0 '+(y+27)+'L238 '+y+'H540',pale,2);
const sail=(x,y,s)=>at(x,y,s,path('M-41 1H41L22 13H-22ZM-2 -2V-88L-35 -2Z',shade)+path('M1 -78L32 -2H1Z',lit)+line('M-44 17H47M-15 23H31',pale,1.5));
const bloom=(x,y,s,c)=>at(x,y,s,repeat(9,i=>at(0,0,.76+(i%3)*.12,path('M0 0Q-19 -12 0 -46Q19 -14 0 0Z',c),i*17-68))+oval(0,0,23,5,c));
const stone=(x,y,w,h,c)=>at(x,y,1,'<g transform="scale('+w+' '+h+')">'+path('M0 0L.09 -.71L.4 -1L.62 -.95L.75 -.56L.91 -.46L1 0Z',c)+'</g>');
const chime=(x,y,s)=>at(x,y,s,line('M0 -210V49',pale,1.3)+oval(0,-27,4,4,lit)+
    fade(.38,path('M-37 9Q-28-39 0-34Q32-33 37 9Z',lit))+line('M-36 9Q-29-35 0-34Q32-33 37 9M-21-8Q-17-19-10-20',lit,2)+
    oval(0,10,37,4,lit)+oval(0,13,7,6,pale)+path('M-8 41L9 36Q22 91-2 118L-22 107Q0 80-8 41Z',wash)+line('M6 45Q11 78 -4 103',pale,2));
const streetLamp=(x,y,s,halo)=>at(x,y,s,rect(-3,-122,6,128,black)+rect(-8,-14,16,14,black)+
    path('M-9 -126L-16-161H16L10-126ZM-21-161L0-184L22-161Z',black)+
    path('M-11-157H11L7-131H-7Z',lit)+oval(0,-146,59,64,halo));
const highrise=(x,y,s,c)=>at(x,y,s,repeat(14,i=>at(46*i,3+(i*11%6)*9,1,
    rect(0,-50,47,100,c)+path('M-4-49L22-76L52-49Z',c)+rect(32,-71,5,17,c)+
    fade(i%3?.46:.84,windowGrid(7,-41,3,3,12,13,pale)))));
const summit=(x,y,s,c)=>at(x,y,s,path('M-60 143L-2 27L45 65L178 -78L231 -17L266 -38L320 31L374 6L493 -64L616 51V196H-60Z',c)+
    fade(.55,path('M87 23L178 -78L167-27L146-15L149-3L123-5ZM418 -18L493-64L484-33L470-39Z',pale)));
const portico=(x,y,s)=>at(x,y,s,arcade(0,0,1,7,shade,half)+rect(0,-9,560,3,black)+
    repeat(7,i=>at(40+80*i,-11,1,rect(-1,-24,2,26,shade)+oval(0,-25,3,3,lit))));
const grounds={
  // Alternate crown or horizon, origin of light, and print ink.
  async_station:['indigo',182,139], cliff_404:['mist',191,127], fifo_pier:['rose',192,129],
  udp_post:['ocean',161,217], redirect_ferry:['cove',155,179], echo_grotto:['iris',203,168],
  semaphore_reef:['ember',206,123],overflow_weir:['indigo',174,142],
  binary_maple:['flame',277,176],gc_teahouse:['jade',172,162],cache_bookshop:['lilac',148,172],
  stack_mill:['evening',205,170],recursive_glass:['tide',221,202],null_garden:['indigo',181,166],
  slowlog_trail:['mist',195,217],debounce_bell:['iris',162,188],mutex_hammock:['ocean',155,176],
  cdn_torii:['iris',187,152],git_bridge:['navy',173,167],sleep_aurora:['iris',279,133],
  breakpoint_lift:['rose',166,161],diff_ice:['cove',163,171],bisect_dome:['wine',215,163],
  coldboot_nursery:['navy',138,181],timezone_inn:['rain',179,152],
  utf8_alley:['wine',257,132],idb_oasis:['indigo',166,146],ping_tower:['ocean',147,136],
  teapot_418:['pearl',143,189],rubber_duck:['tide',159,166],cron_laundry:['indigo',130,144],
  pixel_marsh:['navy',189,207],last_commit:['silver',171,166],
};

export function portraitPrint(id,uid){
  const palette=inks(uid),{ink,glow,motif}=palette;
  const [dye,x,y]=grounds[id];
  const light=(a,b,w,h=w)=>oval(a,b,w,h,glow);
  const haze=(a,b,w,h=w)=>fade(.52,light(a,b,w,h));
  const water=(level)=>rect(0,level,540,420-level,ink('water',[pale,half,shade,black]))+
    haze(x,level,154,50)+drift(x,level+3,1.18);
  const sky=rect(0,0,540,420,ink('sky',[shade,half,half,wash,shade]))+
    oval(x,y,247,212,ink('dawn',[lit,wash],true));
  const night=rect(0,0,540,420,ink('night',[black,shade,half,wash,shade]))+dust(91,0,1,539,262,pale,1.27);
  const sunlit='rgb(255,236,170)', ember='rgb(255,124,76)';
  const floor=ink('floor',[half,shade,black]);
  const ice=ink('frost',[lit,pale,half,shade],false,28);
  const tint=ink('veil',[shade,half,pale,lit],false,55);
  const ledge=terrace(326,floor);
  let back,front='';
  switch(id){
    case 'async_station':{
      const car=round(0,0,197,69,7,shade)+rect(4,50,193,3,pale)+repeat(6,i=>round(9+31*i,12,23,29,2,i===3?half:lit))+
        rect(26,0,32,63,black)+rect(32,11,19,24,pale)+rect(0,62,197,14,black);
      back=night+haze(174,132,207)+arc(169,108,66)+fade(.59,highrise(0,214,.94,half))+
        line('M0 180L540 71M22 132L537 102',shade,2)+
        at(-34,201,1,repeat(4,i=>at(i*200,0,1,car)),-7)+rect(0,275,540,145,shade)+
        path('M0 303L540 254V420H0Z',floor)+path('M0 316L540 264L540 271L0 330Z',pale)+
        path('M0 0H540V23L0 86ZM47 45H69V347H47Z',black)+
        line('M59 136L160 59M51 92L341 42',black,9)+line('M376 35V90M458 28V90',black,2)+
        round(349,77,137,41,5,black)+'<text x="381" y="106" letter-spacing="4" fill="#fffedf" font-size="23">await</text>'+
        fade(.26,repeat(38,i=>line('M'+(i*71%541)+' '+(i*13%398)+'l-8 29',lit,1)));
      front=streetLamp(109,394,1.25,glow)+path('M0 348L229 420H0Z',black);
      break;
    }
    case 'cliff_404':
      back=sky+moon(203,130,75)+gulls(288,144,.79)+water(230)+
        path('M0 208L121 194L234 222L162 230L139 252L45 263L12 315H0Z',shade)+
        at(128,186,1,path('M-22 22L-12-95H12L23 25Z',black)+rect(-17,-124,34,29,shade)+
          rect(-23,-98,46,6,black)+path('M-24-124L0-141L24-124Z',black)+rect(-13,-119,26,15,lit))+
        beam('M125 75L540 66V168Z')+light(125,75,76)+
        path('M0 207L102 197L186 215L166 216L29 214Z',wash)+
        path('M0 335L176 297L252 325L417 340L540 303V420H0Z',shade)+haze(320,345,203,21);
      front=bank(-18,434,.97,black)+flip(bank(-7,430,.59,black))+line('M467 335V211L535 106',black,11);
      break;
    case 'fifo_pier':{
      const rice=(xx,yy,s)=>at(xx,yy,s,oval(0,20,79,13,black)+oval(0,13,79,11,pale)+
        round(-44,-16,88,31,15,ice)+path('M-55 -3Q-58-35-21-31Q55-39 54-7Q12-19-55-3Z',ember));
      back=sky+moon(193,119,59)+fade(.65,town(-24,211,.99,shade,1))+water(210)+
        path('M0 0H540V45L0 93ZM0 39H47V410H0ZM512 0H540V420H512Z',black)+
        repeat(6,i=>at(95+i*77,80-i*7,1,path('M0-11H71V38L62 50H0Z',shade)+ring(35,21,14,pale,2)))+
        rice(201,219,.33)+rice(112,243,.54)+rect(0,309,540,111,floor)+rect(0,309,540,4,pale)+slats(316)+
        beam('M39 313H178L264 420H127Z');
      front=rice(99,360,.93)+line('M-7 276L129 304M-15 264L129 298',shade,5);
      break;
    }
    case 'udp_post':{
      const bottle='M-30-134H30V-89C28-66 79-68 79-12V95Q76 117 0 117T-79 95V-12C-79-68-28-66-30-89Z';
      back=night+water(181)+haze(160,200,200)+at(145,198,1.23,
        fade(.38,path(bottle,ice))+line(bottle,pale,1.5)+
        round(-28,-149,56,29,6,shade)+round(-35,-132,70,11,4,ice)+
        path('M-78 13Q-44 30 1 15T78 10V91Q60 111 0 106T-78 89Z',floor)+
        at(4,9,.64,sail(0,0,1.25),6)+drift(-2,37,.6)+
        line('M-58 62V-13Q-58 -41 -32 -50M57 78V50',lit,4)+star(27,-108,11),-9)+
        line('M114 29Q383 170 546 29',black,2)+
        repeat(4,i=>at(246+i*78,77+i*5,1,rect(-2,-6,4,12,black)+rect(-25,5,55,34,pale)+path('M-25 5L2 29L30 5Z',lit),12-i*10))+
        terrace(334,floor)+slats(337);
      front=at(95,385,1.1,rect(-96,-33,192,66,shade)+path('M-94-34L-4 8L96-34Z',half)+moon(0,7,11),-14);
      break;
    }
    case 'redirect_ferry':
      back=sky+moon(163,147,54)+fade(.56,citadel(247,226,.86,half,lit)+town(0,226,.87,shade))+water(226)+sail(132,257,.46)+
        path('M0 0H540V420H0ZM44 185A177 164 0 1 0 398 185A177 164 0 1 0 44 185Z',black,true)+
        ring(221,184,187,half,6)+repeat(26,i=>at(221,184,1,oval(0,-199,4,4,wash),i*360/26))+
        at(393,191,.65,rect(0,-117,9,190,black)+path('M-97-72H37V-48H-97L-114-60ZM-33-36H89L107-22L89-8H-33Z',half)+
          line('M-74-60H15M-12-23H68',lit,2),7)+terrace(313,floor)+slats(318)+beam('M100 332H264L217 420H0Z');
      front=flight(-18,435,12,16,9,black,half);
      break;
    case 'echo_grotto':
      back=night+moon(195,140,86)+haze(198,170,169)+water(221)+
        path('M0 0H540V420H0ZM41 285Q112 34 242 55Q290 76 321 137L369 268Q158 259 41 285Z',half,true)+
        path('M0 0H540V420H0ZM77 314Q18 221 84 108L127 34Q228-6 292 60L325 39L356 124L398 150L506 330Z',shade,true)+
        path('M0 0H159L100 56L74 145L0 217ZM540 0H227L289 42L322 142L332 81L421 169L504 320L540 343Z',black)+
        fade(.33,repeat(4,i=>ring(173,231,31+i*31,lit,1)))+ledge+
        at(126,329,1.2,path('M-80 6Q-57-94 5-79Q110-57 34 2Z',ice)+line('M-56-7C-18-107 66-60 34-20C11 12-24-35 8-39Q19-40 17-27',shade,3),-9);
      front=stone(-75,433,231,93,black)+specks(66,64,210,214);
      break;
    case 'semaphore_reef':
      back=sky+moon(235,146,68)+fade(.5,town(0,217,1,half,1))+water(216)+sail(200,231,.41)+sail(77,288,.76)+
        rect(110,0,7,420,black)+path('M115 48Q148 91 217 77L193 93L224 112Q162 132 115 95Z',shade)+
        line('M113 5Q274 210 565 73',black,2)+
        repeat(8,i=>at(208+i*39,86+13*i-1.72*i*i,.84,path('M0 0L26 4L10 38Z',i%2?half:pale),i*4))+
        ledge+poles(464,345,.83);
      front=bank(-46,428,.91,black)+path('M0 360L190 385L269 420H0Z',black);
      break;
    case 'overflow_weir':
      back=night+light(181,124,219)+arc(181,127,110)+water(200)+
        path('M0 177L122 221L329 210L413 187L540 173V420H0Z',shade)+
        path('M25 190L122 218L300 211L282 399H57Z',ice)+
        repeat(29,i=>rect(42+i*8.6,218+i%3*4,1+i%2,46+(i*31)%114,pale))+
        light(145,364,147,55)+rect(215,118,5,170,black)+repeat(15,i=>rect(215,125+i*9,i%5?10:20,3,black))+
        path('M540 218L424 301L209 316L160 343L104 420H540Z',floor)+line('M178 336L215 315L416 303',lit,3);
      front=specks(39,270,170,99)+stone(-65,435,172,155,black);
      break;
    case 'binary_maple':
    case 'null_garden':
    case 'mutex_hammock':{
      const fall=id==='binary_maple',swing=id==='null_garden';
      const forest=motif(bough(0,0,.95,shade));
      back=(fall?sky:night)+light(x,y,205)+moon(x,y,fall?76:60)+
        fade(.42,mistwood(-6,253,22,1,half))+water(242)+
        at(0,0,1.04,forest)+flip(at(-38,-24,1.14,forest))+
        (fall?path('M0 285Q104 304 285 257L540 313V420H0Z',floor)+
          path('M23 420Q109 308 291 258Q167 328 161 420Z',wash)+
          at(128,331,1,rect(-5,-143,10,148,black)+path('M-50-142H60V-113H-50L-65-127ZM-38-103H63L81-90L63-76H-38Z',shade)+
          line('M-45-127H42M-24-89H56',pale,1.6),-7):
          (swing?line('M116 72L108 251M242 15L234 248',black,3)+at(173,248,1,rect(-80,-4,158,14,black)+rect(-81,-5,161,3,lit),-2)+oval(176,310,92,5,half):
          path('M55 155Q175 259 466 94Q242 365 55 155Z',shade)+line('M55 155Q175 259 466 94',pale,3)+
          at(130,83,1,ring(0,0,15,lit,5)+line('M0-16V-79M0 16V64H14M0 49H11',lit,5),-9))+
          path('M0 370L176 333L369 315L540 253V420H0Z',floor))+
        haze(316,352,154,25);
      front=bank(-45,437,1.16,black)+flip(bank(-30,421,.55,black))+
        (fall?flakes(47,pale)+flakes(28,shade):swing?flakes(24,lit)+vine(93,74,1.42,black,shade):light(171,342,86)+
        path('M140 361Q119 339 167 300Q147 330 178 343L190 327Q212 364 140 361Z',lit)+line('M128 370L201 356M139 354L199 370',shade,9));
      break;
    }
    case 'gc_teahouse':
    case 'teapot_418':{
      const tea=id==='gc_teahouse';
      const cup=at(119,338,1.35,oval(0,0,89,8,shade)+oval(0,-6,81,7,pale)+ring(48,-37,20,pale,7)+
        path('M-57-62H57Q56-4 0-8Q-48-3-57-62Z',ice)+oval(0,-62,57,9,lit)+oval(0,-61,48,6,half)+
        line('M-40-44Q-31-22-19-24',lit,2));
      back=sky+(tea?fade(.36,repeat(11,i=>at(18+i*52,289,1,line('M0 0V-340M0-88L-34-127M0-169L42-215',shade,5),i*11%21-8))):
        highrise(-7,240,.91,wash))+
        (tea?ring(210,148,297,black,232)+ring(210,148,178,wash,3)+vine(115,-8,1.6,shade,half):
        path('M0 0H540V322H0ZM25 322V127Q145-87 267 127V322ZM299 322V127Q410-67 525 127V322Z',black,true)+line('M0 152H540M138 32V310M409 32V325',shade,5))+
        rect(0,299,540,121,floor)+beam('M64 300H177L275 420H98Z')+slats(303)+light(168,184,147)+
        (tea?cup:at(152,310,1.29,ring(54,-45,32,ice,10)+
          path('M-42-26Q-74-33-93-92L-106-99Q-76-103-60-78L-27-60Z',ice)+
          path('M-45-75Q-93 3 0 5T45-75Z',ice)+oval(0,-75,45,6,shade)+
          path('M-40-78Q0-107 40-78Z',lit)+moon(0,-94,6)+line('M-49-24Q-7-8 50-25',pale,2)+
          '<text x="0" y="-34" fill="#242424" text-anchor="middle" font-family="serif" font-size="24">418</text>'))+
        fade(.74,at(tea?121:36,tea?244:172,1,path('M0 0C-38-43 64-63 25-118C91-62-23-41 0 0Z',lit)+line('M16-7Q9-33 48-54',lit,2)));
      front=tea?hedge(-19,437,.9,black):vine(502,-8,1.25,black,shade);
      break;
    }
    case 'stack_mill':
      back=sky+moon(208,149,92)+fade(.6,town(-63,244,1.16,half,1))+
        at(149,160,1,path('M-61 151L-32-20L0-64L36-21L63 144Z',shade)+rect(-10,43,23,35,pale)+
        repeat(4,i=>at(0,0,1,rect(-4,-139,7,144,black)+rect(1,-137,26,91,shade)+
          repeat(9,j=>rect(3,-133+10*j,22,2,wash)),i*90-27))+moon(0,0,6))+
        path('M0 306Q145 233 324 291L540 233V420H0Z',floor)+
        path('M117 309H540V420H64Z',shade)+slats(313)+oval(131,365,111,12,black)+
        repeat(5,i=>oval(126,351-i*13,76,19,half)+oval(125,347-i*13,76,17,pale))+
        path('M61 282Q136 253 183 283Q177 292 159 290C154 332 139 333 139 290H111Q93 344 89 291Z',half)+rect(108,267,27,12,lit);
      front=flip(bank(-18,446,.78,black))+bank(-55,428,.67,black)+flakes(28,pale);
      break;
    case 'recursive_glass':
      back=night+light(217,179,186)+
        repeat(5,i=>at(204,172,.29+i*i*.093,line('M-176 145V-64L0-166L176-64V145M-176-64H176M0-166V-65',i<2?pale:shade,7)))+
        path('M0 278L176 200H241L540 337V420H0Z',floor)+repeat(6,i=>line('M210 202L'+(i*139-123)+' 420',half,1.2))+
        fade(.25,oval(194,216,91,189,glow))+light(195,253,75,13)+line('M195 215Q188 230 194 252',pale,2)+
        path('M192 243Q191 225 168 221Q175 244 192 243M192 236Q201 214 216 221Q209 235 192 236',wash)+bloom(195,215,.72,lit)+
        vine(96,-18,1.6,shade,half)+vine(451,-10,1.82,shade,black);
      front=hedge(-94,440,1.22,black)+flip(hedge(-93,432,.72,black))+bloom(69,363,.84,pale)+specks(90,76,226,235);
      break;
    case 'slowlog_trail':
      back=night+fade(.38,mistwood(0,272,20,1,shade))+light(177,229,231)+
        path('M0 203Q91 388 536 251Q336 394 0 234ZM0 235Q167 311 470 295L540 327V420H0Z',floor)+
        path('M10 420Q511 355 128 286Q530 347 151 420Z',ice)+
        at(135,207,1.19,oval(0,0,58,58,ice)+line('M-54-15Q-45-49-10-54',lit,3)+line('M-43 34C-81-31 19-94 48-16C70 42-31 56-26-4C-22-35 21-27 16-5Q10 11-4-2',shade,3)+
         path('M62 12Q78 5 78 32Q74 65-19 62L-91 55Q-45 32 12 42Q46 50 62 12Z',pale)+
         line('M74 24Q79-2 95-4M66 25L63-16',shade,2)+oval(95,-4,4,4,shade)+oval(63,-16,4,4,shade))+
        path('M0 0H222Q117 8 0 192ZM540 0H293Q434 82 540 243Z',black)+
        star(109,144,10)+star(248,357,9);
      front=hedge(-88,442,1.26,black)+flip(bank(-56,428,.55,black));
      break;
    case 'debounce_bell':
      back=night+light(201,140,241)+fade(.46,bough(99,-62,1,shade))+
        roseWindow(192,151,118,shade,ink('orchid',['rgb(110,95,217)','rgb(255,148,167)',lit]),sunlit)+
        fade(.47,oval(204,192,196,178,glow))+fade(.43,arcade(-6,231,1,7,half,pale))+
        beam('M92 113L256 77L477 420H286Z')+
        path('M0 0H540V420H0ZM40 326V141Q40 12 192 6Q350 14 350 149V326ZM390 326V182Q388 117 447 84Q509 121 509 182V326Z',black,true)+
        chime(359,112,.58)+chime(430,168,.46)+vine(40,5,1.6,shade,half)+
        terrace(322,floor)+flight(-5,421,13,16,7.6,black,pale)+light(275,334,141,28);
      front=vine(3,-45,2.43,black,shade)+flip(hedge(-94,435,.72,black))+flakes(16,lit);
      break;
    case 'cache_bookshop':
      back=night+light(175,139,196)+at(177,212,1,path('M-76 61V-87Q-68-155 0-183Q68-155 76-87V61Z',ice)+
        line('M-76-83H76M0-182V55M-44 55V-84L0-138L44-84V55',shade,4)+ring(0,-95,40,half,2))+
        portico(-96,242,1.2)+beam('M191 39L253 104L450 420H209Z')+
        repeat(8,i=>at(-26,205+i*20,1,rect(0,0,113+i*32,23,shade)+rect(0,0,114+i*32,3,pale)))+
        rect(345,0,195,420,black)+repeat(6,i=>at(345,58*i,1,repeat(12,j=>rect(6+j*16,5+(j*19%12),12,44-j*19%12,j%3?shade:half))+rect(0,52,195,2,wash)))+
        ledge+light(282,336,156,33)+specks(98,35,213,224);
      front=at(101,377,1.3,path('M-70-35Q-9-52 0-9Q23-53 69-49L86 2Q27-4 0 15Q-32-7-92 2Z',ice)+line('M0-10V14',shade,1.5))+star(98,302,10);
      break;
    case 'cdn_torii':{
      const gate=(a,b,s,c)=>at(a,b,s,rect(-6,-192,12,198,c)+rect(164,-189,12,195,c)+rect(-32,-142,236,9,c)+
        path('M-58-208Q76-172 228-208L210-188Q83-157-42-191Z',c)+line('M-56-208Q76-172 229-208',pale,1.6)+
        rect(78,-182,14,43,c)+line('M4-133Q81-76 169-133',c,3)+repeat(5,i=>at(31+i*27,-106-3*(i-2)**2,1,path('M-4 0H3V8L-6 22L-4 10H-9Z',c))));
      back=sky+fade(.45,summit(-80,183,1.2,half))+light(149,150,194)+water(230)+
        gate(66,243,.87,shade)+gate(246,213,.39,half)+gate(339,203,.24,half)+
        fade(.39,repeat(9,i=>rect(65+i%2*140,244+i*8,12+i%3,5,shade)))+
        path('M0 420L153 311L540 240V420Z',floor)+line('M0 420L153 311L540 240',pale,3)+
        gate(480,370,1.98,black)+streetLamp(189,339,.63,glow);
      front=bank(-44,432,.93,black)+flakes(32,pale);
      break;
    }
    case 'git_bridge':
      back=night+moon(184,136,88)+fade(.58,summit(0,213,1,wash))+water(226)+
        path('M0 152Q267 364 540 127V184Q260 401 0 214Z',shade)+
        line('M0 116Q267 318 540 91M0 145Q267 357 540 120',pale,4)+
        repeat(15,i=>rect(i*38,98+26*i-i*i*1.96,5,62,black))+
        pine(447,289,2,black)+pine(503,326,2.84,black)+path('M0 381Q151 349 214 355T540 287V420H0Z',ice);
      front=pine(44,439,2.05,black)+dust(99,0,0,539,418,lit,2.6);
      break;
    case 'sleep_aurora':
      back=night+fade(.84,path('M0 20Q105 210 296 75T540 56V111Q406 76 264 153T0 20Z',tint))+
        fade(.25,repeat(67,i=>rect(i*8,53+34*Math.sin(i/9),4,55+i*17%36,pale)))+
        fade(.72,summit(0,241,1,half))+mistwood(-5,299,21,1,wash)+
        path('M0 320Q232 250 540 348V420H0Z',ice)+
        path('M0 0H540V420L458 379Q399 130 267 24Q116 120 84 420H0Z',black)+
        line('M90 398Q115 135 268 24Q385 132 458 379',wash,4)+
        streetLamp(169,381,.5,glow)+haze(162,369,100,31);
      front=dust(53,112,71,309,247,lit,1.6);
      break;
    case 'breakpoint_lift':
      back=sky+moon(190,124,69)+summit(-63,207,1.23,half)+haze(210,186,170)+
        line('M-25 52L482 204M-25 58L482 210',shade,2)+
        at(146,103,1,rect(-4,0,8,58,black)+round(-64,45,128,104,21,shade)+round(-53,55,106,66,13,ice)+
          rect(-3,54,6,73,shade)+line('M-48 128H49',lit,2)+rect(-48,132,96,7,wash)+moon(-41,136,3)+moon(41,136,3)+light(40,136,24))+
        mistwood(-4,324,22,.94,shade)+path('M0 0H540V420H0ZM46 273V61Q46 34 73 34H467Q494 34 494 61V273Q494 299 463 299H78Q46 299 46 273Z',black,true)+
        beam('M197 34H254L113 298H57Z')+rect(0,302,540,118,floor)+rect(0,315,540,3,lit)+
        line('M375 32V127',shade,7)+ring(375,144,19,shade,7);
      front=dust(58,51,40,419,234,lit,2)+at(90,369,1,round(-80,-41,155,90,12,black)+round(-46,-60,88,14,6,half)+rect(-58,-41,11,90,half)+rect(34,-41,11,90,half));
      break;
    case 'diff_ice':
      back=night+light(202,170,226)+
        repeat(6,i=>at(9+i*94,328,.87+(i*17%11)/18,path('M-40 0V-136L-22-208L8-233L37-158L46 0Z',i%2?half:shade)+
          path('M-22-208L8-233L22-167L-5-81Z',ice)))+
        water(304)+light(190,306,164,60)+
        repeat(2,i=>at(126+i*63,344,1,path('M-24 4L-24-217L-9-251L16-240L23-213V4Z',shade)+path('M-24-217L-9-251L16-240L0-210Z',lit)+path('M0-210L16-240L23-213Z',pale)+
          round(-18,-225,36,217,5,ice)+repeat(22,j=>rect(-17,-214+j*9,34,2,j===11+i?lit:half))+
          fade(.46,path('M-18-215L0-209L-8-87L-18-47ZM2 -209L18-219V-114L5-48Z',lit))+rect(-16,-209,3,182,pale)+rect(-19,-124+i*9,38,6,lit)+light(0,-124+i*9,49)))+
        path('M0 359L133 338L540 324V420H0Z',floor)+line('M0 359L133 338L540 324',pale,3);
      front=repeat(6,i=>at(57+26*i,356,.48+(i*17%13)/20,path('M-20 0L-11-38L5-63L21-32L23 0Z',shade)+path('M-11-38L5-63L2-30L-14-6Z',ice),i*13-39))+path('M0 0H108L62 192L33 135L0 371ZM540 0H398L454 130L474 76L540 334Z',black)+dust(54,58,17,390,264,lit,2);
      break;
    case 'bisect_dome':
      back=night+light(224,166,146)+
        repeat(5,i=>ring(219,179,35+i*35,i%2?half:pale,1.4))+
        meridian(188,196,.94,pale)+
        line('M64 272L202 112L244 145L362 98M95 12L371 377',pale,1.3)+star(202,112,14)+star(244,145,7)+star(362,98,11)+
        oval(217,174,52,52,shade)+arc(217,174,55)+ring(218,175,253,black,93)+
        at(116,251,1,line('M-32 84L0 0L53 84',black,7)+at(0,0,1,rect(-68,-14,152,28,black)+rect(53,-22,28,44,shade)+rect(72,-22,5,44,lit),-29))+
        ledge+slats(345);
      front=path('M0 309H56V345H112V382H175V420H0Z',black);
      break;
    case 'coldboot_nursery':
      back=night+moon(200,152,85)+mistwood(0,278,21,1,half)+
        path('M0 0H540V332H0ZM39 325V40H496V325Z',black,true)+line('M267 27V332M0 99H540',shade,7)+
        rect(0,299,540,121,floor)+light(143,311,143,45)+
        at(141,172,1.15,fade(.42,round(-72,-89,144,213,71,ice))+line('M-71 115V-16A71 71 0 1 1 71-16V115M-58 73V7',lit,3)+
        line('M0 97Q-18 12 9-7',shade,5)+path('M-6 45Q-48 37-51 0Q-9 7-6 45Z',shade)+
        path('M-2 14Q10-32 51-35Q45 11-2 14Z',pale)+oval(0,105,63,16,shade)+round(-85,114,170,21,7,black)+star(19,-42,12));
      front=hedge(-120,426,1.3,black)+flip(hedge(-109,434,.76,black))+dust(51,33,36,451,202,lit,2);
      break;
    case 'timezone_inn':
      back=night+oval(158,153,252,192,ink('sunrise',[sunlit,ember],true))+
        fade(.44,summit(-52,211,1.04,wash))+fade(.71,town(-3,272,.98,shade,2))+
        path('M0 0H540V420H0ZM32 315V30H289V315ZM334 315V30H512V315Z',black,true)+
        fade(.76,ring(153,114,168,black,8)+ring(451,77,115,half,2))+
        path('M57 0L154 114L226 92L151 121Z',shade)+path('M407 26L451 78L401 113L454 79Z',wash)+
        star(153,116,11,sunlit)+star(452,78,7,lit)+
        line('M154 117L121 258',black,2)+line('M451 78L478 200',wash,1)+
        oval(121,260,11,15,shade)+oval(478,201,7,11,shade)+
        rect(0,315,540,105,floor)+fade(.41,path('M32 315H288L418 420H106Z',ember))+
        slats(316)+light(204,315,148,38)+specks(66,156,194,159);
      front=path('M0 323H54V351H98V386H162V420H0Z',black);
      break;
    case 'utf8_alley':{
      const lamp=motif(light(0,0,77)+round(-21,-39,42,76,17,pale)+oval(0,0,14,32,sunlit)+repeat(9,i=>rect(-20,i*7-29,40,1,wash))+rect(-12,-44,24,7,black)+rect(-12,34,24,7,black)+line('M0 39V59',pale,3));
      back=night+light(241,188,185)+fade(.75,highrise(-33,226,1,half))+
        path('M0 0H76V88L142 110V320L0 380ZM540 0H470V49L411 87V336L540 390Z',black)+
        windowGrid(6,155,4,4,26,29,pale)+windowGrid(429,131,4,5,29,27,pale)+
        path('M0 341L154 265H389L540 330V420H0Z',floor)+slats(294)+
        repeat(3,i=>at(267,69+i*37,1-i*.23,line('M-290-66Q0 50 290-58',black,2)+repeat(7,j=>at(73*j-219,14-(j-3)**2*2.76,.49,lamp))))+
        haze(258,298,144,25);
      front=at(54,23,2.38,lamp)+at(473,260,1.77,lamp)+rect(439,378,120,42,black)+rect(0,333,88,88,black);
      break;
    }
    case 'idb_oasis':
      back=night+arc(186,99,74)+haze(168,141,147)+
        fade(.75,citadel(235,234,.72,shade,lit)+town(0,235,.89,half,2))+
        path('M0 159Q188 297 542 203V420H0Z',half)+water(267)+
        path('M0 0H540V420H0ZM36 420V193Q36 78 222 17Q388 73 388 188V420Z',black,true)+
        line('M51 349V193Q51 85 222 31Q372 84 372 188V300',wash,2)+
        meridian(220,168,.48,lit)+ledge;
      front=bank(-42,442,1.2,black)+specks(92,100,217,111);
      break;
    case 'ping_tower':
      back=night+light(143,116,159)+
        fade(.59,highrise(-26,231,1,half))+highrise(34,276,.87,shade)+
        path('M66 304Q131 259 145 89Q152 236 234 299H194Q153 224 107 310Z',black)+
        rect(105,227,92,7,black)+rect(129,144,37,7,black)+rect(143,85,5,55,black)+star(145,86,14)+
        repeat(4,i=>ring(145,85,13+i*13,pale,.8))+line('M-22 51Q321 180 577 18',shade,3)+
        repeat(10,i=>at(21+i*58,72+i*12-i*i*1.8,1,moon(0,0,4)+haze(0,0,19)))+
        ledge+line('M0 246H539',black,6)+repeat(14,i=>rect(40*i,246,4,99,black));
      front=streetLamp(483,399,1.67,glow);
      break;
    case 'rubber_duck':
      back=sky+light(150,175,152)+fade(.4,town(-10,242,1,half,2))+
        path('M0 0H540V270H0ZM37 270V166A126 126 0 0 1 289 166V270ZM316 270V136A96 96 0 0 1 508 136V270Z',shade,true)+
        water(240)+oval(137,301,123,17,pale)+oval(137,300,112,14,half)+
        at(134,236,.94,path('M-100-43Q-67-15-22-26C-39-112 82-144 82-55L63-16Q123 76-13 65Q-106 61-100-43Z',ink('rubber',[sunlit,'rgb(255,170,49)','rgb(219,67,24)',shade],false,26))+
          oval(46,-70,7,9,black)+moon(44,-72,2)+path('M74-58Q104-43 119-53Q119-29 68-34Z','rgb(205,59,44)')+line('M74-58Q93-47 113-52M-16-75Q-7-95 14-97',lit,3)+
          path('M-74-2Q0 7 9 27Q-37 62-74-2Z',sunlit)+
          at(6,-105,1,rect(-32,-41,71,44,lit)+path('M-3-34H8V-24H18V-13H8V-4H-3V-13H-13V-24H-3Z','rgb(215,54,55)'),-12))+
        path('M540 269L224 330L155 420H540Z',floor)+line('M540 269L224 330L155 420',lit,3);
      front=repeat(7,i=>at(63+i*69,28+(i*109)%164,.5+i%4*.5,ring(0,0,12,pale,1)+moon(-5,-6,2)))+bloom(55,377,1.5,pale)+hedge(-25,442,.77,black);
      break;
    case 'cron_laundry':
      back=night+rect(0,71,540,262,shade)+
        repeat(2,i=>at(i?411:129,185,1,round(-126,-154,263,298,11,half)+rect(-122,-146,249,32,black)+
          ring(0,6,107,pale,5)+oval(0,6,97,97,black)+haze(0,9,99)+arc(0,6,81)+
          star(25,11,12)+specks(-44,-54,95,100)))+
        rect(0,336,540,84,floor)+light(122,342,113,33)+
        line('M0 7Q218 138 540 0',black,3)+at(66,38,.75,path('M-15 0H24V52L-9 87Q-49 86-39 60L-15 48Z',lit)+rect(-15,7,39,9,shade),8);
      front=round(-6,342,172,92,8,black)+repeat(10,i=>rect(4+i*16,355,7,54,half));
      break;
    case 'pixel_marsh':{
      const reed=motif(line('M0 0Q22-118-17-213',black,3)+round(-21,-243,8,54,4,black));
      const fire=(a,b,s)=>at(a,b,s,fade(.67,light(0,0,7))+oval(0,0,1.35,1.35,sunlit));
      back=night+fade(.67,mistwood(-54,241,23,1,shade))+fade(.62,water(210))+haze(187,216,193,62)+
        path('M0 0H540V50Q368-16 237 75Q135 58 38 183L0 257Z',black)+
        repeat(11,i=>vine(i*53,i%3*24,.54+(i%4)*.21,black,shade))+
        fade(.68,repeat(32,i=>fire(41+(i*73+i*i*17)%456,68+(i*i*19+i*27)%229,.41+i%4*.14)))+
        path('M0 296Q211 392 540 276V420H0Z',black)+
        line('M0 296Q211 392 540 276',pale,2)+
        rect(134,145,4,209,black)+line('M135 150L176 145V196',black,3)+
        oval(176,213,56,60,ink('lamp',[sunlit,'rgb(255,186,72)'],true))+round(165,192,22,36,4,sunlit)+rect(161,191,30,6,shade)+rect(161,223,30,6,shade);
      front=repeat(6,i=>at(4+i*16,441,.55+i%3*.17,reed,i*7-23))+flip(bank(-84,440,.91,black))+
        repeat(14,i=>fire(33+i*91%477,133+i*61%253,.46+i%5*.13));
      break;
    }
    case 'last_commit':
      back=night+rect(0,31,540,277,black)+path('M24 48H479L511 288H24Z',ice)+
        path('M24 287V217L156 149L291 258L455 155L503 222L511 288Z',wash)+
        rect(24,239,476,46,pale)+path('M24 197L142 205L210 245L103 258L72 288H24Z',shade)+
        path('M74 209L86 126H108L119 209ZM82 126V105H112V126ZM74 105L97 82L120 105Z',black)+
        path('M92 114L481 65L493 158Z',lit)+light(97,114,79)+
        path('M0 321L540 284V420H0Z',shade)+fade(.78,path('M498 63L19 345L12 364L508 271Z',lit))+
        dust(117,38,113,362,223,lit,1.4);
      front=at(60,336,1.15,repeat(2,i=>at(i*54,-33,1,oval(0,0,29,29,black)+repeat(6,j=>at(0,0,1,oval(0,-18,6,6,half),60*j))))+
          rect(-23,-3,87,50,black)+rect(53,3,38,24,black)+line('M20 40L-7 114M20 40L68 119',black,7)+star(92,15,18))+
          rect(0,0,540,28,black)+repeat(14,i=>round(5+39*i,6,21,15,2,half));
      break;
  }
  return develop({defs:palette.defs,back,front},uid,[dye,x,y,.67,0]);
}
