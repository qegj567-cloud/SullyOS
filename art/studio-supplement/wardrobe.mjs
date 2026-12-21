// Hand-authored paths in the 2048 × 2328 body-01 template. The original
// centre is x=1012. A | delimits editable seams, including multi-span edges.
// Rebuild with pnpm exec node art/studio-supplement/wardrobe.mjs --write
// then pnpm exec node scripts/vector-parts.mjs.
import {readFileSync,writeFileSync} from 'node:fs';
import {rings,sampleRings} from '../../public/like520/vector-studio/curves.js';
import {drawnProfile} from '../../public/like520/vector-studio/drawnEdge.js';
import {christmasCoats} from './christmas-coats.mjs';
import {christmasPins} from './christmas-pins.mjs';
import {christmasThree} from './christmas-three.mjs';
import {christmasFour} from './christmas-four.mjs';

const white='#ffffff', milk='#f4f4f4', pink='#feeff7', rose='#bc739a', blush='#efdce6';
const paper='#fff0cf';
const mapPath=(d,map)=>d.replace(/(-?[\d.]+),(-?[\d.]+)/g,(_,x,y)=>map(+x,+y).join(','));
const local=(d,right,top)=>mapPath(d,(x,y)=>[+(233.475+(right?-1:1)*(x-1012)/4).toFixed(3),top===408?(y-top)/4:+((y-top)/4).toFixed(4)]);
const both=d=>d+mapPath(d,(x,y)=>[2024-x,y]);
const detail=(key,name,defaultColor,d,options)=>({key,name,defaultColor,d,...options});
const light={preserveLight:true};
const circle=(x,y,r)=>`M${x-r},${y}C${x-r},${y-r*1.33} ${x+r},${y-r*1.33} ${x+r},${y}C${x+r},${y+r*1.33} ${x-r},${y+r*1.33} ${x-r},${y}Z`;
const mirror=([x,y])=>[+(466.95-x).toFixed(3),y];
// The handles stay sparse. Cubics render the original edge, while the local
// profiles let the point editor reshape the very same folds and scallops.
function contour(path,right,top){
  const d=local(path,false,top);
  const spans=rings(d.replaceAll('|',''))[0];
  const edges=d.includes('|')?d.split('|').map(segment=>spans.splice(0,segment.match(/[CLQ]/g).length)):spans.map(s=>[s]);
  if(d.includes('|') && spans.length)throw Error('Close the last edge: '+path);
  if(right){
    edges.reverse();
    for(const edge of edges){
      edge.reverse();
      for(const span of edge)span.reverse().forEach((p,i)=>span[i]=mirror(p));
    }
    edges.push(edges.shift());
  }
  const points=edges.map(e=>e[0][0]);
  if(points.length<4 || points.length>14)throw Error('Check seams: '+path);
  const samples=edges.map(e=>sampleRings('M'+e[0][0]+e.map(s=>'C'+s.slice(1).join(' ')).join('')+'Z')[0].slice(0,-1));
  const edgeProfiles=samples.map(pts=>{
    const profile=drawnProfile(pts);
    if(profile)profile.samples=profile.samples.map(p=>p.map(n=>+n.toFixed(5)));
    return profile;
  });
  const xs=samples.flat().map(p=>p[0]),ys=samples.flat().map(p=>p[1]);
  const bounds=[Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)].map(n=>+n.toFixed(3));
  const curveEdges=edges.map(e=>e.map(s=>s.map(p=>p.map(n=>+n.toFixed(3)))));
  return {rings:[points],bounds,curveEdges,edgeProfiles};
}

