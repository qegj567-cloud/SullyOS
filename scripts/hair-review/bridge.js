// Appended to the standalone studio module in memory by server.mjs.
// Keep the private editor state here. No hooks are shipped to production.
import {mountHairReview, preferences} from '/review.js';
import {isolatePetIds} from './petRuntime.js';
import {hairPresets, hairPresetEdits} from './hairPresets.js';

if (catalog) {
  // The art review toolbar owns its own per-look style switch. The studio
  // single-piece shelf must not also trigger a second whole-style stack.
  stackingHair=()=>false;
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
    // Undo can also remove the last active piece from an empty slot.
    if (!selection() && ['adjust','layers'].includes(drawer)) drawer='styles';
    oldRefresh();
    for (const b of document.querySelectorAll('#review-tools button')) {
      b.setAttribute('aria-pressed',String(b.dataset.panel === drawer));
      b.disabled = (b.dataset.panel === 'adjust' && multipleHairTargets()) ||
        (!selection() && ['adjust','layers'].includes(b.dataset.panel));
    }
  };
  // Each visible piece uses the studio's own extra-N slot. Inserting an
  // entire style in one gesture makes Undo remove all its pieces together.
  function stackStyle(source) {
    if (!selection()) { choose(source); return; }
    stopMulti();
    transaction(()=>{
      for (const shape of catalog[source]) {
        if (!shape.optional) piece = insertHair(source,shape.key);
      }
    });
    handlesVisible=true;
    refreshEditor();
    worePart();
  }
  function editLayer(key, action) {
    const id=selection(), slots=project.edits[id];
    if (!isExtra(key) || !slots?.[key] || !['adjust','toggle','remove','raise'].includes(action)) return;
    stopMulti();
    if (action==='adjust') {
      selectHair(key);
      openDrawer('adjust');
      return;
    }
    transaction(()=>{
      const layer=slots[key];
      if (action==='toggle') {
        writeEdit(id,key,'visible',layer.visible===false);
      } else {
        remember();
        if (action==='remove') {
          detach(slots,key);
          if (piece===key) piece=hairGroup;
        }
        // Extra layers paint in insertion order, after the base style.
        delete slots[key];
        if (action==='raise') slots[key]=layer;
      }
    });
    refreshEditor();
  }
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
      defaults:hairPresets, defaultEdits:hairPresets.map(preset=>hairPresetEdits(preset)),
      baseProject, selectLook, preview, stackStyle, editLayer,
      layerName:key=>hairLabel(selection(),key,shapeFor(selection(),key).kind),
      model:()=>project, active:()=>category, choose:changeCategory,
      partName:id=>id ? hairName(items.find(i=>i.id===id) ?? {id, name:id,categoryKey:id.split('_')[0]}) : '无',
      zoom:value=>{closeUp=value; scope='all'; resetCamera(); renderStage();},
      openPanel:mode=>{openDrawer(mode); if(mode==='adjust'){handlesVisible=true;renderStage();}},
    });
  } catch(error) {
    console.error(error);
    $('review-status').textContent=error.message || '工作台载入失败，请刷新重试';
  }
}
