import type { MinimaxRegion } from '../types';
import { fetchSpeechModelCatalog, readCatalogField, readSpeechModelEnum } from './speechModelCatalog';

export const MINIMAX_SPEECH_MODEL_IDS = [
  'speech-2.8-hd', 'speech-2.8-turbo',
  'speech-2.6-hd', 'speech-2.6-turbo',
  'speech-02-hd', 'speech-02-turbo',
  'speech-01-hd', 'speech-01-turbo',
] as const;

export function parseMiniMaxSpeechModels(document: unknown): string[] {
  const model = readCatalogField(document, 'components', 'schemas', 'T2aV2Req', 'properties', 'model');
  return readSpeechModelEnum('MiniMax', model, id => /^speech-\d+(?:\.\d+)*(?:-[a-z0-9]+)*$/.test(id));
}

export function fetchMiniMaxSpeechModels(
  region: MinimaxRegion = 'domestic', signal?: AbortSignal,
): Promise<string[]> {
  return fetchSpeechModelCatalog(
    region === 'overseas' ? 'minimaxOverseas' : 'minimaxDomestic', parseMiniMaxSpeechModels, signal,
  );
}
