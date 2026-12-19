import test from 'brittle'

import { withMatrix } from './helpers/with-matrix.mjs'
import { withDHT } from './helpers/with-dht.mjs'
import { withRelay } from './helpers/ws/with-relay.mjs'

test('client mode', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true, false] }, (options) => withDHT(options, async (b) => {
    t.comment(`custodial = ${options.custodial}`)

    const connect = t.test('connect')
    connect.plan(6)

    const io = t.test('read and write')
    io.plan(2)

    const server = a.createServer()
    await server.listen()

    const socket = b.connect(server.publicKey)

    socket
      .once('connect', () => connect.pass('client connected'))
      .once('open', () => {
        connect.alike(socket.publicKey, b.defaultKeyPair.publicKey)
        connect.alike(socket.remotePublicKey, server.publicKey)

        socket
          .once('data', (data) => io.alike(data.toString(), 'pong'))
          .end('ping')
      })

    server.once('connection', (socket) => {
      connect.pass('server connected')
      connect.alike(socket.publicKey, server.publicKey)
      connect.alike(socket.remotePublicKey, b.defaultKeyPair.publicKey)

      socket.once('data', (data) => {
        io.alike(data.toString(), 'ping')
        socket.end('pong')
      })
    })

    await Promise.all([connect, io]).then(() => server.close())
  }))))
)

test('server mode', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true/*, false */] }, (options) => withDHT(options, async (b) => {
    t.comment(`custodial = ${options.custodial}`)

    const connect = t.test('connect')
    connect.plan(6)

    const io = t.test('read and write')
    io.plan(2)

    const server = b.createServer()
    await server.listen()

    const socket = a.connect(server.publicKey)

    socket
      .once('connect', () => connect.pass('client connected'))
      .once('open', () => {
        connect.alike(socket.publicKey, a.defaultKeyPair.publicKey)
        connect.alike(socket.remotePublicKey, server.publicKey)

        socket
          .once('data', (data) => io.alike(data.toString(), 'pong'))
          .end('ping')
      })

    server.once('connection', (socket) => {
      connect.pass('server connected')
      connect.alike(socket.publicKey, server.publicKey)
      connect.alike(socket.remotePublicKey, a.defaultKeyPair.publicKey)

      socket.once('data', (data) => {
        io.alike(data.toString(), 'ping')
        socket.end('pong')
      })
    })

    await Promise.all([connect, io]).then(() => server.close())
  }))))
)

test('client mode, keep-alive of the server', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true, false] }, (options) => withDHT(options, async (b) => {
    t.comment(`custodial = ${options.custodial}`)

    const io = t.test('read')
    io.plan(1)

    const server = a.createServer((socket) => {
      socket.setKeepAlive(50)
      setTimeout(() => socket.end('pong'), 500)
    })
    await server.listen()

    b.connect(server.publicKey)
      .once('data', (data) => io.alike(data.toString(), 'pong'))
      .on('end', function () { this.end() })

    await io.then(() => server.close())
  }))))
)

test('client mode, round trip time of the raw stream', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true, false] }, (options) => withDHT(options, async (b) => {
    t.comment(`custodial = ${options.custodial}`)

    const rtt = t.test('rtt')
    rtt.plan(1)

    const server = a.createServer((socket) => {
      socket.resume().on('end', () => socket.end())
    })
    await server.listen()

    const socket = b.connect(server.publicKey)

    socket.once('open', () => {
      rtt.ok(socket.rawStream.rtt < Infinity, 'a number below Infinity')
      socket.resume().end()
    })

    await rtt.then(() => server.close())
  }))))
)

test('connect to nonexisting key', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withDHT(async (b) => {
    const e = t.test('error')
    e.plan(1)

    b.connect(Buffer.alloc(32, 'public key')).once('error', (err) => {
      e.is(err.message, 'PEER_NOT_FOUND: Peer not found')
    })

    await e
  })))
)

test('destroyed only once destroyed', (t) =>
  withDHT((a) => withRelay(a, async (withDHT) => {
    let relayed = null

    await withDHT({ custodial: false }, async (b) => {
      relayed = b
      t.absent(b.destroyed, 'not before')
    })

    t.ok(relayed.destroyed, 'after')
  }))
)

test('relayed connection error', (t) =>
  withDHT((a) => withMatrix({ custodial: [true, false], opened: [false, true] }, (options) => {
    let remote = null

    const dht = {
      connect (...args) {
        remote = a.connect(...args)
        if (!options.opened) setImmediate(() => remote.destroy(new Error('connection timed out')))
        return remote
      }
    }

    return withRelay(dht, (withDHT) => withDHT({ custodial: options.custodial }, async (b) => {
      t.comment(`custodial = ${options.custodial}, opened = ${options.opened}`)

      const error = t.test('error')
      error.plan(1)

      const server = a.createServer((socket) => socket.on('error', () => {}))
      await server.listen()

      const socket = b.connect(server.publicKey)

      socket.once('error', (err) => error.is(err.message, 'connection timed out'))

      if (options.opened) {
        socket.once('open', () => remote.destroy(new Error('connection timed out')))
      }

      await error.then(() => server.close())
    }))
  }))
)

test('connection destroyed before it opens', (t) =>
  withDHT((a) => withMatrix({ custodial: [true, false] }, (options) => {
    const closed = t.test('closed')
    closed.plan(1)

    const dht = {
      connect (...args) {
        return a.connect(...args)
          .once('open', () => closed.fail('opened on the relay'))
          .once('close', () => closed.pass('closed on the relay'))
      }
    }

    return withRelay(dht, (withDHT) => withDHT(options, async (b) => {
      t.comment(`custodial = ${options.custodial}`)

      const server = a.createServer((socket) => socket.on('error', () => {}))
      await server.listen()

      b.connect(server.publicKey).destroy()

      await closed.then(() => server.close())
    }))
  }))
)

test('connection closes with the relayed node', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true, false] }, async (options) => {
    t.comment(`custodial = ${options.custodial}`)

    const server = a.createServer((socket) => socket.on('error', () => {}))
    await server.listen()

    let closed = null

    await withDHT(options, async (b) => {
      const socket = b.connect(server.publicKey).on('error', () => {})
      closed = new Promise((resolve) => socket.once('close', resolve))
    })

    await closed
    t.pass('closed')

    await server.close()
  })))
)

test('closed connections and lookups leave no listener on the relay stream', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withMatrix({ custodial: [true, false] }, (options) => withDHT(options, async (b, stream) => {
    t.comment(`custodial = ${options.custodial}`)

    const server = a.createServer((socket) => socket.resume().end())
    await server.listen()

    const listeners = stream.listenerCount('close')

    const socket = b.connect(server.publicKey)
    socket.resume().end()
    await new Promise((resolve) => socket.once('close', resolve))

    await b.lookup(server.publicKey).resume().finished()
    await new Promise((resolve) => setImmediate(resolve))

    t.is(stream.listenerCount('close'), listeners)

    await server.close()
  }))))
)