export const items=[];
function garment(id,name,slot,color,path,zones=[],options={},top=408){
  const {pair,shelf,sleepCap,headAttach,rightPanel,trouserLeg,backPanel,...props}=options;
  const parts=(pair?['left','right']:['whole']).map(key=>{
    const right=key==='right';
    const panel=right && rightPanel;
    const regions=(panel?.zones || zones).map(({d,...region})=>({
      ...region,curveD:local(d,right,top),
      ...(top===128 && ['buttons','studs'].includes(region.key)?{curveD02:local(shortTorsoButtons(d),right,top)}:{}),
    }));
    return {key,name:(pair?(right?'右':'左'):'')+name,color,...contour(panel?.path || path,right,top),
      ...(trouserLeg?{trouserLeg:right?'legR':'legL'}:{}),
      ...(slot==='sock'?{sockLeg:right?'legR':'legL'}:{}),
      ...(headAttach?{headAttach,anchor:'head'}:{fitAsUnit:true}),...props,...(regions.length?{regions}:{})};
  });
  // The lining moves with its coat, behind the body and the legs, even when worn alone.
  if(backPanel)parts.push({key:'lining',name:name+'后摆',color:backPanel.color,
    ...contour(backPanel.path,false,top),fitAsUnit:true,anchor:'torso',plane:'back',defaultLayer:20});
  const item={id:'cloth-'+id,name,slot,...(shelf?{shelf}:{}),...(sleepCap?{sleepCap}:{}),...(!headAttach?{bodyFamily:'studio'}:{}),parts};
  items.push(item);
  return item;
}
const outer={shelf:'outer',defaultLayer:100},pair={pair:true},head={headAttach:true};
const shadow=d=>detail('shadow','褶影',milk,d);
const ribbon=d=>detail('ribbon','缎带',rose,d);
const bow='M1012,1190C994,1191 973,1195 971,1188C968,1161 987,1161 1012,1180C1037,1161 1056,1161 1053,1188C1051,1195 1030,1191 1012,1190Z'+
  both('M979,1185Q977,1164 1005,1184Q989,1187 979,1185ZM1012,1190Q1000,1201 978,1236Q972,1241 971,1234Q991,1197 1007,1188Z');

// Independent blindfold, above the fringe and headwear.
garment(275,'夜幕眼罩','face','#292630',
  'M674,824Q674,797 1012,800Q1350,797 1350,824C1350,1017 1229,1122 1044,1031L980,1031C795,1122 674,1017 674,824Z',
  [],{...head,defaultLayer:190});

// 交襟、振袖、袴与羽织。细长的褶影在各自的衣片内裁切。
garment(276,'杏白交襟衣','coat',paper,
  'M945,1180L1012,1245L1079,1180Q1132,1204 1155,1251L1202,1634Q1012,1682 822,1634L869,1251Q892,1204 945,1180Z',
  [detail('lapel','白衬领',white,'M922,1186L945,1163L1012,1224L1079,1163L1102,1186L1012,1275Z',{raised:true}),
   detail('cross','交襟阴影','#dbae78','M1012,1257Q1067,1187 1096,1170L1100,1182Q930,1400 811,1482Q905,1397 1003,1267L918,1180Q949,1182 1012,1257ZM1138,1218Q987,1464 809,1613L808,1591Q970,1466 1138,1218Z')],{defaultLayer:66});
garment(277,'杏白振袖','sleeve',paper,
  'M888,1223Q802,1345 727,1459C695,1503 740,1775 801,1775Q851,1775 902,1531Q924,1320 888,1223Z',
  [detail('crease','袖褶','#edcd99','M743,1450Q752,1616 789,1695Q739,1634 743,1450Z')],{...pair,defaultLayer:65});
garment(278,'松墨袴裙','bottom','#294448',
  'M847,1459Q1012,1519 1177,1459|L1194,1576|Q1245,1788 1290,2020|Q1293,2032 1252,2042L1252,2050Q1194,2069 1134,2076|Q1155,2104 1012,2106|Q869,2104 890,2076|Q830,2069 772,2050L772,2042Q731,2032 734,2020|Q779,1788 830,1576|L847,1459Z',
  [detail('pleats','袴褶','#193337',both('M816,1758L792,2114L738,2114ZM909,1606L864,2130L831,2130ZM990,1834L982,2119L960,2119Z'))]);
