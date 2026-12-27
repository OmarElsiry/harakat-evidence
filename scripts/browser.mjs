import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { json, pack, root } from '../lib/knolo.mjs'

const template = readFileSync(join(root, 'web/demo.template.html'), 'utf8')
const engine = readFileSync(join(root, 'lib/reading.mjs'), 'utf8')
const data = JSON.stringify(json(join(pack, 'replay.json'))).replaceAll('<', '\\u003c')
const source = JSON.stringify(readFileSync(join(root, 'source/readings.md'), 'utf8').replaceAll('\r\n', '\n'))
  .replaceAll('<', '\\u003c')
const html = template.replace('/* READING_ENGINE */', () => engine)
  .replace('/* REPLAY_DATA */', () => data)
  .replace('/* SOURCE_TEXT */', () => source)
const target = join(root, 'demo.html')
if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== html) throw new Error('Rebuild demo.html with npm run browser.')
} else {
  writeFileSync(target, html)
}
