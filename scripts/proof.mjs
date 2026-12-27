import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { buildSource, checkMount, json, makeConfig, pack, retrieve, save, temporary, withServer } from '../lib/knolo.mjs'
import { exportReceipt, queries, replay } from '../lib/receipts.mjs'
import { checkCoverage } from '../lib/reading.mjs'

const [, , action, dest, ...extra] = process.argv
if (!['build', 'verify'].includes(action) || extra.length) {
  throw new Error('Expected build or verify and an optional directory.')
}
const folder = dest ? resolve(dest) : pack
const building = action === 'build' && !existsSync(folder)
if (action === 'build' && !building) console.log('Existing pack found. Rebuilding in isolation and comparing.')
await temporary(async dir => {
  const { pin, policy, bytesV5, catalogue } = buildSource(dir)
  const image = join(folder, 'readings.v5')
  const receipts = join(folder, 'receipts')
  const pinPath = join(folder, 'pin.json')
  const policyPath = join(folder, 'policy.json')
  const reportPath = join(folder, 'replay.json')
  if (building) {
    mkdirSync(folder)
    mkdirSync(receipts)
    writeFileSync(image, bytesV5)
    save(pinPath, pin)
    save(policyPath, policy)
  }
  assert.deepEqual(json(pinPath), pin)
  assert.deepEqual(json(policyPath), policy)
  assert.ok(bytesV5.equals(readFileSync(image)), 'Source rebuild differs from the checked image.')
  console.log('Rebuilt image matches', pin)
  const config = makeConfig(dir, folder, pin)
  const report = {}
  await withServer(dir, config, async call => {
    await checkMount(call, pin)
    const allIds = new Set()
    for (const [name, key, limit] of queries) {
      const first = name === 'first-only'
      // Generate a genuine, valid but truncated control with the real MCP server.
      let search
      if (first) {
        const candidate = await call('knolo_search', { query: '"مفتاح علم"', imageIds: ['readings'], limit })
        const firstId = candidate.hits[0].objectId
        const firstCard = report.ilm.cards.find(c => c.evidence.objectId === firstId)
        assert.ok(firstCard)
        search = await retrieve(call, pin, key, [firstCard], limit)
        assert.throws(() => checkCoverage(key, search.cards, catalogue), /Incomplete/)
      } else {
        search = await retrieve(call, pin, key, catalogue)
        for (const card of search.cards) allIds.add(card.id)
      }
      const file = join(receipts, name + '.json')
      if (building) exportReceipt(dir, config, search.receipt.receiptId, file)
      const { verify, cite } = replay(dir, folder, pin, file, key, search, limit)
      report[name] = { key, limit: limit ?? 128, cards: search.cards, verify, cite }
      console.log(name, search.cards.length, 'hits', verify.integrity, verify.decision, first ? '(control rejected)' : '')
    }
    assert.equal(allIds.size, catalogue.length)
    await assert.rejects(call('knolo_get', { ...report.ilm.cards[0].evidence,
      stateRoot: 'sha256-' + '0'.repeat(64) }), /STATE_ROOT_MISMATCH/)
  })
  if (building) save(reportPath, report)
  assert.deepEqual(json(reportPath), report, 'Replay output differs from the published record.')
  console.log('All cards match, including exact UTF-8 range reads. Stale root refused.')
})
