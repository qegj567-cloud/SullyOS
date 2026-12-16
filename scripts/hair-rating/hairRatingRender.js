import {loadStudioAssets} from '../../public/like520/vector-studio/vectorAssets.js';
import {artworkForNewDesigns} from '../../public/like520/vector-studio/studioArtworkV2.js';
import {hairShelfStyles,rearSections,wearSection} from '../../public/like520/vector-studio/hairSections.js';
import {newProject,svg} from '../../public/like520/vector-studio/geometry.js';
import {createPetScene} from '../../public/like520/vector-studio/petScene.js';

// Fixed crops keep the same face size across cards. Leave room above the
// normal 472-unit canvas for tall tufts, and below the chin for side locks.
const closeUp=[84,-34,300,268];
const fullBody=[50,-34,368,488];

export async function createRatingRenderer(){
  const [shapes,manifest,figures,,wardrobeHair]=await loadStudioAssets();
  // The editor can share this asset load. Add wardrobe hair to local copies
  // so opening both views never duplicates a style or changes a cached path.
  const source={...shapes},entries=new Map(manifest.map(item=>[item.id,item]));
  for(const [id,{name,shapes}] of Object.entries(wardrobeHair)){
    source[id]=shapes;
    entries.set(id,{id,name,categoryKey:id.split('_')[0]});
  }
  const {catalog,bodies}=artworkForNewDesigns(source,figures,newProject().artVersion);
  const items=[...entries.values()].filter(item=>Object.hasOwn(catalog,item.id));
  const sections=['fronthair','earhair',...Object.keys(rearSections)];
  const shelves=new Map(sections.map(section=>{
    // Existing ratings can show an older style, but buildPool never rolls it.
    const cards=hairShelfStyles(section,items,catalog,{includeRetired:true});
    return [section,new Map(cards.map(card=>[card.id,card]))];
  }));

  function projectFor(look,{color='#745048',lights=true,rearLight=true}={}){
    if(typeof color!=='string' || !/^#[0-9a-f]{6}$/i.test(color))throw Error('发色需要六位十六进制色值');
    const project=newProject();
    project.hairColor=color;
    project.hairHighlights=lights!==false;
    project.rearHairLight=rearLight!==false;
    // Start without the editor's starter haircut. The two rear slots each
    // hold two independently selected shelves, using ordinary source edits.
    project.selected.back1=project.selected.back2=null;
    for(const [section,styles] of shelves){
      const id=look[section],card=id?styles.get(id):null;
      if(id && !card)throw Error('未找到发型 '+section+' / '+id);
      if(rearSections[section])wearSection(project,catalog,section,card);
      else project.selected[section]=card?.id || null;
    }
    return project;
  }

  const serializer=new XMLSerializer();
  function render(look,options={}){
    const project=projectFor(look,options);
    const figureData={...figures,bodies,currentFigure:()=>project.figure,
      mainHairColor:()=>project.hairColor,currentEar:()=>project.earStyle};
    const crop=options.full?fullBody:closeUp;
    const root=svg('svg',{viewBox:crop.join(' '),width:crop[2],height:crop[3]});
    root.append(createPetScene({project,catalog,figureData}).scene());
    return serializer.serializeToString(root);
  }
  const styleName=(section,id)=>shelves.get(section)?.get(id)?.name;
  return {items,catalog,projectFor,render,styleName};
}