garment(279,'青竹羽织外衫','coat','#5c9e8d',
  'M873,1229Q859,1321 876,1427|Q910,1805 929,1907|Q936,1939 850,1931Q771,1955 760,1948|L747,1895Q720,1899 715,1869|L658,1529Q651,1482 677,1456|L780,1349|Q834,1262 873,1229Z',
  [detail('fold','袖底阴影','#3b796d','M774,1320L805,1487L737,1357ZM810,1496Q842,1650 855,1952L833,1963Q832,1690 810,1496ZM716,1622L748,1902L718,1912Z')],
  {...pair,...outer});
garment(280,'羽织朱绳结','bow','#dc6550',
  'M895,1479L1012,1542L1129,1479L1129,1531L1065,1559Q1077,1563 1051,1595L1061,1623Q1050,1636 1029,1634L1012,1574L995,1634Q974,1636 963,1623L973,1595Q947,1563 959,1559L895,1531Z',
  [detail('knot','绳结褶影','#a94132',both('M962,1555L1007,1551L992,1579Z'))],{anchor:'torso',defaultLayer:92});

// 晚安睡衣 01. The two socks share edit handles, but the right cuff
// starts lower and has its own fold pattern. Both soles stay at foot height.
garment(281,'晚安堆堆袜','sock',white,
  'M846,1891Q904,1943 986,1939|Q991,1973 989,1994Q1000,2012 988,2032|L987,2126|Q978,2185 881,2152|L861,2088|Q826,2074 852,2059L833,2017Q827,2008 846,1999|Q841,1937 846,1891Z',
  [shadow('M832,1922Q916,1999 998,1970Q966,2008 932,2003Q878,1981 832,1922ZM993,1977Q978,2025 955,2049Q984,2043 993,1977ZM836,2032L961,2107Q863,2084 836,2069Z')],{...pair,ankleFit:[211,216.1,.88,.75],rightPanel:{
    path:'M871,2021Q936,2027 980,2002|Q994,2004 990,2056Q1018,2055 996,2084|L988,2129|Q960,2174 881,2158|L868,2129|Q855,2121 868,2110Q829,2063 849,2054|Q837,2017 871,2021Z',
    zones:[shadow('M852,2033Q905,2026 993,2026Q918,2037 852,2033ZM864,2046Q877,2096 943,2106Q887,2089 880,2054Q871,2037 864,2046ZM855,2100Q941,2138 985,2092Q964,2154 855,2114Z')],
  }});
garment(282,'云朵灯笼短裤','bottom',white,
  'M846,1460Q1012,1472 1178,1460|Q1196,1461 1180,1562|Q1224,1615 1178,1618|Q1224,1663 1168,1676Q1109,1708 1083,1680Q1036,1712 1012,1673|Q988,1712 941,1680Q915,1708 856,1676Q800,1663 846,1618|Q800,1615 844,1562|Q828,1461 846,1460Z',
  [shadow(both('M838,1509L1012,1519L1012,1524L838,1517ZM885,1526Q906,1518 898,1615L922,1699L893,1699L903,1625L846,1618L845,1611L878,1618Q870,1559 885,1526ZM940,1551Q982,1607 949,1618L962,1696L928,1704Z')),
    ribbon('M1012,1488Q967,1466 963,1485Q953,1529 1012,1501Q1071,1529 1061,1485Q1057,1466 1012,1488Z')]);
// ankleFit is [01 centre X, 02 centre X, width ratio, height ratio] for the left panel.
const softShoe={...pair,ankleFit:[213,217,.83,.86]};
const slipper='M861,2126Q862,2108 905,2111L980,2109Q1006,2109 996,2142C980,2226 873,2209 861,2126Z';
const fluff=detail('fluff','绒边',white,'M862,2129Q855,2103 885,2110Q898,2096 916,2110Q935,2099 951,2109Q970,2096 982,2109C1004,2099 1014,2131 987,2134Q973,2146 951,2134Q936,2143 919,2134Q904,2146 889,2137Q865,2150 862,2129Z',{...light,raised:true});
garment(283,'蝴蝶结绒拖','shoe',pink,slipper,
  [fluff,detail('ribbon','缎带',rose,mapPath(bow,(x,y)=>[+(935+(x-1012)*.82).toFixed(1),+(2119+(y-1184)*.65).toFixed(1)]),{raised:true})],softShoe);
