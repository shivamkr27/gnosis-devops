// Synthetic account only. Run on a fresh test stack before browser recovery
// (the gateway allows five recovery requests per client per 15 minutes).
const {guard, assert, crypto} = require('./sandbox.cjs')
const root = 'http://127.0.0.1:18086'
const random = () => crypto.randomBytes(12).toString('hex')
async function post(route, body) {
  const r = await fetch(root + '/api/auth/' + route, {
    method: 'POST', headers: {'Content-Type':'application/json', Origin:root},
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000)
  })
  return [r.status, await r.json()]
}
async function main() {
  guard()
  const username = 'Lab' + random().slice(0,10)
  const email = username.toLowerCase() + '@example.invalid'
  const absent = random() + '@example.invalid'
  const password = random(), newPassword = random(), securityAnswer = random()
  const [status] = await post('register',{username,email,password,securityAnswer,securityQuestion:random()})
  assert.equal(status,201)
  const first = address => post('forgot-password-step1',{email:address})
  const reset = (address,answer) => post('forgot-password-step2',{email:address,securityAnswer:answer,newPassword})
  const prompt = await first(email)
  assert.equal(prompt[0],200)
  assert.deepEqual(prompt,await first(absent))
  const wrong = random()
  const failure = await reset(email,wrong)
  assert.equal(failure[0],401)
  assert.deepEqual(failure,await reset(absent,wrong))
  assert.equal((await post('login',{email,password}))[0],200)
  assert.equal((await reset(email,securityAnswer))[0],200)
  assert.equal((await post('login',{email,password}))[0],401)
  assert.equal((await post('login',{email,password:newPassword}))[0],200)
  console.log('PASS identical public recovery responses and legitimate password rotation')
}
main().catch(e => {console.error('FAIL recovery privacy',e.code || e.name);process.exitCode=1})
