#!/usr/bin/env node
/**
 * Runs every static contract test (security, realtime authority, lifecycle).
 * These need no server, database or network, so they run in CI on every push.
 * Result artifacts go to the OS temp dir, not into the repository.
 */
const { spawnSync } = require('node:child_process')
const os = require('node:os')
const path = require('node:path')
const fs = require('node:fs')

const SUITES = {
  'test-suite/security/foundation.test.js': [
    'anonymous-read-allowed',
    'anonymous-write-rejected',
    'cross-owner-write-forbidden',
  ],
  'test-suite/security/mutating-writes.test.js': [
    'follow-route-derives-identity',
    'owner-performance-update-succeeds',
    'unauthenticated-write-returns-401',
    'foreign-performance-update-returns-403',
    'song-request-derives-identity',
  ],
  'test-suite/realtime/authority.test.js': [
    'audience-open-chat-denied',
    'audience-end-performance-denied',
    'forged-system-alert-rejected',
    'owner-open-chat-allowed',
    'owner-end-performance-allowed',
  ],
  'test-suite/realtime/moderation.test.js': [
    'banned-words-normalized',
    'moderation-owner-only',
    'send-message-no-redis-per-message',
    'guest-key-hashed',
    'singer-banned-words-owner-checked',
  ],
  'test-suite/lifecycle/read-only.test.js': [
    'get-performances-no-db-write',
    'get-singer-no-db-write',
    'stale-scheduled-exposed-consistently',
    'canceled-status-normalized',
  ],
}

const root = path.resolve(__dirname, '..')
const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'minimic-contract-'))
let failed = 0
let total = 0

for (const [file, cases] of Object.entries(SUITES)) {
  for (const name of cases) {
    total++
    const result = spawnSync(
      process.execPath,
      [path.join(root, file), '--case', name, '--out', path.join(outDir, `${name}.json`)],
      { cwd: root, stdio: 'inherit' }
    )
    if (result.status !== 0) failed++
  }
}

console.log(`\n${total - failed}/${total} contract tests passed`)
process.exit(failed === 0 ? 0 : 1)