garment(284,'花边吊带衫','coat',white,
  'M948,1180L981,1261Q1012,1243 1043,1261L1076,1180|Q1167,1190 1130,1216Q1150,1233 1120,1256|L1134,1307L1129,1376|L1209,1557Q1211,1594 1127,1575|Q1063,1604 1012,1581Q961,1604 897,1575|Q813,1594 815,1557L895,1376|L890,1307L904,1256|Q874,1233 894,1216Q857,1190 948,1180Z',
  [shadow(both('M898,1189L932,1219L892,1209ZM883,1248L928,1230L914,1254ZM922,1284Q938,1253 954,1244Q939,1284 946,1347Q920,1344 922,1284ZM888,1360L914,1365L907,1396ZM960,1357L980,1363L976,1391ZM935,1413L919,1608L884,1618ZM995,1419L993,1602L961,1609Z')),
   detail('bow','胸前蝴蝶结',pink,'M1012,1277Q935,1249 944,1281Q949,1298 991,1290Q944,1345 965,1353L978,1359L1012,1295L1046,1359L1059,1353Q1080,1345 1033,1290Q1075,1298 1080,1281Q1089,1249 1012,1277Z')]);
garment(285,'莓糖系带开衫','coat',pink,
  'M858,1256Q900,1295 917,1507|L942,1754|Q868,1774 806,1798|Q773,1799 787,1698|L811,1407|Q790,1358 811,1333L858,1256Z',
  [detail('stitches','针织罗纹',blush,Array.from({length:7},(_,i)=>mapPath('M821,1330L857,1303Q865,1302 861,1311L825,1337Q815,1340 821,1330Z',(x,y)=>[x+i*8,y+i*64])).join('')),
   detail('bow','下摆蝴蝶结',rose,'M837,1670Q877,1665 909,1677Q895,1734 845,1687L846,1802Q816,1844 817,1802L823,1711L784,1805Q758,1809 767,1782L818,1694Q740,1753 749,1688Q752,1675 837,1670Z',{raised:true})],
  {...pair,...outer});
garment(286,'莓糖宽松袖','sleeve',pink,
  'M865,1264Q912,1301 879,1393|L790,1630|L755,1639L711,1697|Q702,1716 686,1706C635,1670 566,1583 584,1542|L640,1486Q657,1467 696,1474|Q711,1468 741,1460|Q789,1368 865,1264Z',
  [detail('crease','袖褶','#efe1e9','M692,1469Q712,1466 702,1519Q696,1519 692,1469ZM727,1452L785,1540L755,1468L790,1490Q806,1493 796,1478L746,1440Z'),
   detail('cuff','袖口罗纹',blush,'M604,1552L649,1516Q650,1529 609,1561ZM629,1590L679,1540Q649,1583 635,1599ZM657,1627Q683,1588 709,1583L663,1635ZM691,1668L735,1620Q729,1642 698,1676Z')],
  {...pair,...outer,defaultLayer:96});
garment(287,'蕾丝颈带','bow',white,
  'M969,1164Q1012,1171 1055,1164Q1066,1199 1035,1196L989,1196Q958,1199 969,1164Z',
  [detail('bow','细缎带',rose,bow,{raised:true})]);
