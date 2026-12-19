import test from 'brittle'
import b4a from 'b4a'
import EventEmitter from 'events'
import { Duplex, Readable } from 'streamx'

import { withRelay } from './helpers/ws/with-relay.mjs'

test('pending handshake rejects when the relay closes', async (t) => {
  let pending = null
  let requested = null

  const request = new Promise((resolve) => { requested = resolve })

  const dht = {
    connect (remotePublicKey, { keyPair, createHandshake }) {
      pending = createHandshake(keyPair, remotePublicKey).recv(b4a.alloc(0))
      requested()
      return new Duplex({ open () {} })
    }
  }

  await withRelay(dht, (withDHT) => withDHT({ custodial: false }, async (b) => {
    b.connect(b4a.alloc(32)).on('error', () => {})
    await request
  }))

  await t.exception(pending, /Relay closed/)
})

test('pending signature rejects and the announce stops when the relay closes', async (t) => {
  let pending = null
  let query = null
  let requested = null

  const request = new Promise((resolve) => { requested = resolve })

  const dht = {
    announce (target, keyPair, relayAddresses, { signAnnounce }) {
      pending = signAnnounce(target, b4a.alloc(32), b4a.alloc(32), { peer: [] })
      requested()
      query = new Readable()
      return query
    }
  }

  await withRelay(dht, (withDHT) => withDHT({ custodial: false }, async (b) => {
    b.announce(b4a.alloc(32, 'topic'), b.defaultKeyPair)
    await request
  }))

  await t.exception(pending, /Relay closed/)
  t.ok(query.destroyed, 'announce stopped')
})

test('pending firewall request rejects when the relay closes', async (t) => {
  let pending = null
  let requested = null

  const request = new Promise((resolve) => { requested = resolve })

  const dht = {
    createServer ({ firewall }) {
      const server = new EventEmitter()

      server.listen = () => {
        pending = firewall(b4a.alloc(32), { error: 0, firewall: 0 })
        requested()
      }

      server.close = () => {}

      return server
    }
  }

  await withRelay(dht, (withDHT) => withDHT(async (b) => {
    b.createServer().listen()
    await request
  }))

  await t.exception(pending, /Relay closed/)
})
