#!/usr/bin/env node
/**
 * The realtime server is built from its own Docker context, so it carries a copy
 * of the token/authority modules whose canonical source is src/lib.
 *
 *   node scripts/sync-realtime-lib.js           copy src/lib -> realtime-server/lib
 *   node scripts/sync-realtime-lib.js --check   exit 1 if the copies differ (CI)
 */
const fs = require('node:fs')
const path = require('node:path')

const FILES = ['realtime-control-token.js', 'realtime-authority.js']
const root = path.resolve(__dirname, '..')
const check = process.argv.includes('--check')

let drift = false
fs.mkdirSync(path.join(root, 'realtime-server/lib'), { recursive: true })

for (const file of FILES) {
  const source = fs.readFileSync(path.join(root, 'src/lib', file), 'utf8').replace(/\r\n/g, '\n')
  const targetPath = path.join(root, 'realtime-server/lib', file)
  const target = fs.existsSync(targetPath) ? fs.readFileSync(targetPath, 'utf8').replace(/\r\n/g, '\n') : null

  if (source === target) continue
  if (check) {
    console.error(`OUT OF SYNC: realtime-server/lib/${file} differs from src/lib/${file}`)
    drift = true
  } else {
    fs.writeFileSync(targetPath, source)
    console.log(`synced realtime-server/lib/${file}`)
  }
}

if (drift) {
  console.error('Run: npm run sync:realtime-lib')
  process.exit(1)
}
