import test from 'brittle'
import { WebSocketServer, WebSocket } from 'ws'

import DHT, { relay } from '../index.js'
import Stream from '../ws.js'
import { HandshakeProxy } from '../lib/handshake-proxy.js'
import { withDHT } from './helpers/with-dht.mjs'

test('a noise reply nobody waits for leaves the relay up', (t) =>
  withDHT((a) => withRelay(a, async (proxies, connectRelayed) => {
    const b = await connectRelayed({ custodial: false })
    const server = a.createServer()
    await server.listen()

    await open(b.connect(server.publicKey))

    const [proxy] = proxies
    t.is(proxy._handshakes.size, 0, 'a completed handshake is forgotten')

    const proxied = new HandshakeProxy(proxy, proxy._protocol, 1, null, null, true, DHT.keyPair(), null)
    proxy._handshakes.set(1, proxied)
    for (let id = 1; id < 64; id++) {
      b._protocol.noiseReply.send({ id, isInitiator: true, payload: Buffer.alloc(0), complete: false })
    }
    await new Promise((resolve) => setTimeout(resolve, 100))

    await t.execution(open(b.connect(server.publicKey)), 'the relay still connects')

    await server.close()
    await b.destroy()
  }))
)

test('a handshake message replaced settles the one before', async (t) => {
  const sent = []
  const protocol = {
    noiseSend: { send: (m) => sent.push(m) },
    noiseReceive: { send: (m) => sent.push(m) }
  }
  const node = { _handshakes: new Map() }
  const handshake = new HandshakeProxy(node, protocol, 1, null, 2, false, DHT.keyPair(), null)

  const first = handshake.recv(Buffer.alloc(0))
  handshake.recv(Buffer.alloc(0))

  await t.exception(first, /replaced/)
  t.is(sent.length, 2)
})

test('a reply that does not decode rejects and forgets the handshake', async (t) => {
  const protocol = { noiseReceive: { send: () => {} } }
  const node = { _handshakes: new Map() }
  const handshake = new HandshakeProxy(node, protocol, 1, null, 2, true, DHT.keyPair(), null)
  node._handshakes.set(1, handshake)

  for (const payload of [[0xff], [1, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0]]) {
    node._handshakes.set(1, handshake)
    const reply = handshake.recv(Buffer.alloc(0))
    handshake._onNoiseReply({ id: 1, payload: Buffer.from(payload), complete: false })

    const err = await reply.catch((err) => err)
    t.is(err.constructor, Error, 'a plain error, which safetyCatch lets through')
    t.absent(node._handshakes.has(1))
  }
})

async function withRelay (dht, cb) {
  const server = new WebSocketServer({ port: 0, host: '127.0.0.1' })
  const proxies = []

  server.on('connection', async (socket) => proxies.push(await relay(dht, new Stream(false, socket))))
  await new Promise((resolve) => server.once('listening', resolve))

  try {
    await cb(proxies, async (options) => {
      const socket = new WebSocket(`ws://127.0.0.1:${server.address().port}`)
      const node = new DHT(new Stream(true, socket), options)
      await node.ready()
      return node
    })
  } finally {
    server.close()
  }
}

function open (socket) {
  return new Promise((resolve, reject) => {
    socket.on('error', reject).once('open', () => {
      socket.end()
      resolve()
    })
  })
}
