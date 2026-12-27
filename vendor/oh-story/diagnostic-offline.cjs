// Offline guard for the pinned Oh Story diagnostic scripts (MIT, see LICENSE).
// Loaded with `node --require` inside a child process whose only job is to read
// a temporary text file and print JSON findings; it never needs the network.
const net = require('node:net')
const tls = require('node:tls')
const http = require('node:http')
const https = require('node:https')
const dns = require('node:dns')
const dgram = require('node:dgram')
const http2 = require('node:http2')
const deny = () => { throw Object.assign(new Error('diagnostic offline guard: network disabled'), { code: 'NW_OFFLINE_GUARD' }) }
for (const mod of [net, tls, http, https, http2, dgram, dns, dns.promises]) {
  for (const key of ['connect', 'createConnection', 'createServer', 'request', 'get', 'createSocket', 'resolve', 'lookup', 'resolve4', 'resolve6', 'reverse']) {
    if (typeof mod[key] === 'function') mod[key] = deny
  }
}
net.Socket.prototype.connect = deny
net.Server.prototype.listen = deny
globalThis.fetch = deny
globalThis.WebSocket = class { constructor() { deny() } }
require('node:module').syncBuiltinESMExports()
