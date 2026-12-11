import { afterEach, describe, expect, it, vi } from 'vitest';
import type { APIConfig, Live2DTouchElement } from '../types';
import { classifyLive2DTouchElements } from './live2dTouchClassifier';
import { safeFetchJson } from './safeApi';

vi.mock('./safeApi', async original => ({
  ...await original<typeof import('./safeApi')>(), safeFetchJson: vi.fn(),
}));
const character = { id: 'local-character', name: 'Name kept only in local logs' };
const api = { baseUrl: 'https://main.test/v1', apiKey: 'main', model: 'main-model' } as APIConfig;
const drawable = (id: string, name: string, parentName?: string): Live2DTouchElement => ({
  id: 'drawable:' + id, kind: 'drawable', name, parentName,
});
const reply = (matches: unknown[]) => ({ choices: [{ message: { content: JSON.stringify({ matches }) } }] });

afterEach(() => vi.resetAllMocks());

describe('Live2D named touch elements', () => {
  it('sends only evidenced labels and local indices through the auxiliary model, and validates returned assignments', async () => {
    const request = vi.mocked(safeFetchJson).mockResolvedValue(reply([
      { index: 1, part: 'hair', evidence: '前髪' },
      { index: 2, part: 'face', evidence: '眼睛' },
      { index: 3, part: 'waist', evidence: 'invented' },
      { index: 4, part: 'arm', evidence: 'forearm' },
      { index: 4, part: 'head', evidence: 'forearm' },
      { index: 5, part: 'hand', evidence: '手' },
      { index: 300, part: 'chest', evidence: '胸' },
    ]));
    const elements = [
      drawable('private-identifier', '前髪'), drawable('mesh-a', 'ArtMesh17', '眼睛'),
      drawable('mesh-b', 'ArtMesh18', 'Part4 / 眼睛 / 组 3'), drawable('ambiguous', 'rig_ctrl'), drawable('arm', 'forearm'),
      drawable('generic', 'ArtMesh117', '组 3 / Part4'), drawable('pointer', 'blobref:private-texture'),
    ];
    const result = await classifyLive2DTouchElements(elements, {
      ...api, emotionApi: { baseUrl: 'https://aux.test/v1', apiKey: 'aux', model: 'aux-model' },
    }, character);
    expect(result).toEqual([
      { elementId: 'drawable:private-identifier', zone: 'head', part: 'hair', source: 'ai' },
      { elementId: 'drawable:mesh-a', zone: 'face', part: 'face', source: 'ai' },
      { elementId: 'drawable:mesh-b', zone: 'face', part: 'face', source: 'ai' },
    ]);
    const [url, init, retries, timeout, meta] = request.mock.calls[0];
    expect(url).toBe('https://aux.test/v1/chat/completions');
    const payload = JSON.parse(String(init.body));
    expect(payload.model).toBe('aux-model');
    expect(JSON.parse(payload.messages[1].content)).toEqual([
      { index: 1, name: '前髪' }, { index: 2, parentName: '眼睛' },
      { index: 3, name: 'rig_ctrl' }, { index: 4, name: 'forearm' },
    ]);
    expect(String(init.body)).not.toContain(character.name);
    expect(meta).toMatchObject({ appId: 'call', charId: character.id });
    expect(retries).toBe(0);
    expect(timeout).toBeGreaterThan(0);
  });

  it('skips anonymous meshes without calling an API and stops on cancellation or unusable output', async () => {
    const request = vi.mocked(safeFetchJson);
    await expect(classifyLive2DTouchElements([drawable('a', 'ArtMesh012', 'Part1 / Part2'), drawable('b', 'Part4', '组 3 / Part4')], api, character)).resolves.toEqual([]);
    const abort = new AbortController();
    abort.abort();
    await expect(classifyLive2DTouchElements([drawable('a', '左手')], api, character, abort.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).not.toHaveBeenCalled();
    request.mockResolvedValue({ choices: [{ message: { content: '不是有效的 JSON' } }] });
    await expect(classifyLive2DTouchElements([drawable('a', '左手')], api, character)).rejects.toThrow('完整');
    expect(request.mock.calls[0][0]).toBe('https://main.test/v1/chat/completions');
  });

  it('passes cancellation through and never submits another batch after the dialog closes', async () => {
    const cancel = new AbortController();
    const request = vi.mocked(safeFetchJson).mockImplementation(async (_url, init) => {
      expect(init.signal).toBe(cancel.signal);
      cancel.abort();
      return reply([{ index: 1, part: 'hand', evidence: '手' }]);
    });
    const many = Array.from({ length: 90 }, (_, i) => drawable(String(i), '左手' + i));
    await expect(classifyLive2DTouchElements(many, api, character, cancel.signal)).rejects.toMatchObject({ name: 'AbortError' });
    expect(request).toHaveBeenCalledTimes(1);
  });
});
