import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const publicDir = path.join(root, 'public')
const bridgeDir = path.join(root, 'desktop', 'web-bridge')
const distDir = path.join(root, 'desktop', 'dist')

async function copyDir(src, dest) {
  await fs.mkdir(dest, { recursive: true })
  const entries = await fs.readdir(src, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    const from = path.join(src, entry.name)
    const to = path.join(dest, entry.name)
    if (entry.isDirectory()) {
      await copyDir(from, to)
    } else if (entry.isFile()) {
      await fs.copyFile(from, to)
    }
  }
}

async function main() {
  await fs.rm(distDir, { recursive: true, force: true })
  await copyDir(publicDir, distDir)
  await fs.copyFile(path.join(bridgeDir, 'desktop.css'), path.join(distDir, 'desktop.css'))
  await fs.copyFile(path.join(bridgeDir, 'desktop.js'), path.join(distDir, 'desktop.js'))

  const indexPath = path.join(distDir, 'index.html')
  let html = await fs.readFile(indexPath, 'utf8')

  // Remove browser fetch preloads since desktop.js routes JSON loads via Rust offline-capable cache.
  html = html.replace(/^[ \t]*<link rel="preload"[^>]*as="fetch"[^>]*>\r?\n/gm, '')

  // Inject desktop.css and synchronous desktop.js BEFORE defer app scripts so fetch() hook is active first.
  const injection = [
    '    <link rel="stylesheet" href="desktop.css" />',
    '    <script src="desktop.js"></script>',
  ].join('\n')

  if (!html.includes('href="desktop.css"')) {
    html = html.replace(
      '    <script defer src="planner.js"></script>',
      `${injection}\n    <script defer src="planner.js"></script>`,
    )
  }

  await fs.writeFile(indexPath, html, 'utf8')
  console.log('Prepared desktop frontend bundle in', distDir)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
