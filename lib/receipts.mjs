import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { json, run, sha } from './knolo.mjs'
import { phrase } from './reading.mjs'

export const queries = [
  ['ilm', 'علم'], ['ktb', 'كتب'], ['aqd', 'عقد'], ['mualim', 'معلم'],
  ['asked', 'سأل'], ['flowed', 'سال'], ['returned', 'آب'], ['father', 'أب'],
  ['coast', 'ساحل'], ['missing', 'غياب'], ['first-only', 'علم', 1]
]

export function exportReceipt(dir, config, receiptId, file) {
  const out = run(dir, 'cli', 'receipt', 'export', receiptId, '--config', config, '--out', file, '--redact')
  assert.equal(out.ok, true)
  assert.equal(out.redactedCaller, true)
}

export function replay(dir, folder, pin, file, key, search, limit = 128) {
  const image = join(folder, 'readings.v5')
  const verify = run(dir, 'cli', 'receipt', 'verify', file, '--pack', image)
  assert.equal(verify.ok, true)
  assert.equal(verify.integrity, 'record-and-replay')
  assert.equal(verify.decision, 'allow')
  assert.equal(verify.principal, 'box:reader')
  assert.equal(verify.redactedCaller, true)
  assert.equal(verify.byteSha256, pin.sha256)
  assert.equal(verify.stateRoot, pin.stateRoot)
  const cite = run(dir, 'cli', 'receipt', 'cite', file, '--pack', image)
  assert.deepEqual(cite, {
    version: 'knolo-verified-answer-v1',
    bundleSha256: 'sha256-' + sha(readFileSync(file)),
    pack: { byteSha256: pin.sha256, stateRoot: pin.stateRoot }
  })
  // A different valid bundle can describe another search or a shorter result.
  const { receipt } = json(file)
  assert.equal(receipt.caller, undefined)
  assert.equal(receipt.receiptId, verify.receiptId)
  assert.equal(receipt.imageId, 'readings')
  assert.equal(receipt.query, phrase(key), 'Receipt has a different search phrase.')
  assert.equal(receipt.match, search.receipt.match)
  assert.equal(receipt.queryResult.plan.limit, limit, 'Receipt has a different search limit.')
  assert.equal(receipt.queryResult.planRoot, search.receipt.planRoot)
  assert.equal(receipt.queryResult.resultRoot, search.receipt.resultRoot)
  assert.equal(receipt.hitCount, search.cards.length)
  assert.deepEqual(receipt.authorization.deniedHits, [])
  assert.deepEqual(receipt.authorization.allowedHits.map(h => h.objectId), search.cards.map(c => c.evidence.objectId))
  return { verify, cite }
}
