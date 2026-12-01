// node-forge is CommonJS and fills its exports at runtime, so on native Node.js ESM
// `import * as forge from 'node-forge'` only sees `default`. Hinkal's SDK imports it
// that way, so hinkal.js points that import here, where the members are named.
import forge from 'node-forge'

export const { util, cipher, aes, pki, oids, asn1, md, hmac, pem, random, rsa, pkcs1, pkcs5, mgf, mgf1, pss, jsbn, prng } = forge
export default forge
