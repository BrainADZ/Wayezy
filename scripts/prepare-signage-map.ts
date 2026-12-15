import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import sharp from 'sharp';

/** Rasterize fixed architectural detail once while retaining the live directory SVG layer. */
export async function prepareSignageMap(page: Page, source: string, floor: 'ground' | 'first') {
  const css = await fs.readFile('apps/web/explorer/ground-directory.css', 'utf8');
  const backdropToken = '__SIGNAGE_BACKDROP__';
  const { overlay, width, height } = await page.evaluate(
    ({ source, floor, css, backdropToken }) => {
      const interactive =
        '[data-module-id], .directory-brand, .directory-amenity, [data-directory-origin-pin]';
      const svg = document.importNode(
        new DOMParser().parseFromString(source, 'image/svg+xml').documentElement,
        true,
      ) as unknown as SVGSVGElement;
      const bounds = svg.viewBox.baseVal;
      const scale = 1600 / Math.max(bounds.width, bounds.height);
      const width = Math.round(bounds.width * scale);
      const height = Math.round(bounds.height * scale);
      const layer = svg.cloneNode(true) as SVGSVGElement;
      const kept = new Set(layer.querySelectorAll(`${interactive}, defs`));
      const ancestors = new Set<Element>();
      for (const element of kept) {
        for (
          let parent = element.parentElement;
          parent && !ancestors.has(parent);
          parent = parent.parentElement
        )
          ancestors.add(parent);
      }
      const pending: Element[] = [layer];
      while (pending.length) {
        for (const child of [...pending.pop()!.children]) {
          if (kept.has(child)) continue;
          if (ancestors.has(child)) pending.push(child);
          else child.remove();
        }
      }
      const backdrop = document.createElementNS(svg.namespaceURI, 'image');
      backdrop.setAttribute('x', String(bounds.x));
      backdrop.setAttribute('y', String(bounds.y));
      backdrop.setAttribute('width', String(bounds.width));
      backdrop.setAttribute('height', String(bounds.height));
      backdrop.setAttribute('preserveAspectRatio', 'none');
      backdrop.setAttribute('pointer-events', 'none');
      backdrop.setAttribute('aria-hidden', 'true');
      backdrop.setAttribute('data-signage-backdrop', '');
      backdrop.setAttribute('href', backdropToken);
      layer.prepend(backdrop);

      svg.querySelectorAll(interactive).forEach((element) => element.remove());
      svg.setAttribute('width', String(width));
      svg.setAttribute('height', String(height));
      svg.setAttribute('preserveAspectRatio', 'none');
      const style = document.createElement('style');
      style.textContent = `${css}\nbody { margin: 0; } svg { display: block; }`;
      const canvas = document.createElement('div');
      canvas.id = 'signage-map-backdrop';
      canvas.className = `${floor}-floor-source`;
      canvas.style.width = `${width}px`;
      canvas.append(svg);
      document.body.replaceChildren(style, canvas);
      return { overlay: new XMLSerializer().serializeToString(layer), width, height };
    },
    { source, floor, css, backdropToken },
  );
  await page.setViewportSize({ width, height });
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  const png = await page.locator('#signage-map-backdrop').screenshot({ omitBackground: true });
  const webp = await sharp(png).webp({ quality: 82 }).toBuffer();
  const svg = overlay.replace(backdropToken, `data:image/webp;base64,${webp.toString('base64')}`);
  const sha256 = createHash('sha256').update(svg).digest('hex');
  const path = `/maps/${floor}-floor-signage.svg`;
  const brotli = brotliCompressSync(svg, { params: { [constants.BROTLI_PARAM_QUALITY]: 6 } });
  await Promise.all([
    fs.writeFile(`public${path}`, svg),
    fs.writeFile(`public${path}.br`, brotli),
    fs.writeFile(`public${path}.gz`, gzipSync(svg)),
  ]);
  console.log(
    `Prepared ${floor}-floor signage map: ${Math.round(brotli.length / 1024)} KB Brotli.`,
  );
  return `${path}?v=${sha256.slice(0, 12)}`;
}
