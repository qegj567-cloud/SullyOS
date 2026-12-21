import type { Plugin } from 'vite';
import type { ResourcePack } from '../apps/room3d/resourcePacks';

export function createHomeResourceManifest(): ResourcePack[];
export function writeHomeResourceManifest(): void;
export function homeResourcePacksPlugin(): Plugin;