garment(288,'心形蕾丝眼罩','face',white,
  'M1012,663Q1050,646 1089,666Q1135,661 1154,679|Q1217,657 1249,697Q1347,692 1378,735|C1397,760 1379,805 1356,821|Q1342,885 1278,899Q1234,945 1192,926|Q1151,955 1116,912Q1054,925 1043,880|Q1012,901 981,880|Q970,925 908,912Q873,955 832,926|Q790,945 746,899Q682,885 668,821|C645,805 627,760 646,735|Q677,692 775,697Q807,657 870,679|Q889,661 935,666Q974,646 1012,663Z',
  [shadow(both('M674,742Q682,700 705,769L669,775ZM660,790L720,777L677,809ZM765,702Q777,689 798,745L763,743ZM875,672Q884,674 906,734L866,723ZM981,680Q989,657 1009,733L966,732ZM702,865Q722,806 753,812L721,886ZM800,860L839,938Q785,932 800,860ZM887,898L940,824L915,921ZM953,861L985,811L985,888Z')),
   detail('mask','眼罩布面',pink,'M1012,706C1201,706 1344,710 1333,805C1325,897 1176,953 1045,849Q1012,827 979,849C848,953 699,897 691,805C680,710 823,706 1012,706Z'),
   detail('heart','心形刺绣',rose,'M1216,828C1174,778 1161,836 1205,881C1320,843 1242,776 1216,828ZM1216,842C1245,782 1290,847 1207,873C1171,826 1191,797 1216,842Z')],{...head,defaultLayer:184});

// 晚安睡衣 02. Draw the trousers as two panels so walking and leg
// edits don't drag both cuffs around one pivot.
garment(289,'晚安束脚裤','bottom',white,
  'M845,1460Q907,1466 1014,1466|L1014,1730|Q1002,1927 1005,1997|Q1000,2036 1009,2098Q996,2110 1009,2133|Q998,2144 850,2136|Q826,2129 844,2113Q813,2104 833,2070|Q849,2048 811,2038Q800,2022 828,2016|L840,1535Q820,1514 824,1490Q823,1463 845,1460Z',
  [shadow('M833,1995Q888,2004 944,2006Q960,2004 975,1992C1001,1985 965,2017 949,2020L883,2017Q984,2068 980,2086Q976,2110 943,2106L837,2095Q834,2082 851,2080L907,2084Q863,2049 845,2023Q834,2012 856,2010Q834,2009 833,1995Z'),
    ribbon('M1012,1497C964,1474 932,1484 941,1502Q954,1513 1007,1502Q980,1543 985,1574Q992,1548 1013,1503ZM1005,1499Q945,1510 945,1497Q950,1480 1005,1499Z')],
  {...pair,trouserLeg:true,anchor:'lower'});
garment(290,'绒球软拖','shoe',pink,slipper,[fluff],softShoe);
const heart='M917,1466C866,1416 824,1472 899,1564C1008,1518 981,1407 917,1466ZM916,1484C971,1435 988,1496 903,1546C854,1478 869,1441 916,1484Z';
garment(291,'爱心口袋睡衫','coat',white,
  'M956,1180Q978,1229 1012,1220Q1046,1229 1068,1180|Q1120,1196 1144,1245|Q1172,1419 1228,1576|Q1246,1628 1135,1610|C1106,1624 1061,1697 1012,1618|C963,1697 918,1624 889,1610|Q778,1628 796,1576|Q852,1419 880,1245|Q904,1196 956,1180Z',
  [shadow(both(heart)),
   detail('placket','门襟','#efedf0','M983,1218L1041,1218L1041,1615L983,1615ZM992,1227L992,1607L1032,1607L1032,1227Z'),
   detail('buttons','圆扣',pink,[1296,1376,1456,1536].map(y=>circle(1012,y,20)).join(''))]);
garment(292,'花边睡衣袖','sleeve',white,
  'M905,1228Q935,1246 929,1324|L814,1565|Q771,1630 746,1571Q704,1585 703,1538|Q653,1491 711,1483|Q789,1373 870,1248Q888,1229 905,1228Z',
  [shadow('M714,1508Q709,1544 759,1492Q728,1494 714,1508ZM741,1554Q757,1586 784,1510Q767,1521 741,1554Z')],pair);
