import type { Emoji } from '../../types';
import { getBlobForRef, isBlobRef } from '../blobRef';
import { prepareReactions } from './prepareReactions';
import { drawReaction, reactions, exportSize } from './stickers';
import type { Project } from './runtime';

// One renderer per look in the export batch. Never substitute the character's
// current outfit for the one actually saved, or export editable project data.
export function createOriginalRenderer(signal: AbortSignal) {
  let lastKey = '',
    project: Project | undefined,
    draw: Awaited<ReturnType<typeof prepareReactions>> | undefined;
  return async (source: NonNullable<Emoji['chibiSource']>) => {
    if (source.version !== 1 || typeof source.projectRef !== 'string' || !isBlobRef(source.projectRef))
      return;
    const scene = reactions.find((s) => s.pose === source.pose);
    if (!scene) return;
    const key = source.projectRef + '|' + source.sully;
    signal.throwIfAborted();
    if (key !== lastKey || !project) {
      const blob = await getBlobForRef(source.projectRef);
      if (!blob || blob.type !== 'application/vnd.sully.chibi+json') return;
      const parsed = JSON.parse(await blob.text());
      if (!['01', '02'].includes(parsed?.figure?.body)) return;
      project = parsed as Project;
      lastKey = key;
      draw = undefined;
    }
    draw ??= await prepareReactions(project, source.sully, signal);
    return drawReaction(scene, draw, signal, exportSize);
  };
}
