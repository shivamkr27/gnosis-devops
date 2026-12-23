// Synthetic account on the existing test project only. No live SMTP connection.
const { guard, docker, assert, crypto } = require('./sandbox.cjs')
const { io } = require('../frontend/node_modules/socket.io-client')
const { once } = require('node:events')
const origin = 'http://127.0.0.1:18086'

async function post(route, data) {
  const response = await fetch(origin + '/api/auth/' + route, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
    body: JSON.stringify(data), signal: AbortSignal.timeout(15000)
  })
  assert(response.ok, route + ' HTTP ' + response.status)
  return response.json()
}

async function main() {
  guard()
  const mail = docker(['exec', 'gnosis5test-content-service-1', 'node', '-e', `
    const transport = require('nodemailer').createTransport({jsonTransport:true})
    transport.sendMail({from:'from@example.invalid',to:'to@example.invalid',
      subject:'Feedback',html:'<p>Test</p>'}).then(result => {
        if (JSON.parse(result.message).subject === 'Feedback') console.log('ok')
      })
  `])
  assert.equal(mail, 'ok')
  console.log('PASS offline Nodemailer message construction')
  const username = 'Fix' + crypto.randomBytes(5).toString('hex')
  const email = username + '@example.invalid'
  const password = crypto.randomBytes(18).toString('hex')
  const registration = await post('register', { username, email, password,
    securityQuestion: 'Test question', securityAnswer: crypto.randomBytes(8).toString('hex') })
  const login = await post('login', { email, password })
  assert.equal(login.user.id, registration.userId)
  for (const valid of [false, true]) {
    const socket = io(origin, {
      path: '/socket.io/notifications', transports: ['websocket'], forceNew: true,
      reconnection: false, autoConnect: false, extraHeaders: { Origin: origin },
      auth: valid ? { token: login.token } : {}
    })
    try {
      const signal = AbortSignal.timeout(12000)
      const ready = once(socket, valid ? 'connect' : 'connect_error', { signal })
      socket.connect()
      const [error] = await ready
      if (!valid) {
        assert.equal(error.message, 'Authentication required')
        continue
      }
      const reply = once(socket, 'identified', { signal })
      socket.emit('user:identify')
      assert.equal((await reply)[0].message, 'online')
    } finally {
      socket.disconnect()
    }
  }
  console.log('PASS gateway, synthetic auth, notification rejection and online acknowledgement')
}
main().catch(e => { console.error(e.message); process.exitCode = 1 })
