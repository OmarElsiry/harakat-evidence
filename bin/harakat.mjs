#!/usr/bin/env node
import assert from 'node:assert/strict'
import { copyFileSync, constants, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checkMount, json, makeConfig, pack, retrieve, root, sha, temporary, withServer } from '../lib/knolo.mjs'
import { analyse, readSource, resolve } from '../lib/reading.mjs'
import { exportReceipt, replay } from '../lib/receipts.mjs'

async function main(args) {
  if (args[0] === '--help') {
    console.log('node bin/harakat.mjs [word] [--context ArabicWord] [--save new-receipt.json]')
    return
  }
  const target = args.at(-2) === '--save' ? args.splice(-2)[1] : undefined
  if (target === '') throw new Error('Choose a new receipt file.')
  if (args.length > 1 && (args.length !== 3 || args[1] !== '--context' || !args[2])) {
    throw new Error('Use --help for syntax.')
  }
  const [input = 'علم', , context = ''] = args
  const { key } = analyse(input)
  if (context) analyse(context)
  const pin = json(join(pack, 'pin.json'))
  assert.equal(sha(readFileSync(join(pack, 'readings.v5'))), pin.sha256)
  const catalogue = readSource(readFileSync(join(root, 'source/readings.md'), 'utf8'))
  await temporary(async dir => {
    const config = makeConfig(dir, pack, pin)
    const result = await withServer(dir, config, async call => {
      await checkMount(call, pin)
      return retrieve(call, pin, key, catalogue)
    })
    const file = join(dir, 'query.json')
    exportReceipt(dir, config, result.receipt.receiptId, file)
    const { verify, cite } = replay(dir, pack, pin, file, key, result)
    const decision = resolve(input, result.cards, context)
    if (target) copyFileSync(file, target, constants.COPYFILE_EXCL)
    console.log(JSON.stringify({
      ...decision, verifiedQuery: { verify, cite },
      scope: 'Receipt covers the candidate search. Selection and translations are local interpretations.'
    }, null, 2))
  })
}
main(process.argv.slice(2)).catch(error => {
  console.error('No decision issued.', error.message)
  process.exitCode = 1
})
