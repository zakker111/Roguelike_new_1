/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { PNG_MOCKUP_URLS } from '../canvas/AssetPreloader';
import { DEFAULT_TILESET_CONFIG } from '../canvas/types';

const ROOT = path.resolve(__dirname, '../..');

describe('GitHub Pages Deployment Compatibility', () => {
  it('configures relative base path in vite.config.ts and package.json', () => {
    const viteConfig = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteConfig).toMatch(/base:\s*['"]\.\/['"]/);

    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.scripts.build).toBe('vite build');
    expect(pkg.scripts['build:pages']).toContain('--base=./');
  });

  it('uses relative asset URLs in index.html for project subpath hosting', () => {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    expect(html).toContain('href="./favicon.svg"');
    expect(html).toContain('href="./icon-192.png"');
    expect(html).toContain('href="./apple-touch-icon.png"');
    expect(html).toContain('href="./manifest.json"');
    expect(html).toContain('content="./og-image.png"');

    // Ensure no accidental root-absolute public paths in index.html (excluding /src/main.tsx which Vite rewrites)
    const rootAbsolutePublicRefs = html.match(/(?:href|src|content)="\/(?!src\/)[^"]+"/g) || [];
    expect(rootAbsolutePublicRefs).toEqual([]);
  });

  it('provides .nojekyll, robots.txt, and loop-safe 404.html in public/', () => {
    const nojekyllPath = path.join(ROOT, 'public', '.nojekyll');
    expect(fs.existsSync(nojekyllPath)).toBe(true);

    const robotsPath = path.join(ROOT, 'public', 'robots.txt');
    expect(fs.existsSync(robotsPath)).toBe(true);

    const notFoundHtml = fs.readFileSync(path.join(ROOT, 'public', '404.html'), 'utf8');
    expect(notFoundHtml).toContain('manifest.json');
    expect(notFoundHtml).toContain('sessionStorage');
    expect(notFoundHtml).toContain('href="./"');
  });

  it('uses relative paths in public/manifest.json and includes all referenced icons', () => {
    const manifestPath = path.join(ROOT, 'public', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

    expect(manifest.id).toBe('./');
    expect(manifest.start_url).toBe('./');
    expect(manifest.scope).toBe('./');
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(3);

    for (const icon of manifest.icons) {
      expect(icon.src.startsWith('/')).toBe(false);
      const iconFile = path.join(ROOT, 'public', icon.src.replace(/^\.\//, ''));
      expect(fs.existsSync(iconFile), `Missing PWA icon in public/: ${icon.src}`).toBe(true);
    }

    expect(fs.existsSync(path.join(ROOT, 'public', 'apple-touch-icon.png'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'public', 'og-image.png'))).toBe(true);
  });

  it('ships every runtime tileset PNG referenced by AssetPreloader in public/tilesets/', () => {
    expect(DEFAULT_TILESET_CONFIG.imageSrc.startsWith('./')).toBe(true);

    for (const [key, url] of Object.entries(PNG_MOCKUP_URLS)) {
      expect(url.startsWith('./tilesets/'), `Tileset ${key} URL must be relative: ${url}`).toBe(true);
      const diskPath = path.join(ROOT, 'public', url.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath), `Missing tileset PNG on disk: ${diskPath}`).toBe(true);
    }
  });

  it('defines a valid GitHub Actions Pages workflow in .github/workflows/deploy.yml', () => {
    const workflowPath = path.join(ROOT, '.github', 'workflows', 'deploy.yml');
    expect(fs.existsSync(workflowPath)).toBe(true);

    const yml = fs.readFileSync(workflowPath, 'utf8');
    expect(yml).toContain('pages: write');
    expect(yml).toContain('id-token: write');
    expect(yml).toContain('actions/configure-pages@v5');
    expect(yml).toContain('actions/upload-pages-artifact@v3');
    expect(yml).toContain("path: './dist'");
    expect(yml).toContain('actions/deploy-pages@v4');
    expect(yml).toContain('npm run build');
  });
});
