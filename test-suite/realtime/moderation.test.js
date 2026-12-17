'use strict'
/**
 * Static contract tests for chat moderation (no server, Redis or database).
 *   node test-suite/realtime/moderation.test.js --case <name> --out <path>
 */
const fs = require('node:fs')
const path = require('node:path')

const root = path.resolve(__dirname, '../..')
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), 'utf8')

function getArgument(flag) {
  const index = process.argv.indexOf(flag)
  return index === -1 ? null : process.argv[index + 1] || null
}

/** Body of `socket.on('<event>', ...)` up to the next handler. */
function handlerBody(source, event) {
  const start = source.indexOf(`socket.on('${event}'`)
  if (start === -1) return ''
  const next = source.indexOf('socket.on(', start + 10)
  return source.slice(start, next === -1 ? undefined : next)
}

const CASES = {
  'banned-words-normalized'() {
    const words = require(path.join(root, 'realtime-server/lib/banned-words.js'))
    const custom = words.compileWords(['바나나'])
    const checks = {
      plain: words.containsBannedWord('시발'),
      digitInside: words.containsBannedWord('시1발'),
      spaceInside: words.containsBannedWord('시 발'),
      zeroWidthInside: words.containsBannedWord('씨​발'),
      symbolsInside: words.containsBannedWord('f.u.c.k'),
      fullWidth: words.containsBannedWord('ＦＵＣＫ'),
      choseong: words.containsBannedWord('ㅅㅂ'),
      choseongSpaced: words.containsBannedWord('ㅅ ㅂ'),
      upperCase: words.containsBannedWord('SHIT'),
      customWord: words.containsBannedWord('바 나 나 싫어', custom),
      customNotDefault: !words.containsBannedWord('바나나 싫어'),
      cleanTextAllowed: !words.containsBannedWord('노래 너무 좋아요 ㅋㅋ'),
      allowedPhrase: !words.containsBannedWord('여기가 시발점이에요'),
      sanitizeDedupes: words.sanitizeCustomWords(['바나나', ' 바 나나 ', '!!', 3]).length === 1,
      sanitizeCaps: words.sanitizeCustomWords(Array.from({ length: 150 }, (_, i) => String.fromCharCode(0xac00 + i) + '말')).length === words.MAX_CUSTOM_WORDS,
    }
    return checks
  },

  'moderation-owner-only'() {
    const server = read('realtime-server/server.js')
    const checks = {}
    for (const event of ['set_banned_words', 'delete_message', 'kick_user']) {
      const body = handlerBody(server, event)
      checks[`${event}Guarded`] = /authorizeOwnerControl\(socket, data\)/.test(body) && /rejectUnauthorized\(/.test(body)
    }
    return checks
  },

  'send-message-no-redis-per-message'() {
    const server = read('realtime-server/server.js')
    const body = handlerBody(server, 'send_message')
    const beforeStore = body.slice(0, body.indexOf('broadcastAndStore('))
    return {
      checksFlood: /checkSendAllowed\(/.test(body),
      checksWords: /containsBannedWord\(/.test(body),
      rejectsToSender: /rejectMessage\(socket,/.test(body) && /socket\.emit\('message_rejected'/.test(server),
      // getChatStatus is the pre-existing status read; no new Redis call is added for moderation
      noBannedWordRedisRead: !/redisClient\.(get|smembers|sismember|lrange)/.test(beforeStore) && !/bannedWordsKey/.test(beforeStore),
      ownerExempt: /if \(!isOwner\) \{[\s\S]*checkSendAllowed/.test(body),
      messagesHaveServerId: /id: crypto\.randomUUID\(\)/.test(server),
    }
  },

  'guest-key-hashed'() {
    const server = read('realtime-server/server.js')
    const join = handlerBody(server, 'join_room')
    return {
      hashedOnJoin: /guestHashOf\(data\.guestKey\)/.test(join),
      rawKeyNotStored: !/guestKey:\s*data\.guestKey/.test(server) && !/socket\.data\.guestKey/.test(server),
      kickedRefusedOnJoin: /sismember\(kickedKey\(performanceId\), senderId\)/.test(join),
      clientSendsGuestKey: /const guestKey = userType === 'audience' \? getGuestKey\(\)/.test(read('src/components/chat/ChatBox.tsx')) &&
        /socket\.emit\('join_room', \{[\s\S]*?guestKey\s*\}\)/.test(read('src/components/chat/ChatBox.tsx')),
    }
  },

  'singer-banned-words-owner-checked'() {
    const service = read('src/services/singer.ts')
    const fn = (name) => {
      const start = service.indexOf(`export async function ${name}(`)
      return start === -1 ? '' : service.slice(start, service.indexOf('\nexport ', start + 10))
    }
    const migrationDir = fs.readdirSync(path.join(root, 'prisma/migrations')).find((d) => d.endsWith('_singer_banned_words'))
    const migration = migrationDir ? read(`prisma/migrations/${migrationDir}/migration.sql`) : ''
    return {
      readOwnerOnly: /requireOwnerWrite\(singerId\)/.test(fn('getSingerBannedWords')),
      updateOwnerOnly: /requireOwnerWrite\(singerId\)/.test(fn('updateSingerBannedWords')),
      updateSanitizes: /sanitizeBannedWords\(words\)/.test(fn('updateSingerBannedWords')),
      migrationAdditiveOnly: /ADD COLUMN/.test(migration) && !/DROP|ALTER COLUMN|RENAME/i.test(migration),
    }
  },
}

function main() {
  const caseName = getArgument('--case')
  const outPath = getArgument('--out')
  if (!caseName || !outPath || !CASES[caseName]) {
    console.error('Usage: node test-suite/realtime/moderation.test.js --case <name> --out <path>')
    process.exit(1)
  }
  const checks = CASES[caseName]()
  const pass = Object.values(checks).every(Boolean)
  const outFile = path.resolve(process.cwd(), outPath)
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  fs.writeFileSync(outFile, `${JSON.stringify({ suite: 'realtime-moderation', case: caseName, pass, checks }, null, 2)}\n`)
  if (!pass) {
    console.error(`[realtime-moderation] ${caseName}: FAIL`, Object.entries(checks).filter(([, v]) => !v).map(([k]) => k))
    process.exit(1)
  }
  console.log(`[realtime-moderation] ${caseName}: PASS`)
}

main()
