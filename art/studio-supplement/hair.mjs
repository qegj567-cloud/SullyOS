// Rebuild with pnpm exec node art/studio-supplement/hair.mjs --write, then scripts/vector-parts.mjs.
import {drawnProfile} from '../../public/like520/vector-studio/drawnEdge.js';
import fs from 'node:fs';
import {rings,sampleRings} from '../../public/like520/vector-studio/curves.js';

// Smooth the existing ribbon without changing the 14 handle positions,
// the garment key, its pivot or the saved shade key. Vertical guides in
// the source traced through colour islands are replaced by six folds.
const source='public/like520/vector-studio/figureShapes.json';
const raw=fs.readFileSync(source,'utf8');
const item=JSON.parse(raw).clothes.find(g=>g.id==='cloth-114');
const part=item.parts[0];
const edgeCommands=[
  'C201,32.35 215,35 225.6,40Q226.7,38.3 229,38.2Q233.475,37.9 237.95,38.2Q240.25,38.3 241.35,40C251.95,35 265.95,32.35 281.7,33.25Q291.8,33.25 293.25,34.75',
  'C297,38 292.8,51.7 291.8,58.6Q291.2,63.3 286.5,63',
  'C299.4,68.6 312.6,79 320.75,94.25',
  'Q322,97.6 318.75,96.1L306.75,91.25',
  'Q312.5,102 314.25,111.75',
  'Q314.45,114.5 312.3,112.1C298,94.8 285,88.2 273.35,83Q270,81.5 272,76',
  'C252.75,65.2 241.1,57.75 232.5,57.75',
  'C225.85,57.75 214.2,65.2 193.75,76.5',
  'Q196.95,81.5 193.6,83C181.95,88.2 168.95,94.8 154.65,112.1Q152.5,114.5 152.5,112',
  'Q154.45,102 160,91',
  'L148.2,96.1Q144.95,97.6 145.25,95.25',
  'C154.35,79 167.55,68.6 179.5,63.25',
  'Q175.75,63.3 175.15,58.6C174.15,51.7 170,42.8 171.75,37.75',
  'C172.85,34.2 176.2,33.25 185.25,33.25',
];
const edges=edgeCommands.map((command,i)=>{
  const [a,b]=[part.rings[0][i],part.rings[0][(i+1)%edgeCommands.length]];
  const edge=rings('M'+a+command+'Z')[0].slice(0,-1);
  if(edge.at(-1)[3].join(',')!==b.join(','))throw Error('Ribbon seam '+i);
  return edge.map(span=>span.map(p=>p.map(n=>+n.toFixed(3))));
});
part.curveEdges=edges;
part.edgeProfiles=edges.map(edge=>{
  const points=sampleRings('M'+edge[0][0]+edge.map(s=>'C'+s.slice(1).join(' ')).join('')+'Z')[0];
  const profile=drawnProfile(points.slice(0,-1));
  if(profile)profile.samples=profile.samples.map(p=>p.map(n=>+n.toFixed(5)));
  return profile;
});
const fold='M225.6,40C229,39.7 224.1,44.1 227.25,53C229.1,55.8 232.6,52.4 233.25,55C232.5,59.2 223,56.6 214,57.8C201,59.4 173.8,67 176.7,59.4C178,56 184,57.25 189,57C199,56.5 209,58.6 223,53.3Q222.6,51 223.1,48.6C211.3,52 199,53.9 188,50.7C200.6,51.25 214.25,49.1 220.8,46.8C210.5,42.2 206.2,45.7 201.5,40.4C210,39.2 218,40.8 224,44.6Q224.4,41 225.6,40Z';
const tie='M221,59C210,64.5 195,71.9 188.9,71.25Q183.4,70.75 177,67Q184.8,73 191.1,78.6Q176,85 159,104Q178,90 194,83L225,65L233,58.4Q226.5,57.6 221,59Z';
const tip='M142,96.8Q152.5,90 165,86.1L158.6,92Q149.5,96.5 142,96.8Z';
const reflect=path=>path.replace(/([\d.]+),/g,(_,x)=>+(466.95-x).toFixed(3)+',');
const shade=fold+tie+tip;
part.regions=[{key:'tone-1',name:'缎带暗褶',defaultColor:'#994356',curveD:shade+reflect(shade)}];

if(process.argv.includes('--write')){
  const start=raw.indexOf('{"id":"cloth-114",');
  const end=raw.indexOf('},{"id":"cloth-115",',start)+1;
  if(start<0 || end<=start || JSON.parse(raw.slice(start,end)).id!==item.id)throw Error('Ribbon entry not found');
  fs.writeFileSync(source,raw.slice(0,start)+JSON.stringify(item)+raw.slice(end));
}
