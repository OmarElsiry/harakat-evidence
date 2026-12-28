import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { json, pack, root, sha } from '../lib/knolo.mjs'
import { maxBytes, reviewPassage, scan } from '../lib/review.mjs'

const cli = (input, ...args) => spawnSync(process.execPath, [join(root, 'bin/review.mjs'), ...args],
  { input, encoding: 'utf8', timeout: 60000 })
const spanText = (s, { start, end }) => Buffer.from(s).subarray(start, end).toString()

test('spans address untouched UTF-8, including BOM, CRLF, astral text and decomposed letters', () => {
  const asked = 'سَأَلَ'.normalize('NFD')
  const text = '\uFEFFعلم،\r\n🌊 «' + asked + '»… سَـاحِل!'
  const { occurrences, skipped } = scan(text, new Set(['علم', 'سأل', 'ساحل']))
  assert.deepEqual(skipped, { outsidePack: 0, unsupported: 0 })
  assert.deepEqual(occurrences.map(o => o.word), ['علم', asked, 'سَـاحِل'])
  assert.deepEqual(occurrences.map(o => o.key), ['علم', 'سأل', 'ساحل'])
  assert.deepEqual(occurrences[0].inputSpan, { start: 3, end: 9 })
  for (const o of occurrences) assert.equal(spanText(text, o.inputSpan), o.word)
})

test('never select a substring from an identifier, mixed script, hidden join or invalid marks', () => {
  const text = 'علم_٢ xعلم علم9 عل\u200cم عَِلْم علمٰ علمت العلم'
  assert.deepEqual(scan(text, new Set(['علم'])), {
    occurrences: [], skipped: { outsidePack: 2, unsupported: 6 }
  })
  assert.throws(() => scan('\ud83c', new Set()), /valid Unicode/)
})

test('UTF-8 size bound counts bytes and invalid input gives no partial CLI report', () => {
  const limit = 'س'.repeat(maxBytes / 2)
  assert.deepEqual(scan(limit, new Set()).skipped, { outsidePack: 0, unsupported: 1 })
  for (const bad of [limit + 'a', Buffer.from([0xc3, 0x28])]) {
    const p = cli(bad)
    assert.equal(p.status, 1)
    assert.match(p.stderr, /No review issued/)
    assert.equal(p.stdout, '')
  }
})

test('outside vocabulary never implies a successful retrieval', async () => {
  const r = await reviewPassage('A title. غياب')
  assert.deepEqual(r.skipped, { outsidePack: 1, unsupported: 0 })
  assert.deepEqual(r.items, [])
  assert.deepEqual(r.searches, [])
  assert.doesNotMatch(JSON.stringify(r), /غياب|A title/)
})

test('a real two-key review reuses each replay and distinguishes two kinds of ambiguity', () => {
  const original = '\uFEFFعلم، عِلْم. 🌊\r\nعِقْد ثم علم! عِلْمٌ local-only-phrase'
  const p = cli(original)
  assert.equal(p.status, 0, p.stderr)
  const r = JSON.parse(p.stdout)
  assert.equal(r.format, 'harakat-review-v1')
  assert.deepEqual(r.counts, { cite: 1, clarify: 3, absent: 1 })
  assert.deepEqual(r.skipped, { outsidePack: 1, unsupported: 0 })
  assert.deepEqual(r.pin, json(join(pack, 'pin.json')))
  assert.deepEqual(r.items.map(o => o.reason), [
    'several-readings', 'unique-in-pack', 'same-spelling', 'several-readings', 'marks'
  ])
  assert.deepEqual(r.items.map(o => spanText(original, o.inputSpan)), ['علم', 'عِلْم', 'عِقْد', 'علم', 'عِلْمٌ'])
  assert.deepEqual(r.searches.map(s => s.key), ['علم', 'عقد'])
  assert.deepEqual(r.items[1].ids, ['knowledge'])
  assert.deepEqual(r.items[2].ids, ['decade', 'necklace'])
  assert.deepEqual(r.items[4].ids, [])
  assert.doesNotMatch(p.stdout, /local-only-phrase/)
  for (const s of r.searches) {
    assert.equal(s.cite.bundleSha256, 'sha256-' + sha(readFileSync(join(root, s.receipt))))
    assert.equal(s.cite.pack.stateRoot, r.pin.stateRoot)
    const ids = new Set(s.cards.map(c => c.id))
    for (const o of r.items.filter(x => x.key === s.key)) {
      assert.ok(o.ids.every(id => ids.has(id)))
    }
  }
  const card = r.searches[0].cards.find(c => c.id === 'knowledge')
  assert.equal(card.evidence.start, 139)
  assert.notEqual(card.evidence.start, r.items[1].inputSpan.start)
})
