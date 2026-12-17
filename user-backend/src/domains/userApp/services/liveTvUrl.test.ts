/**
 * Live TV (owner 2026-12-17, asiasport247): a server's LIVE_TV_URL turns the event-page TV on for its sites and is sent
 * to the player panel as the app setting `liveTvUrl`. Only an http(s) URL is passed on; anything else means no TV.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { liveTvUrlSetting } from './liveTvUrl.js'

const TEMPLATE = 'https://livetv.diamondcricketid.com/tvtest?eventid={eventId}'

test('an https or http LIVE_TV_URL is passed on, trimmed', () => {
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: TEMPLATE }), TEMPLATE)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: `  ${TEMPLATE}\n` }), TEMPLATE)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: 'http://tv.example.com/live' }), 'http://tv.example.com/live')
})

test('no LIVE_TV_URL, an empty one, or one that is not http(s) means no TV', () => {
  assert.equal(liveTvUrlSetting({}), null)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: '' }), null)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: '   ' }), null)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: 'javascript:alert(1)' }), null)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: 'ftp://tv.example.com/x' }), null)
  assert.equal(liveTvUrlSetting({ LIVE_TV_URL: 'not a url' }), null)
})
