import assert from 'node:assert/strict'
import { spawn, execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { checkCoverage, parseChunk, phrase, readSource } from './reading.mjs'

export const root = fileURLToPath(new URL('../', import.meta.url))
export const pack = join(root, 'pack')
export const sha = bytes => createHash('sha256').update(bytes).digest('hex')
export const json = path => JSON.parse(readFileSync(path, 'utf8'))
export const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n')
const binaries = {
  mcp: 'mcp/bin/knolo-mcp.mjs',
  box: 'box/bin/knolo-box.mjs',
  cli: 'cli/bin/knolo.mjs'
}
const binary = name => join(root, 'node_modules/@knolo', binaries[name])

export async function temporary(run) {
  const dir = mkdtempSync(join(tmpdir(), 'harakat-'))
  try {
    return await run(dir)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

function isolated(dir) {
  const env = { HOME: dir, USERPROFILE: dir, TMPDIR: dir, TEMP: dir, TMP: dir, LANG: 'C.UTF-8' }
  for (const k of ['SystemRoot', 'SYSTEMROOT', 'WINDIR']) {
    if (process.env[k]) env[k] = process.env[k]
  }
  return { cwd: dir, windowsHide: true, env, timeout: 60000 }
}

export function run(dir, tool, ...args) {
  const stdout = execFileSync(process.execPath, [binary(tool), ...args], {
    ...isolated(dir), encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']
  })
  return JSON.parse(stdout)
}

export function buildSource(dir) {
  const input = join(dir, 'source')
  const output = join(dir, 'build')
  const publish = join(dir, 'export')
  const config = join(dir, 'box.json')
  mkdirSync(input)
  // Never walk the checkout, private skills, home directory or chat histories.
  const bytes = readFileSync(join(root, 'source/readings.md'))
  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replaceAll('\r\n', '\n')
  const catalogue = readSource(text)
  writeFileSync(join(input, 'readings.md'), text)
  save(config, {
    output, grokHome: dir, agents: ['box'],
    scopes: {
      files: { roots: [input] }, skills: { roots: [] },
      memory: { roots: [] }, transcripts: { roots: [] }
    }
  })
  run(dir, 'box', 'build', '--config', config)
  const report = run(dir, 'box', 'export', '--config', config, '--out', publish,
    '--scope', 'files', '--license', 'Apache-2.0')
  assert.equal(report.ok, true)
  assert.deepEqual(report.findings, [])
  assert.deepEqual(report.overrides, [])
  assert.equal(report.images.length, 1)
  const { sha256, stateRoot, chunks } = report.images[0]
  assert.equal(chunks, catalogue.length)
  const bytesV5 = readFileSync(join(publish, 'files.v5'))
  assert.equal(sha(bytesV5), sha256)
  return { catalogue, bytesV5, pin: { sha256, stateRoot }, policy: json(join(output, 'policy.json')) }
}

export function makeConfig(dir, folder, pin) {
  const path = join(dir, 'mount.json')
  save(path, {
    agentId: 'harakat', auditDir: join(dir, 'audit'), maxHits: 128, maxExcerptBytes: 8192,
    mounts: [{
      id: 'readings', path: join(folder, 'readings.v5'), ...pin,
      policyPath: join(folder, 'policy.json'), principal: 'box:reader', agents: ['harakat']
    }]
  })
  return path
}

// Sequential requests keep one response outstanding. Wait for it before closing stdin.
export async function withServer(dir, config, fn) {
  const proc = spawn(process.execPath, [binary('mcp'), '--config', config], {
    ...isolated(dir), stdio: ['pipe', 'pipe', 'pipe']
  })
  const done = new Promise(resolve => proc.once('close', resolve))
  let log = ''
  proc.on('error', e => { log = e.message })
  proc.stdin.on('error', e => { log += e.message })
  proc.stderr.on('data', data => { log = (log + data).slice(-2048) })
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]()
  let next = 0
  function send(data) {
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n')
  }
  async function request(method, params) {
    const id = ++next
    send({ id, method, params })
    for (;;) {
      const line = await lines.next()
      if (line.done) throw new Error('MCP closed early. ' + log)
      const msg = JSON.parse(line.value)
      if (msg.id === undefined && msg.method?.startsWith('notifications/')) continue
      assert.equal(msg.id, id, 'Unexpected MCP response id')
      if (msg.error) throw new Error(msg.error.message)
      return msg.result
    }
  }
  try {
    const info = await request('initialize', {
      protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'harakat', version: '1.0.0' }
    })
    assert.equal(info.serverInfo.name, 'knolo')
    send({ method: 'notifications/initialized' })
    return await fn(async (name, args) => {
      const result = await request('tools/call', { name, arguments: args })
      if (result.isError) throw new Error(result.content[0].text)
      return result.structuredContent
    })
  } finally {
    proc.stdin.end()
    const timer = setTimeout(() => proc.kill('SIGKILL'), 2000)
    await done
    clearTimeout(timer)
  }
}

export async function checkMount(call, pin) {
  const { results } = await call('knolo_verify', { imageId: 'readings' })
  assert.equal(results.length, 1)
  assert.equal(results[0].valid, true)
  assert.equal(results[0].byteSha256, pin.sha256)
  assert.equal(results[0].stateRoot, pin.stateRoot)
}

export async function retrieve(call, pin, key, catalogue, limit = 128) {
  const search = await call('knolo_search', { query: phrase(key), imageIds: ['readings'], limit })
  assert.equal(search.receipts.length, 1)
  const [receipt] = search.receipts
  assert.equal(receipt.stateRoot, pin.stateRoot)
  assert.equal(receipt.imageId, 'readings')
  assert.equal(receipt.match, search.hits.length ? 'all' : 'none')
  const cards = []
  for (const h of search.hits) {
    const { imageId, objectId, stateRoot } = h
    assert.equal(imageId, 'readings')
    assert.equal(stateRoot, pin.stateRoot)
    assert.equal(h.receiptId, receipt.receiptId)
    const hit = await call('knolo_get', { imageId, objectId, stateRoot })
    assert.equal(hit.objectId, objectId)
    assert.equal(hit.stateRoot, stateRoot)
    assert.equal(hit.imageId, imageId)
    const card = parseChunk(hit)
    const { start, end } = card.evidence
    const span = await call('knolo_get', { imageId, objectId, stateRoot, start, end })
    assert.deepEqual(span, { imageId, objectId, stateRoot, start, end, kind: 'chunk', content: card.word })
    cards.push(card)
  }
  checkCoverage(key, cards, catalogue)
  return { receipt, cards }
}
