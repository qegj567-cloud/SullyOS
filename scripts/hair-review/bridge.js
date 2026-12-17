// Appended to the standalone studio module in memory by server.mjs.
// Keep the private editor state here. No hooks are shipped to production.
import {mountHairReview, preferences} from '/review.js';
import {isolatePetIds} from './petRuntime.js';

if (catalog) {
  const baseProject = structuredClone(project);
  const reviewProject = row => {
    const model = structuredClone(baseProject);
    for (const [key,id] of Object.entries(row.after)) if (key !== 'name') model.selected[key] = id;
    Object.assign(model.edits, structuredClone(row.edits));
    for (const key of preferences) {
      if (Object.hasOwn(row.preview, key)) model[key] = structuredClone(row.preview[key]);
    }
    return model;
  };
  let closeUp = true;
  // Keep zoom and native hit testing in the same coordinates. The editor
  // resets its camera after a tab change so restore the chosen frame then.
  const originalFrame = baseFrame;
  baseFrame = function() {
    return closeUp && scope === 'all' ? [64, -38, 344, 322] : originalFrame();
  };
  const oldRefresh = updateDrawer;
  updateDrawer = function() {
    oldRefresh();
    for (const b of document.querySelectorAll('#review-tools button')) {
      b.setAttribute('aria-pressed',String(b.dataset.panel === drawer));
    }
  };
  const perLookHistory = new Map();
  let currentIndex;
  function selectLook(index,row,original) {
    if (currentIndex !== undefined) {
      perLookHistory.set(currentIndex, {past,future,revision,project});
    }
    currentIndex=index;
    const history=perLookHistory.get(index);
    project=history?.project ?? reviewProject(row);
    initial=reviewProject(original);
    past=history?.past ?? [];
    future=history?.future ?? [];
    revision=history?.revision ?? 0;
    gesture=null; drag=null; stopMulti(); contourMode=false;
    scope='all'; interactive=false; handlesVisible=false;
    changeCategory('fronthair'); syncHistory();
    $('drawerContent').scrollTop=0;
  }
  const preview=(row,large)=>{
    const p=reviewProject(row);
    const data={...figureData,currentFigure:()=>p.figure,mainHairColor:()=>p.hairColor};
    const root=svg('svg',{viewBox:large ? stage.getAttribute('viewBox') : '66 -39 340 340','aria-hidden':'true'});
    root.append(createPetScene({project:p,catalog,figureData:data}).scene());
    isolatePetIds(root);
    return root;
  };
  try {
    await mountHairReview({
      defaults:hairPresets, baseProject, selectLook, preview,
      model:()=>project, active:()=>category, choose:changeCategory,
      partName:id=>id ? hairName(items.find(i=>i.id===id) ?? {id, name:id,categoryKey:id.split('_')[0]}) : '无',
      zoom:value=>{closeUp=value; scope='all'; resetCamera(); renderStage();},
      openPanel:mode=>{openDrawer(mode); if(mode==='adjust'){handlesVisible=true;renderStage();}},
    });
  } catch(error) {
    console.error(error);
    $('review-status').textContent='工作台载入失败，请刷新重试';
  }
}
