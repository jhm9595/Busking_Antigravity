// End-to-end check of realtime authority against a RUNNING realtime server + Redis.
// Start the server first (same REALTIME_CONTROL_TOKEN_SECRET), then:
//   REALTIME_TEST_URL=http://127.0.0.1:4010 node test-suite/realtime/integration.test.cjs
const path = require('path')
const root = path.resolve(__dirname, '../..')
const { io } = require(path.join(root, 'node_modules/socket.io-client'))
const tok = require(path.join(root, 'src/lib/realtime-control-token.js'))
const URL = process.env.REALTIME_TEST_URL || 'http://127.0.0.1:4010', perf = 'itest-' + Date.now()
const sleep = (ms) => new Promise(r => setTimeout(r, ms))
const results = []
const check = (name, ok) => { results.push(ok); console.log((ok ? 'PASS ' : 'FAIL ') + name) }
;(async () => {
  const opts = { transports: ['websocket'], extraHeaders: { origin: 'http://localhost:3000' } }
  const aud = io(URL, opts), own = io(URL, opts), evil = io(URL, { transports: ['websocket'], extraHeaders: { origin: 'https://evil.example' } })
  const got = { aud: [], own: [], audErr: [], status: [] }
  aud.on('receive_message', m => got.aud.push(m)); own.on('receive_message', m => got.own.push(m))
  aud.on('authorization_error', e => got.audErr.push(e)); aud.on('chat_status', s => got.status.push(s.status))
  let evilConnected = false; evil.on('connect', () => evilConnected = true)
  await sleep(1200)
  check('audience connects from allowed origin', aud.connected)
  check('foreign origin is rejected', !evilConnected)

  aud.emit('join_room', { performanceId: perf, username: 'Singer', userType: 'singer' }) // claims singer
  await sleep(400)
  aud.emit('open_chat', { performanceId: perf }); aud.emit('system_alert', { performanceId: perf, message: 'hacked' })
  aud.emit('performance_ended', { performanceId: perf })
  aud.emit('send_message', { performanceId: perf, message: 'while closed', userType: 'singer', type: 'system', author: 'System' })
  aud.emit('donation_received', { performanceId: perf, username: 'x', amount: 99999 })
  await sleep(600)
  check('claimed-singer audience cannot open chat / alert / end', got.audErr.length >= 3 && !got.status.includes('open'))
  check('audience message dropped while chat closed', got.aud.length === 0)
  check('donation without token not announced', !got.aud.some(m => m.type === 'donation'))

  const token = tok.createRealtimeControlToken({ userId: 'owner1', performanceId: perf, capacity: 1, displayName: 'Stage' })
  const other = tok.createRealtimeControlToken({ userId: 'owner1', performanceId: 'other-perf', capacity: 1 })
  own.emit('join_room', { performanceId: perf, username: 'Singer', controlToken: other }) // token for another room
  await sleep(300); own.emit('open_chat', { performanceId: perf }); await sleep(300)
  check('owner token for another performance does not grant control', !got.status.includes('open'))
  own.emit('join_room', { performanceId: perf, username: 'Singer', controlToken: token })
  await sleep(300); own.emit('open_chat', { performanceId: perf, controlToken: token }); await sleep(500)
  check('real owner opens chat', got.status.includes('open'))

  aud.emit('send_message', { performanceId: perf, message: '  hello  ', author: 'System', type: 'singer', timestamp: '1999' })
  own.emit('send_message', { performanceId: perf, message: 'hi all' })
  await sleep(500)
  const a = got.own.find(m => m.message === 'hello'), o = got.aud.find(m => m.message === 'hi all')
  check('audience message: author/type set by server', !!a && a.type === 'audience' && a.author === 'Guest' && a.timestamp !== '1999')
  check('owner message typed as singer', !!o && o.type === 'singer')

  const d = tok.createDonationToken({ userId: 'fan1', performanceId: perf, amount: 100, displayName: 'Fan' })
  aud.emit('donation_received', { performanceId: perf, donationToken: d }); await sleep(1100)
  aud.emit('donation_received', { performanceId: perf, donationToken: d }); await sleep(500)
  const dons = got.own.filter(m => m.type === 'donation')
  check('signed donation announced exactly once with token amount', dons.length === 1 && dons[0].amount === 100 && dons[0].donorName === 'Fan')

  const aud2 = io(URL, opts); let full = false; aud2.on('join_error', e => full = e.code === 'ROOM_FULL')
  await sleep(500); aud2.emit('join_room', { performanceId: perf, username: 'Second', capacity: 9999 }); await sleep(500)
  check('capacity from owner token enforced (client capacity ignored)', full)

  own.emit('performance_ended', { performanceId: perf }); await sleep(400)
  ;[aud, own, evil, aud2].forEach(s => s.close())
  console.log(results.every(Boolean) ? 'ALL PASS' : 'SOME FAILED'); process.exit(results.every(Boolean) ? 0 : 1)
})()
