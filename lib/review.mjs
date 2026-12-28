import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkMount, json, makeConfig, pack, retrieve, root, sha, temporary, withServer } from './knolo.mjs'
import { analyse, readSource, resolve } from './reading.mjs'
import { queries, replay } from './receipts.mjs'

// A mixed identifier or a word with unsupported marks stays intact. Extracting
// only its Arabic substring could turn a fragment into an apparent exact hit.
const token = /[\p{L}\p{N}\p{M}\p{Pc}\p{Cf}]+/gu
const arabic = /\p{Script=Arabic}/u
export const maxBytes = 65536

export function scan(text, keys) {
  if (typeof text !== 'string' || !text.isWellFormed() || Buffer.byteLength(text) > maxBytes) {
    throw new Error('Expected valid Unicode text up to 64 KiB in UTF-8.')
  }
  const occurrences = []
  const skipped = { outsidePack: 0, unsupported: 0 }
  let char = 0, byte = 0
  // Preserve any UTF-8 BOM in offsets, but do not attach it to the first word.
  const bom = text.startsWith('\uFEFF') ? 1 : 0
  for (const hit of text.slice(bom).matchAll(token)) {
    const word = hit[0]
    if (!arabic.test(word)) continue
    let key
    try {
      key = analyse(word).key
    } catch {
      skipped.unsupported++
      continue
    }
    if (!keys.has(key)) {
      skipped.outsidePack++
      continue
    }
    const index = hit.index + bom
    const start = byte + Buffer.byteLength(text.slice(char, index))
    char = index + word.length
    byte = start + Buffer.byteLength(word)
    occurrences.push({ word, key, inputSpan: { start, end: byte } })
  }
  return { occurrences, skipped }
}

// Only a bare key from the public pack reaches the private, disposable mount.
// Replay one complete public receipt per distinct key, even for repeated words.
export async function reviewPassage(text) {
  const pin = json(join(pack, 'pin.json'))
  assert.equal(sha(readFileSync(join(pack, 'readings.v5'))), pin.sha256)
  const catalogue = readSource(readFileSync(join(root, 'source/readings.md'), 'utf8'))
  const keys = new Set(catalogue.map(c => c.key))
  const files = new Map(queries.filter(([name, , limit]) => name !== 'missing' && !limit)
    .map(([name, key]) => [key, name + '.json']))
  assert.deepEqual(keys, new Set(files.keys()), 'Receipt catalogue and source keys differ.')
  const { occurrences, skipped } = scan(text, keys)
  const searches = []
  const byKey = new Map()
  if (occurrences.length) {
    await temporary(async dir => {
      const config = makeConfig(dir, pack, pin)
      await withServer(dir, config, async call => {
        await checkMount(call, pin)
        for (const key of new Set(occurrences.map(o => o.key))) {
          const result = await retrieve(call, pin, key, catalogue)
          const file = files.get(key)
          const { cite } = replay(dir, pack, pin, join(pack, 'receipts', file), key, result)
          byKey.set(key, result.cards)
          searches.push({ key, receipt: 'pack/receipts/' + file, cite, cards: result.cards })
        }
      })
    })
  }
  const counts = { cite: 0, clarify: 0, absent: 0 }
  const items = occurrences.map(o => {
    const { status, reason, matches } = resolve(o.word, byKey.get(o.key))
    counts[status]++
    return { ...o, status, reason, ids: matches.map(c => c.id) }
  })
  return {
    format: 'harakat-review-v1', pin, counts, skipped, items, searches,
    scope: 'Only catalogue keys are reviewed. Input spans and sense choices are local. Receipts cover the pack searches.'
  }
}
