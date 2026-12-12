/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect, beforeEach } from 'vitest';
import { assetPreloader, PNG_MOCKUP_URLS } from '../canvas/AssetPreloader';

describe('AssetPreloader — Single-Flight PNG Preloading & Progress Reporting', () => {
  beforeEach(() => {
    assetPreloader.resetPngPreloadStatus();
  });

  it('tracks PNG preload progress accurately and deduplicates concurrent preloadAllPngs calls', async () => {
    const initial = assetPreloader.getPreloadProgress();
    expect(initial.total).toBe(Object.keys(PNG_MOCKUP_URLS).length);
    expect(initial.loaded).toBe(0);
    expect(initial.ready).toBe(false);
    expect(assetPreloader.isAllPngsReady()).toBe(false);

    // Invoke preloadAllPngs concurrently; both calls share completion cleanly
    const p1 = assetPreloader.preloadAllPngs();
    const p2 = assetPreloader.preloadAllPngs();
    const [r1, r2] = await Promise.all([p1, p2]);

    expect(r1).toBe(true);
    expect(r2).toBe(true);

    const done = assetPreloader.getPreloadProgress();
    expect(done.loaded).toBe(done.total);
    expect(done.failed).toBe(0);
    expect(done.loading).toBe(0);
    expect(done.ready).toBe(true);
    expect(assetPreloader.isAllPngsReady()).toBe(true);
  });

  it('returns false for unknown atlas keys and registers code canvases / png images with fallback resolution', async () => {
    const unknownOk = await assetPreloader.preloadPng('nonexistent_atlas_key');
    expect(unknownOk).toBe(false);

    const mockCanvas = { width: 128, height: 128 } as unknown as HTMLCanvasElement;
    const mockImg = { width: 128, height: 128 } as unknown as HTMLImageElement;

    assetPreloader.registerCodeCanvas('main_tileset', mockCanvas);
    expect(assetPreloader.isCodeLoaded('main_tileset')).toBe(true);
    expect(assetPreloader.getAtlasSource('main_tileset', 'classic_code')).toBe(mockCanvas);

    // When PNG is not yet registered in cache, classic_png safely falls back to code canvas
    expect(assetPreloader.getAtlasSource('main_tileset', 'classic_png')).toBe(mockCanvas);

    // Once PNG image is registered, classic_png resolves the PNG image while classic_code keeps the code canvas
    assetPreloader.registerPngImage('main_tileset', mockImg);
    expect(assetPreloader.isPngLoaded('main_tileset')).toBe(true);
    expect(assetPreloader.getAtlasSource('main_tileset', 'classic_png')).toBe(mockImg);
    expect(assetPreloader.getAtlasSource('main_tileset', 'classic_code')).toBe(mockCanvas);
  });
});