garment(293,'云朵翻领','collar',white,
  'M959,1168Q997,1212 1012,1214Q1027,1212 1065,1168|L1122,1187Q1141,1194 1119,1216|Q1141,1233 1106,1245L1085,1279|Q1067,1298 1012,1244Q957,1298 939,1279|L918,1245Q883,1233 905,1216|Q883,1194 902,1187L959,1168Z',
  [shadow(both('M917,1168L960,1225L939,1164ZM885,1201L951,1218L904,1222ZM903,1258L953,1230L933,1275Z'))]);
garment(294,'晚安小领结','bow',rose,
  'M1012,1243C952,1227 963,1262 992,1256|L972,1283Q968,1295 985,1293|L1012,1259|L1039,1293Q1056,1295 1052,1283|L1032,1256|C1061,1262 1072,1227 1012,1243Z',
  [detail('centre','结心','#a65a82',circle(1012,1251,8))]);
garment(295,'晚安绒球睡帽','headwear',pink,
  'M1091,528Q1164,508 1175,495|Q1163,438 1185,431L1393,394Q1517,370 1536,406|Q1556,469 1564,561|Q1605,579 1599,596L1580,787|L1545,783L1518,698|Q1449,680 1456,603|Q1414,667 1412,827|Q1232,692 1091,528Z',
  [detail('fold','帽褶','#e5cfdb','M1154,433L1225,566L1172,510ZM1456,500Q1441,578 1462,636L1412,554L1435,561L1419,528ZM1380,651L1421,698L1426,762ZM1493,707Q1533,613 1531,683L1544,770Z'),
   detail('brim','雪绒帽檐',white,'M1059,506C1074,475 1126,478 1129,510Q1133,539 1109,548Q1126,565 1161,578Q1210,586 1209,628Q1258,633 1273,679Q1331,691 1344,741Q1394,744 1417,790C1476,823 1422,900 1367,847Q1330,841 1310,799Q1262,794 1240,755Q1164,743 1169,682Q1116,693 1101,654Q1060,644 1055,609C965,590 1007,484 1059,506Z',{raised:true,...light}),
   detail('pom','绒球',white,'M1582,712C1659,672 1671,754 1630,789C1618,835 1529,866 1540,799C1485,773 1526,674 1582,712Z',{raised:true,...light})],{...head,sleepCap:true});

const set=(name,tag,clothes,details=[])=>({
  name,tag,collection:'atelier',clothes,
  ...(details.length?{combinations:[{source:'set-coat-details',members:details}]}:{}),
});
// Keep the red-strap shop item untouched. Round the heel and give the sole
// a little clearance under both feet in this preset only.
const geta=bends=>({color:'#513729',regions:{'tone-1':'#17223b'},
  edit:{width:106,height:115,outlineVersion:3,bends}});
const robe={coat:'cloth-276',sleeve:'cloth-277'};
const lace={coat:'cloth-284',bow:'cloth-287'};
const cardigan={coat:'cloth-285',sleeve:'cloth-286'};
const pajamas={coat:'cloth-291',sleeve:'cloth-292',collar:'cloth-293',bow:'cloth-294'};
export const looks=[
  {
    ...set('青竹羽织','festive',{...robe,coat:['cloth-276','cloth-279'],bottom:'cloth-278',bow:'cloth-280',shoe:'cloth-93'},['cloth-280']),
    colors:{'cloth-93':{parts:{
      left:geta([-28,0,0,-27,-9,-12,-3,-14,-19,2,null,null,null,null]),
      right:geta([null,null,null,null,null,2,-19,-14,-3,-12,-9,-27,0,0]),
    }}},
  },
  set('晚安睡衣 · 莓糖','home',{...lace,coat:['cloth-284','cloth-285'],sleeve:cardigan.sleeve,bottom:'cloth-282',sock:'cloth-281',shoe:'cloth-283',face:'cloth-288'},['cloth-287']),
  set('晚安睡衣 · 云朵','home',{...pajamas,bottom:'cloth-289',shoe:'cloth-290',headwear:'cloth-295'},['cloth-293','cloth-294']),
  ...[
    ['杏白交襟振袖','kasane','coat',robe],
    ['青竹系绳羽织','haori','outer',{coat:'cloth-279',bow:'cloth-280'}],
    ['花边吊带与颈带','lace','coat',lace],
    ['莓糖罗纹开衫','berry-knit','outer',cardigan],
    ['云朵翻领睡衫','sleep','coat',pajamas],
  ].map(([name,id,shelf,clothes])=>({name,source:'set-'+id,shelf,clothes})),
];

