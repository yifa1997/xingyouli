const fs = require('fs')
const names =
  'star clock-3 calendar-days arrow-right chevron-right chevron-left chevron-down list layout-grid swords sparkles gift layers-3 x calendar-plus external-link timer check circle-help calendar-range arrow-up-down bookmark refresh-cw ticket copy book-open search gem video layers flower-2 bell check-check'.split(
    ' ',
  )
const icons = names.map((n) => {
  const src = fs.readFileSync('node_modules/lucide-static/icons/' + n + '.svg', 'utf8')
  return (
    '<symbol id="' + n + '" viewBox="0 0 24 24">' + src.split(/<svg[^>]*>/)[1].replace('</svg>', '</symbol>')
  )
})
fs.writeFileSync('public/icons.svg', '<svg xmlns="http://www.w3.org/2000/svg">' + icons.join('') + '</svg>')
fs.copyFileSync('node_modules/lucide-static/LICENSE', 'public/LICENSE.txt')
