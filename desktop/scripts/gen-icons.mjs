import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import sharp from 'sharp'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const iconsDir = path.join(root, 'desktop', 'src-tauri', 'icons')

// App icon: obsidian rounded backdrop with soft golden halo + 星游日历 emblem.
const appIconSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024">
  <defs>
    <radialGradient id="bg" cx="50%" cy="38%" r="72%">
      <stop offset="0%" stop-color="#1d2638" />
      <stop offset="65%" stop-color="#0f1420" />
      <stop offset="100%" stop-color="#090c14" />
    </radialGradient>
    <radialGradient id="halo" cx="50%" cy="50%" r="44%">
      <stop offset="0%" stop-color="#f6d497" stop-opacity="0.28" />
      <stop offset="100%" stop-color="#f6d497" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="gold" x1="15%" y1="10%" x2="85%" y2="90%">
      <stop offset="0%" stop-color="#fff0cc" />
      <stop offset="50%" stop-color="#f6d497" />
      <stop offset="100%" stop-color="#d7a85c" />
    </linearGradient>
    <linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f6d497" stop-opacity="0.42" />
      <stop offset="50%" stop-color="#ffffff" stop-opacity="0.08" />
      <stop offset="100%" stop-color="#83b7ff" stop-opacity="0.24" />
    </linearGradient>
  </defs>
  <rect x="44" y="44" width="936" height="936" rx="220" fill="url(#bg)" stroke="url(#rim)" stroke-width="14" />
  <circle cx="512" cy="512" r="410" fill="url(#halo)" />
  <g transform="translate(152 152) scale(15)">
    <g fill="url(#gold)">
      <path d="M23 1C21 17 16 21 2 24c15 2 19 6 21 23 3-16 7-20 22-23C30 21 26 17 23 1Zm0 15 6 8-6 8-6-8Z" fill-rule="evenodd" />
      <path d="m39 2 1.7 5.3L46 9l-5.3 1.7L39 16l-1.7-5.3L32 9l5.3-1.7ZM9 34l1.2 3.8L14 39l-3.8 1.2L9 44l-1.2-3.8L4 39l3.8-1.2Z" />
      <path fill="none" stroke="url(#gold)" stroke-width="1.9" stroke-linecap="round" d="M6 19Q9 8 19 7M40 28q-2 10-13 13M6 28l2 4m21-25 2 1" />
    </g>
  </g>
</svg>`

// macOS menu bar template icon (black shapes on transparent background; macOS tints automatically).
const trayTemplateSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
  <g fill="#000000">
    <path d="M24 3C22 17 17.5 21 4 24c13.5 2.5 18 6.5 20 21 2.5-14.5 6.5-18.5 20-21-13.5-3-17.5-7-20-21Zm0 13.5 5.2 7.5-5.2 7.5-5.2-7.5Z" fill-rule="evenodd" />
    <path d="m38.5 5.5 1.5 4.2 4.2 1.5-4.2 1.5-1.5 4.2-1.5-4.2-4.2-1.5 4.2-1.5ZM10 33l1.2 3.3 3.3 1.2-3.3 1.2L10 42l-1.2-3.3-3.3-1.2 3.3-1.2Z" />
  </g>
</svg>`

// Windows/Linux colored tray icon.
const trayColorSvg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">
  <rect x="2" y="2" width="60" height="60" rx="16" fill="#0d121d" stroke="#f6d497" stroke-opacity="0.55" stroke-width="2.5" />
  <g transform="translate(8 8) scale(1)">
    <g fill="#f6d497">
      <path d="M23 1C21 17 16 21 2 24c15 2 19 6 21 23 3-16 7-20 22-23C30 21 26 17 23 1Zm0 15 6 8-6 8-6-8Z" fill-rule="evenodd" />
      <path d="m39 2 1.7 5.3L46 9l-5.3 1.7L39 16l-1.7-5.3L32 9l5.3-1.7ZM9 34l1.2 3.8L14 39l-3.8 1.2L9 44l-1.2-3.8L4 39l3.8-1.2Z" />
    </g>
  </g>
</svg>`

function buildIco(entries) {
  const header = Buffer.alloc(6)
  header.writeUInt16LE(0, 0) // reserved
  header.writeUInt16LE(1, 2) // icon type
  header.writeUInt16LE(entries.length, 4)

  const dir = Buffer.alloc(16 * entries.length)
  let offset = 6 + dir.length
  entries.forEach(({ size, buffer }, i) => {
    const base = i * 16
    dir.writeUInt8(size >= 256 ? 0 : size, base + 0)
    dir.writeUInt8(size >= 256 ? 0 : size, base + 1)
    dir.writeUInt8(0, base + 2)
    dir.writeUInt8(0, base + 3)
    dir.writeUInt16LE(1, base + 4) // color planes
    dir.writeUInt16LE(32, base + 6) // bpp
    dir.writeUInt32LE(buffer.length, base + 8)
    dir.writeUInt32LE(offset, base + 12)
    offset += buffer.length
  })
  return Buffer.concat([header, dir, ...entries.map((e) => e.buffer)])
}

function buildIcns(chunks) {
  const parts = chunks.map(({ type, buffer }) => {
    const h = Buffer.alloc(8)
    h.write(type, 0, 4, 'ascii')
    h.writeUInt32BE(8 + buffer.length, 4)
    return Buffer.concat([h, buffer])
  })
  const total = 8 + parts.reduce((sum, p) => sum + p.length, 0)
  const fileHeader = Buffer.alloc(8)
  fileHeader.write('icns', 0, 4, 'ascii')
  fileHeader.writeUInt32BE(total, 4)
  return Buffer.concat([fileHeader, ...parts])
}

async function renderPng(svg, size) {
  return sharp(Buffer.from(svg)).resize(size, size).png({ compressionLevel: 9 }).toBuffer()
}

async function main() {
  await fs.mkdir(iconsDir, { recursive: true })

  const sizes = [16, 32, 48, 64, 128, 256, 512, 1024]
  const rendered = new Map()
  for (const size of sizes) {
    rendered.set(size, await renderPng(appIconSvg, size))
  }

  await Promise.all([
    fs.writeFile(path.join(iconsDir, '32x32.png'), rendered.get(32)),
    fs.writeFile(path.join(iconsDir, '128x128.png'), rendered.get(128)),
    fs.writeFile(path.join(iconsDir, '128x128@2x.png'), rendered.get(256)),
    fs.writeFile(path.join(iconsDir, 'icon.png'), rendered.get(512)),
    fs.writeFile(
      path.join(iconsDir, 'icon.ico'),
      buildIco([16, 32, 48, 64, 128, 256].map((size) => ({ size, buffer: rendered.get(size) }))),
    ),
    fs.writeFile(
      path.join(iconsDir, 'icon.icns'),
      buildIcns([
        { type: 'icp4', buffer: rendered.get(16) },
        { type: 'icp5', buffer: rendered.get(32) },
        { type: 'icp6', buffer: rendered.get(64) },
        { type: 'ic07', buffer: rendered.get(128) },
        { type: 'ic08', buffer: rendered.get(256) },
        { type: 'ic09', buffer: rendered.get(512) },
        { type: 'ic10', buffer: rendered.get(1024) },
      ]),
    ),
    fs.writeFile(path.join(iconsDir, 'tray-template.png'), await renderPng(trayTemplateSvg, 44)),
    fs.writeFile(path.join(iconsDir, 'tray-color.png'), await renderPng(trayColorSvg, 64)),
  ])

  console.log('Generated Tauri icons in', iconsDir)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
