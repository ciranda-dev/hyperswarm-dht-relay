import test from 'brittle'
import NoiseHandshake from 'noise-handshake'
import curve from 'noise-curve-ed'
import DHT from 'hyperdht'
import { NS } from 'hyperdht/lib/constants.js'

import { Handshake } from '../lib/handshake.js'

function initiator (server) {
  const replies = []
  const node = { _handshakes: new Map() }
  const protocol = { noiseReply: { send: (message) => replies.push(message) } }
  const handshake = new Handshake(node, protocol, null, 1, true, DHT.keyPair(), server.publicKey)
  node._handshakes.set(1, handshake)
  return { handshake, node, replies }
}

test('a noise reply after the handshake completed is ignored', (t) => {
  const server = DHT.keyPair()
  const { handshake, replies } = initiator(server)

  handshake._onNoiseSend({ payload: Buffer.from('hello') })
  const responder = new NoiseHandshake('IK', false, server, { curve })
  responder.initialise(NS.PEER_HANDSHAKE)
  responder.recv(replies[0].payload)
  const reply = responder.send(Buffer.from('hi'))

  handshake._onNoiseReceive({ payload: reply })
  t.ok(handshake.complete, 'complete')
  t.is(replies.length, 2)

  t.execution(() => handshake._onNoiseReceive({ payload: reply }), 'the same reply again')
  t.is(replies.length, 2, 'answers nothing')
})

test('a noise reply that does not open ends the handshake', (t) => {
  const { handshake, node, replies } = initiator(DHT.keyPair())

  handshake._onNoiseSend({ payload: Buffer.from('hello') })
  t.execution(() => handshake._onNoiseReceive({ payload: Buffer.alloc(64) }))
  t.absent(handshake.complete)
  t.is(replies[1].payload, null, 'refused')
  t.absent(node._handshakes.has(1), 'and forgotten')
})
