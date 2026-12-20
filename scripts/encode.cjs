const [width, quality, path] = process.argv.slice(2)
require('sharp')(require('fs').readFileSync(0))
  .resize({ width: +width, withoutEnlargement: true })
  .webp({ quality: +quality })
  .toFile(path)
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
