import test from 'brittle'
import DHT from 'hyperdht'

import { withDHT } from './helpers/with-dht.mjs'
import { withRelay } from './helpers/ws/with-relay.mjs'
import { withSwarm } from './helpers/with-swarm.mjs'

test('swarm join peer', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withDHT((b) => withSwarm(b, async (swarm) => {
    const join = t.test('join, write, and close')
    join.plan(3)

    const server = a.createServer()
    await server.listen()

    server.once('connection', (socket) => {
      socket
        .once('close', () => join.pass('server socket closed'))
        .once('data', (data) => {
          join.alike(data, Buffer.from('hello'))
          socket.end()
        })
    })

    swarm.once('connection', (socket) => {
      socket
        .once('close', () => join.pass('client socket closed'))
        .end('hello')
    })

    swarm.joinPeer(server.publicKey)

    await join.then(() => server.close())
  }))))
)

test('swarm suspend and resume', (t) =>
  withDHT((a) => withRelay(a, (withDHT) => withDHT((b) => withSwarm(b, async (swarm) => {
    const run = t.test('suspend a connected swarm, resume it and connect again')
    run.plan(3)

    const first = a.createServer((socket) => socket.on('error', () => {}))
    await first.listen()
    const second = a.createServer((socket) => socket.on('error', () => {}))
    await second.listen(DHT.keyPair())

    swarm.once('connection', async (socket) => {
      socket.on('error', () => {})
      const closed = new Promise((resolve) => socket.once('close', resolve))

      await swarm.suspend()
      await closed
      run.pass('suspended, its connection closed')
      await swarm.resume()
      run.pass('resumed')

      swarm.once('connection', (socket) => {
        run.pass('connected again')
        socket.on('error', () => {}).end()
      })
      swarm.joinPeer(second.publicKey)
    })

    swarm.joinPeer(first.publicKey)

    await run.then(() => Promise.all([first.close(), second.close()]))
  }))))
)
