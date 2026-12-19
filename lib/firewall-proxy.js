const { noisePayload } = require('hyperdht/lib/messages')
const { encode } = require('compact-encoding')

const { nextId } = require('./id')

class FirewallProxy {
  constructor (node, protocol, serverAlias) {
    this._node = node
    this._protocol = protocol
    this._serverAlias = serverAlias

    this._deny = deny.bind(this)

    this._requests = new Map()

    this._onDeny = onDeny.bind(this)
    this._onAccept = onAccept.bind(this)
  }

  _close (err) {
    for (const request of this._requests.values()) request.reject(err)

    this._requests.clear()
  }
}

module.exports = {
  FirewallProxy
}

function deny (remotePublicKey, remoteHandshakePayload) {
  const id = nextId()

  this._protocol.incoming.send({
    id,
    serverAlias: this._serverAlias,
    remotePublicKey,
    payload: encode(noisePayload, remoteHandshakePayload)
  })

  return new Promise((resolve, reject) => {
    this._requests.set(id, { resolve, reject })
  })
}

function onResolve (id, deny) {
  const request = this._requests.get(id)

  if (request) {
    this._requests.delete(id)

    request.resolve(deny)
  }
}

function onDeny (message) {
  onResolve.call(this, message.id, true)
}

function onAccept (message) {
  onResolve.call(this, message.id, false)
}
