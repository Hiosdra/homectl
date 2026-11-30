// Renders assets/homectl.svg (the panel favicon) into assets/homectl.ico, the icon
// that scripts/build-release.ts embeds in the Windows executable. Run it again only
// after the logo changes and commit both files:
//   bun scripts/build-icon.ts
import { readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { chromium } from "@playwright/test";

const root = resolve(import.meta.dir, "..");
const svg = await readFile(join(root, "assets", "homectl.svg"), "utf8");
const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];

const browser = await chromium.launch();
const images: Buffer[] = [];
try {
  const page = await browser.newPage();
  for (const size of sizes) {
    await page.setViewportSize({ width: size, height: size });
    const body = svg.replace("<svg ", `<svg width="${size}" height="${size}" `);
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${body}</body></html>`,
    );
    images.push(await page.screenshot({ omitBackground: true }));
  }
} finally {
  await browser.close();
}

// ICO container with PNG entries (supported since Windows Vista).
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
sizes.forEach((size, i) => {
  const entry = 6 + 16 * i;
  const png = images[i] as Buffer;
  header.writeUInt8(size >= 256 ? 0 : size, entry);
  header.writeUInt8(size >= 256 ? 0 : size, entry + 1);
  header.writeUInt16LE(1, entry + 4); // colour planes
  header.writeUInt16LE(32, entry + 6); // bits per pixel
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += png.length;
});
await writeFile(
  join(root, "assets", "homectl.ico"),
  Buffer.concat([header, ...images]),
);
console.log(`Wrote assets/homectl.ico (${sizes.join(", ")} px)`);
