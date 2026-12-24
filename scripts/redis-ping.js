#!/usr/bin/env node
/**
 * Sends one PING to the Redis instance in REDIS_URL and exits 0 on PONG.
 *
 * Used by the daily "Redis keepalive" workflow so the Upstash database stays
 * active. No dependencies: speaks RESP directly over TLS (rediss://) or TCP.
 *
 * Never prints the URL, host, user or password. On GitHub Actions it also
 * masks the password and host so a stray value can't reach the log, and
 * errors are reported by code only (error messages can contain the host).
 */
'use strict'

const net = require('node:net')
const tls = require('node:tls')

const TIMEOUT_MS = 10_000

function fail(reason) {
  console.error(`Redis PING failed: ${reason}`)
  process.exit(1)
}

const raw = process.env.REDIS_URL
if (!raw) fail('REDIS_URL is not set')

let url
try {
  url = new URL(raw)
} catch {
  fail('REDIS_URL is not a valid URL')
}
if (url.protocol !== 'rediss:' && url.protocol !== 'redis:') {
  fail('REDIS_URL must start with redis:// or rediss://')
}

const user = decodeURIComponent(url.username || '')
const password = decodeURIComponent(url.password || '')
const host = url.hostname
const port = Number(url.port || 6379)

if (process.env.GITHUB_ACTIONS === 'true') {
  for (const value of [password, host, user && user !== 'default' ? user : '']) {
    if (value) console.log(`::add-mask::${value}`)
  }
}

const encode = (...args) =>
  `*${args.length}\r\n` + args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('')

const commands = []
if (password) commands.push(user ? encode('AUTH', user, password) : encode('AUTH', password))
commands.push(encode('PING'))

const socket =
  url.protocol === 'rediss:'
    ? tls.connect({ host, port, servername: host })
    : net.connect({ host, port })

const timer = setTimeout(() => {
  socket.destroy()
  fail('timed out')
}, TIMEOUT_MS)

const ready = url.protocol === 'rediss:' ? 'secureConnect' : 'connect'
socket.once(ready, () => socket.write(commands.join('')))

let buffer = ''
let replies = 0
socket.on('data', (chunk) => {
  buffer += chunk.toString('utf8')
  let idx
  while ((idx = buffer.indexOf('\r\n')) !== -1) {
    const line = buffer.slice(0, idx)
    buffer = buffer.slice(idx + 2)
    replies++
    if (line.startsWith('-')) {
      clearTimeout(timer)
      socket.destroy()
      // Only the error kind (e.g. WRONGPASS, NOAUTH), never the full text.
      fail(`server replied with ${line.slice(1).split(' ')[0] || 'an error'}`)
    }
    if (replies === commands.length) {
      clearTimeout(timer)
      socket.end()
      if (line === '+PONG') {
        console.log('Redis PING ok (PONG)')
        process.exit(0)
      }
      fail('unexpected reply to PING')
    }
  }
})

socket.on('error', (err) => {
  clearTimeout(timer)
  fail(err.code || 'connection error')
})
