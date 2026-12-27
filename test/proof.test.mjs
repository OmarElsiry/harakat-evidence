import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { buildSource, checkMount, json, makeConfig, pack, retrieve, run, save, temporary, withServer } from '../lib/knolo.mjs'
import { replay } from '../lib/receipts.mjs'
import { checkCoverage, resolve } from '../lib/reading.mjs'

const pin = json(join(pack, 'pin.json'))
const image = join(pack, 'readings.v5')
const receipt = name => join(pack, 'receipts', name + '.json')

test('a valid one-hit query fails the host coverage rule', async () => {
  await temporary(async dir => {
    const { catalogue, bytesV5 } = buildSource(dir)
    assert.ok(bytesV5.equals(readFileSync(image)))
    const config = makeConfig(dir, pack, pin)
    await withServer(dir, config, async call => {
      await checkMount(call, pin)
      const full = await retrieve(call, pin, 'علم', catalogue)
      const short = run(dir, 'cli', 'receipt', 'verify', receipt('first-only'), '--pack', image)
      assert.equal(short.ok, true)
      assert.equal(json(receipt('first-only')).receipt.hitCount, 1)
      assert.equal(resolve('علم', full.cards).status, 'clarify')
      await assert.rejects(retrieve(call, pin, 'علم', catalogue, 1), /Incomplete/)
      assert.throws(() => checkCoverage('علم', [full.cards[0]], catalogue), /Incomplete/)
      assert.throws(() => replay(dir, pack, pin, receipt('first-only'), 'علم', full), /different search limit/)
      assert.throws(() => replay(dir, pack, pin, receipt('ktb'), 'علم', full), /different search phrase/)
    })
  })
})

test('a changed image is refused by the real CLI', async () => {
  await temporary(dir => {
    const bytes = readFileSync(image)
    bytes[bytes.length - 1] ^= 1
    const changed = join(dir, 'other.v5')
    writeFileSync(changed, bytes)
    assert.throws(() => run(dir, 'cli', 'receipt', 'verify', receipt('ilm'), '--pack', changed),
      e => e.status > 0 && /sha256|image|digest|pin/i.test(e.stderr))
  })
})

test('a changed result cannot be cited', async () => {
  await temporary(dir => {
    const bundle = json(receipt('ilm'))
    bundle.receipt.queryResult.hits.pop()
    const file = join(dir, 'changed.json')
    save(file, bundle)
    assert.throws(() => run(dir, 'cli', 'receipt', 'cite', file, '--pack', image),
      e => e.status > 0 && e.stdout.trim() === '')
  })
})