// The square drawing template has the same registration as 01 with 280 px trimmed off the top.
// Use true quarter-circle controls for buttons, bells and beads.
function round(x,y,r){
  const a=+(r*.55228475).toFixed(3);
  return `M${x-r},${y}C${x-r},${y-a} ${x-a},${y-r} ${x},${y-r}C${x+a},${y-r} ${x+r},${y-a} ${x+r},${y}C${x+r},${y+a} ${x+a},${y+r} ${x},${y+r}C${x-a},${y+r} ${x-r},${y+a} ${x-r},${y}Z`;
}
// On 02 the torso shrinks vertically. Narrow each round button around its
// own centre so the row follows the cloth without squashing the circles.
const studioDir=new URL('../../public/like520/vector-studio/',import.meta.url);
const shapesFile=new URL('figureShapes.json',studioDir);
const shapes=JSON.parse(readFileSync(shapesFile,'utf8'));
function torsoAspect(body){
  const [l,t,r,b]=shapes.bodies[body].find(part=>part.key==='torso').bounds;
  return (b-t)/(r-l);
}
function shortTorsoButtons(d){
  const scale=torsoAspect('02')/torsoAspect('01');
  return d.replace(/M[^Z]+Z/g,path=>{
    const xs=[...path.matchAll(/(-?[\d.]+),/g)].map(m=>Number(m[1]));
    const center=(Math.min(...xs)+Math.max(...xs))/2;
    return mapPath(path,(x,y)=>[center+(x-center)*scale,y]);
  });
}
const winter={
  garment:(id,name,slot,color,path,zones,options)=>garment(id,name,slot,color,path,zones,options,128),
  circle:round,detail,both,pair,head,outer,light,set,
};
christmasPins(winter);
const holidayLooks=[...christmasCoats(winter),...christmasThree(winter),...christmasFour(winter)];
const sets=holidayLooks.filter(look=>look.collection),combos=holidayLooks.filter(look=>!look.collection);
// Preserve which pieces form a smaller set inside the complete look. A second
// click selects that set, and changing outerwear also swaps the matching pin.
for(const look of sets){
  const available=new Set(Object.values(look.clothes).flat()),groups=[];
  for(const combo of combos){
    const members=Object.values(combo.clothes).flat();
    if(!members.every(id=>available.has(id)))continue;
    groups.push({source:combo.source,members,outfit:true});
    for(const id of members)available.delete(id);
  }
  for(const group of look.combinations || []){
    const members=group.members.filter(id=>available.has(id));
    if(members.length)groups.push({...group,members});
  }
  look.combinations=groups;
}
looks.unshift(...sets,...combos);

if(process.argv.includes('--write')){
  const wardrobe=new URL('wardrobeLooks.json',studioDir);
  shapes.clothes=shapes.clothes.filter(g=>!items.some(item=>item.id===g.id)).concat(items);
  writeFileSync(shapesFile,JSON.stringify(shapes));
  const previous=readFileSync(wardrobe,'utf8').replaceAll('\r\n','\n');
  const rows=looks.map(look=>'  '+JSON.stringify(look)+',\n').join('');
  // Leave other illustrators' multi-line presets and their ordering untouched.
  const remaining=previous.split('\n').filter(line=>!looks.some(({name})=>line.startsWith('  {"name":"'+name+'",')));
  remaining.splice(1,0,rows.trimEnd());
  writeFileSync(wardrobe,remaining.join('\n'));
}
