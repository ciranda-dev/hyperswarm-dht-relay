const { noisePayload } = require('hyperdht/lib/messages')
const { encode, decode } = require('compact-encoding')

class HandshakeProxy {
  constructor (node, protocol, id, remoteStreamAlias, serverAlias, isInitiator, keyPair, remotePublicKey) {
    this._node = node
    this._protocol = protocol
    this._id = id
    this._remoteStreamAlias = remoteStreamAlias
    this._serverAlias = serverAlias
    this._isInitiator = isInitiator
    this._keyPair = keyPair
    this._remotePublicKey = remotePublicKey

    this._remoteId = null
    this._holepunchSecret = null

    this._onNoiseReply = null
    this._reject = null
  }

  send (payload) {
    this._settle()

    this._protocol.noiseSend.send({
      isInitiator: this._isInitiator,
      id: this._id,
      remoteStreamAlias: this._remoteStreamAlias,
      payload: encode(noisePayload, payload)
    })

    return new Promise((resolve, reject) => {
      this._onNoiseReply = onNoiseSendReply.bind(this, resolve, reject)
      this._reject = reject
    })
  }

  recv (payload) {
    this._settle()

    this._protocol.noiseReceive.send({
      isInitiator: this._isInitiator,
      id: this._id,
      serverAlias: this._serverAlias,
      payload
    })

    return new Promise((resolve, reject) => {
      this._onNoiseReply = onNoiseReceiveReply.bind(this, resolve, reject)
      this._reject = reject
    })
  }

  _close (err) {
    if (this._reject !== null) this._reject(err)
  }

  _settle () {
    if (this._reject !== null) this._reject(new Error('Handshake message replaced'))
    this._onNoiseReply = null
    this._reject = null
  }

  final () {
    return {
      id: this._id,
      isInitiator: this._isInitiator,
      publicKey: this._keyPair.publicKey,
      remoteId: this._remoteId,
      remotePublicKey: this._remotePublicKey,
      holepunchSecret: this._holepunchSecret
    }
  }
}

module.exports = {
  HandshakeProxy
}

function onNoiseSendReply (resolve, reject, message) {
  this._onNoiseReply = null
  this._reject = null

  if (message.remotePublicKey) {
    this._remotePublicKey = message.remotePublicKey
  }

  if (message.complete) {
    this._remoteId = message.remoteId
    this._holepunchSecret = message.holepunchSecret
    if (!this._isInitiator) this._node._handshakes.delete(this._id) // the responder's last step
  }

  resolve(message.payload)
}

function onNoiseReceiveReply (resolve, reject, message) {
  this._onNoiseReply = null
  this._reject = null

  if (message.remotePublicKey) {
    this._remotePublicKey = message.remotePublicKey
  }

  if (message.complete) {
    this._remoteId = message.remoteId
    this._holepunchSecret = message.holepunchSecret
    if (this._isInitiator) this._node._handshakes.delete(this._id) // the initiator's last step
  }

  if (message.payload.length === 0) {
    this._node._handshakes.delete(this._id)

    reject(new Error('Handshake denied'))
    return
  }

  try {
    resolve({ id: message.id, ...decode(noisePayload, message.payload) })
  } catch (err) {
    this._node._handshakes.delete(this._id)

    // A plain error: hyperdht's safetyCatch rethrows a RangeError, and the peer's bytes made it
    reject(new Error('Invalid handshake payload', { cause: err }))
  }
}
