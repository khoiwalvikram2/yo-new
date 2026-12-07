import test from 'node:test'
import assert from 'node:assert/strict'
import { checkPgaEnvFiles, parsePgaEnv, pgaEnvShadowed } from './pgaEnvCheck.js'

const SECRET = 'abcdefghijklmnopqrstuvwxyz012345'
const good = [
  'DATABASE_URL=postgres://u:p@h/db?sslmode=verify-full&x=1',
  'PGA_API_BASE_URL=https://api.example.invalid/v1',
  'PGA_SITE_ID=site0000000000000000000001',
  'PGA_API_KEY=st_000000000000000000000001',
  `PGA_API_SECRET=${SECRET}`,
  '',
].join('\n')
const expected = { baseUrl: 'https://api.example.invalid/v1/', siteId: 'site0000000000000000000001', keyId: 'st_000000000000000000000001' }
const fails = (lines: ReturnType<typeof checkPgaEnvFiles>) => lines.filter((l) => l.level === 'fail').map((l) => l.text)

test('two files with the expected account pass, however the values are written', () => {
  const handEdited = [
    'PGA_API_BASE_URL="https://api.example.invalid/v1/"',
    'PGA_SITE_ID = site0000000000000000000001',
    "PGA_API_KEY='st_000000000000000000000001'",
    `PGA_API_SECRET=${SECRET}`,
  ].join('\r\n')
  const lines = checkPgaEnvFiles([{ name: 'shared/.env', text: good }, { name: 'user-backend/.env', text: handEdited }], expected)
  assert.deepEqual(fails(lines), [])
  assert.ok(lines.some((l) => l.level === 'ok' && l.text === 'shared/.env and user-backend/.env hold the same PGA account'))
})

test('the secret is never printed, only its length', () => {
  const lines = checkPgaEnvFiles([{ name: 'a', text: good }, { name: 'b', text: good.replace(SECRET, 'ANOTHERsecretANOTHERsecret000000') }], expected)
  const all = lines.map((l) => l.text).join('\n')
  assert.ok(!all.includes(SECRET) && !all.includes('ANOTHERsecret'))
  assert.ok(all.includes('PGA_API_SECRET is set (32 characters)'))
  assert.deepEqual(fails(lines), ['a and b differ in PGA_API_SECRET'])
})

test('a file still on the old account is named, with the ids shortened', () => {
  const old = good.replace('https://api.example.invalid/v1', 'https://staging.example.invalid/v1').replace('site0000000000000000000001', 'oldsite0000000000000000001')
  const failed = fails(checkPgaEnvFiles([{ name: 'shared/.env', text: good }, { name: 'user-backend/.env', text: old }], expected))
  assert.deepEqual(failed, [
    'user-backend/.env PGA_API_BASE_URL is https://staging.example.invalid/v1, expected https://api.example.invalid/v1',
    'user-backend/.env PGA_SITE_ID is olds***(26), expected site***(26)',
    'shared/.env and user-backend/.env differ in PGA_API_BASE_URL, PGA_SITE_ID',
  ])
})

test('a key written twice, a missing value, a secret that is the key id, and an unreadable file all fail', () => {
  const twice = good + 'PGA_API_KEY=st_000000000000000000000001\n'
  assert.ok(fails(checkPgaEnvFiles([{ name: 'f', text: twice }], expected)).some((t) => t.startsWith('f PGA_API_KEY is written 2 times')))
  assert.deepEqual(fails(checkPgaEnvFiles([{ name: 'f', text: good.replace(/^PGA_SITE_ID=.*$/m, '') }])), ['f PGA_SITE_ID is missing'])
  assert.deepEqual(fails(checkPgaEnvFiles([{ name: 'f', text: good.replace(SECRET, 'st_000000000000000000000001') }])), ['f PGA_API_SECRET holds the key id, not the secret'])
  assert.deepEqual(fails(checkPgaEnvFiles([{ name: 'f', text: good.replace(SECRET, 'short') }])), ['f PGA_API_SECRET is only 5 characters: it looks cut off'])
  assert.deepEqual(fails(checkPgaEnvFiles([{ name: 'gone/.env', text: null }])), ['gone/.env: the file could not be read'])
})

test('without an expectation the values are listed, shortened; PGA_TEST_PLAYERS=true is a note', () => {
  const lines = checkPgaEnvFiles([{ name: 'f', text: good + 'PGA_TEST_PLAYERS=true\n' }])
  assert.deepEqual(fails(lines), [])
  assert.ok(lines.some((l) => l.text === 'f PGA_API_BASE_URL = https://api.example.invalid/v1'))
  assert.ok(lines.some((l) => l.text === 'f PGA_API_KEY = st_0***(27)'))
  assert.equal(lines.filter((l) => l.level === 'note').length, 1)
})

test('a value the process was started with beats the file: it is reported unless it is the same', () => {
  const file = parsePgaEnv(good)
  assert.deepEqual(pgaEnvShadowed(file, {}), [])
  assert.deepEqual(pgaEnvShadowed(file, { PGA_API_SECRET: SECRET, PGA_API_BASE_URL: 'https://api.example.invalid/v1/' }), [])
  assert.deepEqual(pgaEnvShadowed(file, { PGA_API_SECRET: 'the-old-staging-secret-000000', PGA_SITE_ID: 'site0000000000000000000001' }), ['PGA_API_SECRET'])
})
