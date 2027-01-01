// Decorative stationery for the four editions. No signature, portraits or receipt data.
// Both 860 x 410 tickets are applied later by the local print dialog.
function posterArt(i) {
  seed=122601+i;
  const paper=['#132850','#233b5a','#ffe3b5','#ecfff2'][i];
  const trim=['#5470a4','#a34251','#ffbf7f','#9bfff3'][i];
  const headline=txt(500,142,'下一站，明年',72,paper,cn,7,'middle',700);
  const heading=txt(500,57,'SULLYOS   RAILWAY',18,paper,roman,5,'middle',600)+
      l('M287 50H359M641 50H713',trim,1.5)+fx(274,50,.8,trim)+fx(726,50,.8,trim)+
      dim(.23,at(0,2,txt(500,142,'下一站，明年',72,'#ffffff',cn,7,'middle',700)))+headline+
      at(452,215,script(0,0,'Thank you',71,trim)+l('M97 8Q189-4 242 4',trim,1.2),1,-5);
  const goodbye=[
    '钟慢了一分钟，刚好够我说声谢谢。',
    '靠窗的位置给你。一起看今年的初雪吧。',
    '远远就认出你了。看，我两只爪子都举起来了。',
    '第三只水母游过去的时候，记得许愿。'
  ][i];
  const col=[paper,paper,'#ffebcd',paper][i];
  const ending=txt(500,1176,goodbye,26,col,'STKaiti,KaiTi,serif',1.6,'middle')+
      at(500,1211,l('M-123 0H-38M38 0H123',trim,1.4)+fish(0,0,1,trim,i<2?'#fffdf5':night)+
        fx(-137,0,.8,trim)+fx(137,0,.8,trim));
  const base=b(0,0,1000,1250,'url(#post'+i+')');
  const scene=[watchPaper,snowPaper,lanternPaper,seaPaper][i]();
  const tint=dim(.35,b(0,0,1000,1250,'url(#noise)'));
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="1250" viewBox="0 0 1000 1250">'+
    '<defs>'+
      grad('post0',['#bdcfe9','#f3f5fd','#ede6f1','#d7ddf2','#ecf6ff','#c1cee7'],'d')+
      grad('post1',['#aacde1','#ffe4dc','#faece6','#b2c3d5','#f4dfdf','#faf1e5'])+
      grad('post2',['#22162a','#5a2d32','#89423b','#361e2a','#2a1622'])+
      grad('post3',['#047c8d','#0b6178','#0a435d','#042d47','#021932'])+
      grad('metal',['#8399c2','#f2faff','#94a3c5','#95b4da','#ffffff'],'d')+
      glow('postSun','#fff9e9')+glow('postBlue','#70fae9')+
      grad('postFog',['#ffece3','#f6e9e7','#e0d9df00'])+
    '</defs>'+base+scene+'<g style="mix-blend-mode:soft-light">'+tint+'</g>'+heading+ending+'</svg>';
}
function starField(n,col){
  return many(n,()=>{
    const x=r()*1000,y=r()*1250;
    const point=at(x,y,fx(0,0,.6+r()**3*1.6,col)+fx(11,-8,.34,col),1,r()*28-14);
    return (y>1120 || y<238) && x>172 && x<828 ? '' : point;
  });
}
function watchPaper(){
  const ink='#304f86', silver='url(#metal)';
  function dial(x,y,k,angle){
    return at(x,y,
      c(0,0,274,'#ffffff3a',silver,18)+c(0,0,259,'none',ink,1.6)+c(0,0,248,'none',white,4)+
      many(60,j=>at(0,0,b(-1,-243,j%5?1.6:4,j%5?12:24,ink),1,6*j))+
      many(12,j=>at(0,0,txt(0,-187,['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'][j],27,ink,serif,0,'middle'),1,j*30))+
      c(0,0,170,'none',ink,1)+c(0,0,164,'none',ink,1)+
      at(0,0,p('M-4 25L-5-175L0-230L5-175L4 25Z',ink),1,132)+
      at(0,0,p('M-5 21L-6-120L0-153L6-120L5 21Z',ink),1,217)+c(0,0,16,silver,ink,2),k,angle);
  }
  const trainLines=many(11,j=>l('M-30 '+(1204+j*8)+'C285 '+(1102+j*7)+' 74 '+(710+j*12)+' 1030 '+(414+j*12),white,2));
  return dim(.44,dial(-6,0,1,-12))+dim(.54,dial(1018,1171,.81,-4))+
      dim(.42,trainLines)+dim(.63,o(453,151,347,266,'url(#postSun)'))+
      dim(.75,many(5,j=>l('M'+(723+j*22)+' -6Q820 '+(234+j*10)+' 1014 '+(251+j*34),j%2?white:ink,j%2?2:1)))+
      at(875,138,fx(0,0,4,ink)+c(0,0,19,'none',ink,1)+c(0,0,35,'none',white,1.7)+fx(-52,34,1.3,ink)+fx(57,-6,.8,ink))+
      dim(.67,starField(42,white))+spray(0,0,1000,1250,424,white,1.4)+
      at(119,1121,fx(0,0,3.6,ink)+fx(28,28,1.3,ink)+fx(-39,-26,1.1,white));
}
function snowPaper(){
  return o(295,167,301,249,'url(#postSun)')+
      dim(.67,mountain(46,140,1.28,'#fff7f1','#8bacc6')+mountain(123,208,1.31,'#fffaf0','#94a8b5')+
         mountain(931,148,1.51,'#fff6e9','#8999ad')+mountain(727,213,1.6,'#ffece3','#99a3b9'))+
      l('M744-9L1013 81M744-5L1013 85','#46516b',1.8)+
      lift(876,116,.54,false)+
      p('M0 374Q176 478 430 518Q751 510 1000 391V650H0Z','url(#postFog)')+
      p('M-7 971Q153 1097 563 1144T1000 898V1250H-7Z','#d1d7e9')+
      pineLine(0,1183,19,12,1.33,'#6784a3','#fffcef')+pineLine(793,1187,20,13,1.55,'#567592','#fbf3f6')+
      p('M0 1140Q190 1115 419 1157Q734 1090 1000 1144V1250H0Z','#fff5ea')+
      fir(963,1174,2.6,'#3f5672','#fffdf2')+fir(890,1209,1.58,'#556f8e','#fffdf2')+
      fir(99,1197,2.04,'#516d8b','#fffdf2')+fir(27,1224,2.74,'#425a71','#fffdf2')+
      p('M0 1210Q124 1205 256 1246L0 1250ZM1000 1170Q914 1191 767 1250H1000Z','#e1e6eb')+
      spray(0,0,1000,1250,830,white,2.5)+starField(24,white);
}
function lanternPaper(){
  function lamp(x,y,k){
    return at(x,y,l('M0-220V-32','#efba72',1.5)+b(-4,-37,8,15,gold,2)+
      p('M-23 16L-17-17L0-28L17-17L23 16L0 25Z','#ffb975',gold,3)+
      p('M-10-15H10L12 15L0 21L-12 15Z','#fff1bd')+l('M-17-16H17M-23 16H23M0 25V32','#612836',2.4)+
      c(0,32,4,gold)+lights(0,0,79),k);
  }
  const line=at(0,43,l('M-10 0Q112 166 268-55M732-55Q895 171 1010 0','#f1c991',1.6)+
      many(18,j=>{const q=j/17,w=278*q-10,t=332*q*(1-q)-55*q*q;return lights(w,t,12)+lights(1000-w,t,13)}));
  const block=many(20,j=>{
      const h=32+r()*87;
      return at(51*j,1250-h,b(0,0,51,h,'#1e1322')+p('M-2 0L25-25L53 1Z','#231629')+
        many(8,v=>at(6+v%4*11,7+Math.floor(v/4)*19,r()>.29?b(0,0,6,12,'#fdab5e')+lights(3,5,15):'')));
  });
  return dim(.55,o(500,215,567,261,'url(#light)'))+
    dim(.44,spray(0,0,1000,1250,1102,'#efc180',1.42))+line+
    lamp(94,147,1.44)+lamp(191,75,.72)+lamp(904,128,1.52)+lamp(795,83,.64)+
    at(0,72,block)+b(0,1110,1000,140,'#2215217d')+
    lamp(84,1150,.8)+lamp(919,1148,.78)+
    dim(.8,starField(34,'#ffd39d'));
}
function seaPaper(){
  return dim(.82,o(499,-112,793,420,'url(#postBlue)'))+
    dim(.32,many(18,j=>at(80*j,0,p('M0 0H'+round(22+r()*94)+'L-209 720H-380Z','url(#shaft)'))))+
    dim(.53,many(94,()=>l('M'+round(r()*1030-60)+' '+round(r()*38)+'q27 8 61 0t68-1','#b2fff2',r()*1.9)))+
    dim(.67,spray(0,0,1000,1250,795,'#defaf3',1.18))+
    many(43,j=>bubble(j%2?935+r()*70:r()*80,r()*1250,2+r()**2*16))+
    jelly(112,123,1.19,-23)+jelly(901,102,.92,18)+jelly(818,179,.39,-9)+
    dim(.56,many(20,j=>fish(r()*1030,1242-r()*49,.19+r()*.36,'#71e3d6','#033951',-15)))+
    jelly(120,1145,.82,-13)+jelly(907,1156,.93,14)+
    fx(237,61,1,white)+fx(207,181,1.4,white)+fx(775,101,1.36,white)+starField(21,'#cffff3');
}
