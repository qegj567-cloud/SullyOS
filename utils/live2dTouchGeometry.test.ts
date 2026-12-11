import { describe, expect, it, vi } from 'vitest';
import { buildLive2DTouchCatalog, buildLive2DTouchFrame, loadLive2DTouchNames, pickLive2DTouch, type Live2DTouchCatalog } from './live2dTouchGeometry';
import { clientToStagePoint, live2DLocalPoint, live2DTouchProjection } from './live2dTouchProjection';

function fixture() {
  const vertices = new Float32Array([0,0, 100,0, 0,100]);
  const coordinates = new Float32Array([0,1, 1,1, 0,0]);
  const ids = ['ArtFace', 'ArtHair', 'Mask'];
  const internal = {
    originalWidth: 100, originalHeight: 100, hitAreas: {}, getDrawableIDs: () => ids,
    getDrawableVertices: (i: number) => i === 2 ? new Float32Array([0,0, 25,0, 0,25]) : vertices,
    coreModel: {
      getPartCount: () => 2, getPartId: (i: number) => ({ getString: () => ({ s: 'P' + i }) }),
      getDrawableParentPartIndex: (i: number) => i < 2 ? i : -1,
      getDrawableRenderOrders: () => [0, 1, 2], getDrawableVertexIndices: () => [0,1,2],
      getDrawableVertexUvs: () => coordinates, getDrawableTextureIndex: (i: number) => i,
      getDrawableOpacity: () => 1, getDrawableDynamicFlagIsVisible: (i: number) => i !== 2,
      getDrawableMasks: (): number[][] => [[], [], []], getDrawableMaskCounts: () => [0,0,0],
      getDrawableInvertedMaskBit: () => false,
    },
  };
  const catalog: Live2DTouchCatalog = buildLive2DTouchCatalog(internal, new Map([['part:P1', '前发'], ['part:P0', '五官']]));
  const full = { width: 1, height: 1, alpha: Uint8Array.of(255) };
  const fringe = { width: 2, height: 1, alpha: Uint8Array.of(255, 0) };
  return { internal, catalog, atlases: [full, fringe, full] };
}

describe('Live2D 真实网格与手画热区', () => {
  it('延后使用 CDI 名与 VTS 标签，读取单项失败时仍保留可识别的 ID', async () => {
    vi.stubGlobal('fetch', vi.fn(async (url: string) => url === 'user' ? Response.json({
      UserData: [{ Target:'ArtMesh', Id:'ArtHair', Value:'fringe' }, { Target:'Parameter', Id:'X', Value:'unrelated' }],
    }) : new Response('missing', { status:404 })));
    try {
      const names = await loadLive2DTouchNames({ DisplayInfo:'missing', UserData:'user' });
      expect([...names]).toEqual([['drawable:ArtHair','fringe']]);
      const catalog = buildLive2DTouchCatalog(fixture().internal, names);
      expect(catalog.elements.find(e => e.id === 'part:P1')?.name).toBe('P1');
      expect(catalog.elements.find(e => e.id === 'drawable:ArtHair')?.name).toBe('fringe');
    } finally { vi.unstubAllGlobals(); }
  });
  it('同像素按前后顺序读透明度与父部件，网格边界框中的空三角不命中', () => {
    const { internal, catalog, atlases } = fixture();
    const frame = buildLive2DTouchFrame(internal, catalog, [], atlases);
    expect(catalog.elements.find(e => e.id === 'drawable:ArtHair')).toMatchObject({ parentName: '前发' });
    expect(pickLive2DTouch(frame, [], { x:.1, y:.2 })).toMatchObject({ part:'hair' });
    expect(pickLive2DTouch(frame, [], { x:.6, y:.2 })).toMatchObject({ part:'face' });
    expect(pickLive2DTouch(frame, [], { x:.8, y:.8 })).toBeNull();
  });
  it('优先使用绑定和人工圈选，但背景不触发人工圈选', () => {
    const { internal, catalog, atlases } = fixture();
    const frame = buildLive2DTouchFrame(internal, catalog, [{ elementId:'drawable:ArtHair', zone:'head', part:'head' }], atlases);
    expect(pickLive2DTouch(frame, [], { x:.1, y:.2 })).toMatchObject({ part:'head', elementId:'drawable:ArtHair' });
    const region = { id:'mine', zone:'hand', shape:'ellipse', x:.5,y:.5,width:1.8,height:1.8 } as const;
    expect(pickLive2DTouch(frame, [region], { x:.1, y:.2 })).toMatchObject({ zone:'hand', source:'live2d-custom-region' });
    expect(pickLive2DTouch(frame, [region], { x:.8, y:.8 })).toBeNull();
  });
  it('只在裁剪遮罩内读到前景，反向遮罩提供相反结果', () => {
    const { internal, catalog, atlases } = fixture();
    internal.coreModel.getDrawableMasks = () => [[], [2], []];
    internal.coreModel.getDrawableMaskCounts = () => [0,1,0];
    const point = (x:number) => pickLive2DTouch(buildLive2DTouchFrame(internal,catalog,[],atlases),[],{ x,y:.04 })?.part;
    expect(point(.1)).toBe('hair'); expect(point(.4)).toBe('face');
    internal.coreModel.getDrawableInvertedMaskBit = () => true;
    expect(point(.1)).toBe('face'); expect(point(.4)).toBe('hair');
  });
  it('手工分配的父部件优先于 AI 子网格，试点仍可单独修改前景网格', () => {
    const { internal, catalog, atlases } = fixture();
    const frame = buildLive2DTouchFrame(internal, catalog, [
      { elementId:'part:P1', zone:'head', part:'hair' },
      { elementId:'drawable:ArtHair', zone:'face', part:'face', source:'ai' },
    ], atlases);
    expect(pickLive2DTouch(frame, [], { x:.1, y:.2 })).toMatchObject({ part:'hair', elementId:'drawable:ArtHair' });
  });
  it('绘制与拾取使用同一个包含构图缩放、旋转、平移的模型变换', () => {
    type P = { x:number; y:number };
    const model = {
      internalModel: { originalWidth: 50, originalHeight: 100, localTransform: { apply: (p: P) => p } },
      toGlobal: (p:P) => ({ x: 400 - p.y * 3, y: 200 + p.x * 3 }),
      toModelPosition: (p:P) => ({ x:(p.y - 200) / 3, y:(400 - p.x) / 3 }),
    };
    const { a,b,c,d,x,y } = live2DTouchProjection(model);
    expect(live2DLocalPoint(model, x + a*.2 + c*.7, y + b*.2 + d*.7)).toEqual({ x:.2, y:.7 });
  });
  it('从竖屏顺时针旋转和非等比缩放还原试点、圈选两端，布局改变后读取新坐标', () => {
    const matrix = { a: 0, b: 2, c: -0.5, d: 0, e: 390, f: 24 };
    const stage = { getScreenCTM: () => matrix };
    expect(clientToStagePoint(stage, 360, 224)).toEqual({ x: 100, y: 60 });
    expect(clientToStagePoint(stage, 330, 324)).toEqual({ x: 150, y: 120 });
    Object.assign(matrix, { a: 1, b: 0, c: 0, d: 1, e: 38, f: 94 });
    expect(clientToStagePoint(stage, 138, 154)).toEqual({ x: 100, y: 60 });
    matrix.a = 0;
    expect(clientToStagePoint(stage, 0, 0)).toBeNull();
    expect(clientToStagePoint(null, 0, 0)).toBeNull();
  });
});
