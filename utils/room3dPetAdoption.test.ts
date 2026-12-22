// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { Group, Scene } from 'three';
import catalog from '../public/room3d/catalog.json';
import { createHome, type HomeAsset } from '../apps/room3d/model.js';
// @ts-expect-error Runtime JS module.
import { mountPetSystem } from '../apps/room3d/petSystem.js';

vi.mock('../apps/room3d/petPortraits.js', () => ({
  createPetPortraits: () => ({ get: () => '', dispose: () => {} }),
}));

function openAdoption() {
  const state = createHome(catalog as HomeAsset[]);
  state.rooms[0].items = [];
  const host = document.createElement('div');
  document.body.append(host);
  const templates = new Map<string, Group>();
  const ensureAsset = vi.fn(async (id: string) => { templates.set(id, new Group()); });
  const system = mountPetSystem({
    host, scene: new Scene(), home: () => state, catalog, templates, ensureAsset,
    actors: () => [], contactBridge: {}, beforeOpen: vi.fn(), changed: vi.fn(),
    invalidate: vi.fn(), context: () => ({ paused: true }), onEvent: vi.fn(), getHour: () => 12,
  });
  system.open();
  const form = host.querySelector<HTMLFormElement>('form[data-pet-adopt]')!;
  form.querySelector<HTMLInputElement>('[value="pet_rabbit"]')!.checked = true;
  form.querySelector<HTMLInputElement>('[name="name"]')!.value = '团团';
  form.querySelector<HTMLInputElement>('[value="playful"]')!.checked = true;
  const submit = () => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  return { host, form, submit, system, ensureAsset, templates };
}

let panel: ReturnType<typeof openAdoption>;
afterEach(() => {
  panel.system.dispose();
  panel.host.remove();
});

it('loads only the selected pet, keeps the form on failure and accepts a single retry', async () => {
  panel = openAdoption();
  const { form, submit, system, ensureAsset } = panel;
  expect(ensureAsset).not.toHaveBeenCalled();
  ensureAsset.mockRejectedValueOnce(new Error('offline'));
  submit();
  await vi.waitFor(() => expect(form.querySelector('[role="alert"]')).toBeTruthy());
  expect(system.life.data.pets).toHaveLength(0);
  submit();
  submit();
  await vi.waitFor(() => expect(system.life.data.pets).toHaveLength(1));
  expect(ensureAsset.mock.calls).toEqual([['pet_rabbit'], ['pet_rabbit']]);
  const [pet] = system.life.data.pets;
  expect(pet).toMatchObject({ name: '团团', assetId: 'pet_rabbit', traits: ['playful'] });
  expect(system.getObject(pet.id)).toBeTruthy();
});

it('ignores a late model after the adoption form has been closed and reopened', async () => {
  panel = openAdoption();
  const { host, submit, system, ensureAsset } = panel;
  submit();
  host.querySelector<HTMLButtonElement>('[data-pet-action="close"]')!.click();
  system.open();
  await ensureAsset.mock.results[0].value;
  expect(system.life.data.pets).toHaveLength(0);
});

it('can adopt a cached pet without a network request', () => {
  panel = openAdoption();
  const { submit, system, ensureAsset, templates } = panel;
  templates.set('pet_rabbit', new Group());
  submit();
  expect(ensureAsset).not.toHaveBeenCalled();
  expect(system.life.data.pets).toHaveLength(1);
});
