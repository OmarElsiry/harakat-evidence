import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { analyse, checkCoverage, contexts, fits, parseCard, parseChunk, phrase, readSource, resolve } from '../lib/reading.mjs'
const text = readFileSync(new URL('../source/readings.md', import.meta.url), 'utf8')
const cards = readSource(text)
const ids = (q, ctx) => resolve(q, cards, ctx).matches.map(c => c.id)
const source = id => cards.find(c => c.id === id)

test('unmarked word has three readings, partial marks narrow by slot', () => {
  assert.deepEqual(ids('علم'), ['flag', 'knowledge', 'learned'])
  assert.deepEqual(ids('عَلم'), ['flag', 'learned'])
  assert.deepEqual(ids('عِلْم'), ['knowledge'])
  assert.deepEqual(ids('عَلمَ'), ['learned'])
  assert.deepEqual(ids('علَم'), ['flag'])
  assert.deepEqual(ids('عُلم'), [])
  assert.equal(resolve('عُلم', cards).reason, 'marks')
})

test('voice and noun collide at the same key', () => {
  assert.deepEqual(ids('كتب'), ['books', 'written', 'wrote'])
  assert.deepEqual(ids('كُتب'), ['books', 'written'])
  assert.deepEqual(ids('كُتِبَ'), ['written'])
  assert.deepEqual(ids('كَتَبَ'), ['wrote'])
  assert.deepEqual(ids('كُتُب'), ['books'])
})

test('even fully marked عِقْد needs context', () => {
  assert.equal(resolve('عِقْد', cards).reason, 'same-spelling')
  assert.deepEqual(ids('عِقْد', 'الزمن'), ['decade'])
  assert.deepEqual(ids('عِقْد', 'اللؤلؤ'), ['necklace'])
  assert.deepEqual(ids('عِقْد', 'من'), ['decade', 'necklace'])
  assert.deepEqual(ids('عِقْد', 'اللؤ'), [])
  assert.deepEqual(ids('عِقْد', 'الإيجار'), [])
  assert.deepEqual(ids('عِقْد', 'المعرض'), []) // label is not evidence
  assert.equal(resolve('عِقْد', cards, 'عِقْد').reason, 'context')
  assert.ok(contexts(source('knots')).includes('متباعدة'))
})

test('only the declared Arabic marks fold, shadda is a real constraint', () => {
  assert.deepEqual(ids('مُعلّم'), ['marked', 'teacher'])
  assert.deepEqual(ids('مُعَلِّم'), ['teacher'])
  assert.deepEqual(ids('مُعَلِّم'), ['teacher'])
  assert.deepEqual(ids('مُعَلَّم'), ['marked'])
  assert.equal(fits('معلّم', 'مَعْلَم'), false)
  assert.ok(fits('عِلْم', 'عِلْمٌ'))
  assert.equal(fits('عِلْمٌ', 'عِلْم'), false)
})

test('hamza, madda, maqsura and ta marbuta survive the lookup', () => {
  assert.deepEqual(ids('سَأَلَ'.normalize('NFD')), ['asked'])
  assert.deepEqual(ids('سال'), ['flowed'])
  assert.deepEqual(ids('آب'.normalize('NFD')), ['returned'])
  assert.deepEqual(ids('أب'.normalize('NFD')), ['father'])
  assert.deepEqual(ids('اب'), [])
  assert.equal(fits('على', 'علي'), false)
  assert.equal(fits('هبة', 'هبه'), false)
  assert.equal(phrase('أب'), '"مفتاح أب"')
  assert.throws(() => phrase('عِلْم'))
})

test('an internal tatweel is dropped for lookup only', () => {
  assert.deepEqual(ids('ساحل'), ['coast'])
  assert.equal(resolve('ساحل', cards).matches[0].word, 'سَـاحِل')
  assert.deepEqual(ids('عَـلَم'), ['flag'])
})

test('bad input cannot silently broaden the candidate set', () => {
  for (const q of [null, 42, {}, '', ' ', 'عَلَم آخر', 'علم!', '3', 'ع\u200dلم', 'عل\u202eم',
    'ـعلم', 'عـْلم', 'علمـ', 'عَِلم', 'عََلم', 'عّّلم', 'ِعلم', 'ع\u0670لم', 'ب'.repeat(129), '\ud800']) {
    assert.throws(() => analyse(q), /Arabic|mark/)
  }
  assert.throws(() => resolve('علم', cards, 'الكتاب آخر'))
})

test('order independence and a source outside the collection', () => {
  for (const q of ['كتب', 'عَلَم', 'عقد', 'معلم', 'غياب']) {
    assert.deepEqual(resolve(q, cards), resolve(q, cards.toReversed()))
  }
  assert.equal(resolve('غياب', cards).reason, 'key')
  assert.deepEqual(resolve('غياب', cards).matches, [])
})

test('all subsets of supplied marks retain their own source, and order is immaterial', () => {
  let tested = 0
  for (const c of cards) {
    const q = analyse(c.word)
    const count = q.cells.flatMap(cell => cell.marks).length
    for (let mask = 0; mask < 2 ** count; mask++) {
      let pos = 0
      const partial = q.cells.map(({ letter, marks }) =>
        letter + marks.filter(() => mask & (1 << pos++)).join('')).join('')
      assert.ok(ids(partial).includes(c.id), partial)
      assert.equal(analyse(partial).key, c.key)
      tested++
    }
  }
  assert.ok(tested > 100)
})

test('catalogue rejects omissions, duplicates and changed meanings', () => {
  const group = cards.filter(c => c.key === 'علم')
  checkCoverage('علم', group.toReversed(), cards)
  assert.throws(() => checkCoverage('علم', group.slice(0, 1), cards), /Incomplete/)
  assert.throws(() => checkCoverage('علم', [group[0], group[0], group[1]], cards), /duplicate/)
  assert.throws(() => checkCoverage('علم', [{ ...group[0], gloss: 'other' }, ...group.slice(1)], cards), /differs/)
  assert.throws(() => checkCoverage('علم', [source('books'), ...group.slice(1)], cards), /differs/)
})

test('corpus format is fail-closed', () => {
  const one = text.split('\n\n')[0]
  assert.equal(readSource(text.replaceAll('\n', '\r\n')).length, 18)
  assert.throws(() => readSource(one + '\n\n' + one), /Duplicate/)
  assert.throws(() => parseCard(one.replace('مفتاح علم', 'مفتاح قلم')), /lookup/)
  assert.throws(() => parseCard(one.replace('«', '')), /Malformed/)
  assert.throws(() => parseCard(one + '\nextra'), /four-line/)
})

test('byte offsets address untouched content after emoji and combining marks', () => {
  const content = 'source: source/readings.md\nlocator: lines 86-90\n\n' + text.trim().split('\n\n').at(-1)
  const bytes = Buffer.from(content)
  const hit = { content, kind: 'chunk', start: 0, end: bytes.length, objectId: 'demo' }
  const { word, evidence: { start, end } } = parseChunk(hit)
  assert.equal(bytes.subarray(start, end).toString(), word)
  assert.notEqual(content.indexOf(word), start)
  assert.equal(end - start, Buffer.byteLength('سَـاحِل'))
  assert.throws(() => parseChunk({ ...hit, end: hit.end - 1 }), /complete/)
  assert.throws(() => parseChunk({ ...hit, start: 1 }), /complete/)
})
