#!/usr/bin/env node
import { maxBytes, reviewPassage } from '../lib/review.mjs'

async function main(args) {
  if (args.length === 1 && args[0] === '--help') {
    console.log('node bin/review.mjs < passage.txt\nReads UTF-8 from stdin (64 KiB maximum). Writes one JSON review.')
    return
  }
  if (args.length) throw new Error('Use --help for syntax.')
  const chunks = []
  let size = 0
  for await (const chunk of process.stdin) {
    size += chunk.length
    if (size > maxBytes) throw new Error('Input exceeds 64 KiB.')
    chunks.push(chunk)
  }
  const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks))
  console.log(JSON.stringify(await reviewPassage(text), null, 2))
}

main(process.argv.slice(2)).catch(error => {
  console.error('No review issued.', error.message)
  process.exitCode = 1
})
