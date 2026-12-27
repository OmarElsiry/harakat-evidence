// This deliberately narrow alphabet keeps the matching rules inspectable.
// NFC preserves distinctions such as hamza and madda. Do not strip all marks.
const base = /^[\u0621-\u063a\u0641-\u064a]$/u
const mark = /^[\u064b-\u0652]$/u
const length = text => new TextEncoder().encode(text).length

export function analyse(input) {
  if (typeof input !== 'string' || !input.length || input.length > 128) {
    throw new Error('Expected one Arabic word, 1–128 UTF-16 units.')
  }
  const points = [...input.normalize('NFC')]
  const cells = []
  for (const [i, point] of points.entries()) {
    if (base.test(point)) {
      cells.push({ letter: point, marks: [] })
    } else if (point === 'ـ' && cells.length && base.test(points[i + 1])) {
      // An internal kashida can extend the preceding cluster on the page.
      continue
    } else if (mark.test(point) && cells.length) {
      const marks = cells.at(-1).marks
      if (marks.includes(point) || (point !== 'ّ' && marks.some(m => m !== 'ّ'))) {
        throw new Error('Repeated or conflicting marks on one letter.')
      }
      marks.push(point)
    } else {
      throw new Error('Use a single Arabic word with optional vowel marks.')
    }
  }
  return { key: cells.map(c => c.letter).join(''), cells }
}

export function phrase(key) {
  if (analyse(key).key !== key) throw new Error('Expected a bare lookup key.')
  // Quotes also keep a two-letter word such as أب in Knolo’s search plan.
  return '"مفتاح ' + key + '"'
}

export function parseCard(text) {
  const lines = text.split('\n')
  if (lines.length !== 4) throw new Error('Expected a four-line card.')
  const [header, lookup, example, translation] = lines
  const title = /^# ([a-z-]+) \| (.+)$/u.exec(header)
  const sample = /^([^|]+) \| ([^«»]*)«([^«»]+)»([^«»]*)$/u.exec(example)
  if (!title || !sample || !translation.trim()) throw new Error('Malformed card.')
  const [, id, gloss] = title
  const [, label, before, word, after] = sample
  const { key } = analyse(word)
  if (lookup !== 'مفتاح ' + key) throw new Error('Wrong lookup label for ' + id)
  return { id, gloss, key, label, before, word, after, translation }
}

export function readSource(text) {
  const cards = text.trim().replaceAll('\r\n', '\n').split(/\n\n(?=# )/u).map(parseCard)
  if (new Set(cards.map(c => c.id)).size !== cards.length) throw new Error('Duplicate card id.')
  return cards
}

export function parseChunk(hit) {
  if (hit.kind !== 'chunk' || hit.start !== 0 || hit.end !== length(hit.content)) {
    throw new Error('Expected the complete UTF-8 chunk.')
  }
  const header = /^source: ([^\n]+)\nlocator: (lines \d+-\d+)\n\n/u.exec(hit.content)
  if (!header) throw new Error('Missing source locator.')
  const card = parseCard(hit.content.slice(header[0].length))
  const start = length(hit.content.slice(0, hit.content.indexOf('«') + 1))
  return { ...card, evidence: {
    source: header[1], locator: header[2], objectId: hit.objectId,
    stateRoot: hit.stateRoot, imageId: hit.imageId, start, end: start + length(card.word)
  } }
}

export function fits(input, written) {
  const q = analyse(input)
  const w = analyse(written)
  return q.key === w.key && q.cells.every((c, i) =>
    c.marks.every(m => w.cells[i].marks.includes(m)))
}

export function contexts(card) {
  return [card.before, card.after].flatMap(s =>
    s.normalize('NFC').match(/[\u0621-\u063a\u0640-\u0652]+/gu) ?? [])
}

export function resolve(input, candidates, context = '') {
  const { key } = analyse(input)
  if (context !== '') analyse(context)
  const pool = candidates.filter(c => c.key === key)
  const selected = pool.filter(c => fits(input, c.word))
  const matches = selected.filter(c => !context || contexts(c).includes(context.normalize('NFC')))
    .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  const distinct = new Set(matches.map(c => c.word.normalize('NFC').replaceAll('ـ', '')))
  const status = !matches.length ? 'absent' : matches.length === 1 ? 'cite' : 'clarify'
  const reason = !pool.length ? 'key' : !selected.length ? 'marks' : !matches.length ? 'context'
    : matches.length === 1 ? 'unique-in-pack' : distinct.size === 1 ? 'same-spelling' : 'several-readings'
  return { input, context, key, status, reason, retrieved: pool.length, matches }
}

// Completeness is relative to the checked source, never an assumption about rank.
export function checkCoverage(key, cards, catalogue) {
  const expected = catalogue.filter(c => c.key === key)
  if (cards.length !== expected.length || new Set(cards.map(c => c.id)).size !== cards.length) {
    throw new Error('Incomplete or duplicate results. Refusing to choose.')
  }
  for (const c of cards) {
    const ref = expected.find(row => row.id === c.id)
    if (!ref || Object.keys(ref).some(k => k !== 'evidence' && ref[k] !== c[k])) {
      throw new Error('Retrieved content differs from the source.')
    }
  }
}
