// Sprout family board.
//
// The board is the family's shared notice board. It never holds keys and it cannot move money:
//
// 1. Requests. The child asks for money ("20 USD₮ for a school trip"), and parents read and answer here.
// 2. Safe proposals. It speaks the small part of the Safe Transaction Service API that the WDK Safe module
//    (@tetherto/wdk-wallet-multisig-safe) uses to share a SafeOperation between owners: create, read and
//    confirm. The app points the module's `txServiceUrl` at `<board>/safe`. Every signature is checked
//    against the operation hash and the Safe's owners before it is stored, and the module re-checks the hash
//    and the threshold on chain when it executes, so a dishonest board can delay a payment but never forge one.
//
// State lives in memory and, when `stateFile` is set, in a JSON file so a seeded demo survives restarts.

import { readFileSync, writeFileSync, existsSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { SafeAccountV0_2_0 as SafeAccount } from 'abstractionkit'
import { getAddress, recoverAddress, isAddress } from 'ethers'

export class BoardError extends Error {
  constructor (status, message) {
    super(message)
    this.status = status
  }
}

const HASH = /^0x[0-9a-fA-F]{64}$/
const UINT = /^[0-9]+$/

const lower = (address) => address.toLowerCase()

/**
 * @param {object} options
 * @param {bigint} options.chainId - Chain the Safe lives on (42161 for Arbitrum One).
 * @param {{ safeAddress: string, owners: string[], threshold: number, child: string, members: object[] }} options.family
 * @param {string} [options.stateFile] - Where to persist the board. Omit to keep it in memory only.
 * @param {() => number} [options.now]
 */
export function createFamilyBoard ({ chainId, family, stateFile, now = () => Date.now() }) {
  const owners = new Set(family.owners.map(lower))
  const safeAddress = lower(family.safeAddress)

  /** @type {{ requests: object[], operations: Record<string, object> }} */
  let state = { requests: [], operations: {} }
  if (stateFile && existsSync(stateFile)) state = JSON.parse(readFileSync(stateFile, 'utf8'))
  const save = () => { if (stateFile) writeFileSync(stateFile, JSON.stringify(state, null, 2)) }

  const memberName = (address) =>
    family.members.find((m) => lower(m.address) === lower(address))?.name ?? address

  // ── Safe Transaction Service subset ──────────────────────────────────

  function operationHash (op) {
    const userOp = {
      sender: op.userOperation.sender,
      nonce: BigInt(op.userOperation.nonce),
      initCode: op.userOperation.initCode,
      callData: op.userOperation.callData,
      callGasLimit: BigInt(op.userOperation.callGasLimit),
      verificationGasLimit: BigInt(op.userOperation.verificationGasLimit),
      preVerificationGas: BigInt(op.userOperation.preVerificationGas),
      maxFeePerGas: BigInt(op.userOperation.maxFeePerGas),
      maxPriorityFeePerGas: BigInt(op.userOperation.maxPriorityFeePerGas),
      paymasterAndData: op.userOperation.paymasterAndData,
      signature: '0x'
    }
    return SafeAccount.getUserOperationEip712Hash(userOp, chainId, {
      validAfter: 0n,
      validUntil: 0n,
      entrypointAddress: op.entryPoint,
      safe4337ModuleAddress: op.moduleAddress
    })
  }

  /** Returns the owner that signed `hash`, or throws when the signer is not an owner of the family Safe. */
  function ownerOf (hash, signature) {
    let signer
    try {
      signer = recoverAddress(hash, signature)
    } catch {
      throw new BoardError(400, 'Invalid signature')
    }
    if (!owners.has(lower(signer))) throw new BoardError(403, 'Signer is not an owner of this Safe')
    return getAddress(signer)
  }

  function addSafeOperation (safe, body) {
    if (lower(safe) !== safeAddress) throw new BoardError(404, 'Unknown Safe')
    for (const key of ['nonce', 'callGasLimit', 'verificationGasLimit', 'preVerificationGas', 'maxFeePerGas', 'maxPriorityFeePerGas']) {
      if (!UINT.test(String(body[key]))) throw new BoardError(400, `${key} must be an unsigned integer`)
    }
    if (!isAddress(body.entryPoint) || !isAddress(body.moduleAddress)) throw new BoardError(400, 'entryPoint and moduleAddress must be addresses')

    const op = {
      entryPoint: body.entryPoint,
      moduleAddress: body.moduleAddress,
      userOperation: {
        sender: getAddress(safe),
        nonce: String(body.nonce),
        // The Safe service answers with null for empty bytes. The module hashes what it gets back, so the
        // board stores '0x' instead, which is what the proposer hashed.
        initCode: body.initCode ?? '0x',
        callData: body.callData,
        callGasLimit: String(body.callGasLimit),
        verificationGasLimit: String(body.verificationGasLimit),
        preVerificationGas: String(body.preVerificationGas),
        maxFeePerGas: String(body.maxFeePerGas),
        maxPriorityFeePerGas: String(body.maxPriorityFeePerGas),
        paymasterAndData: body.paymasterAndData ?? '0x',
        signature: body.signature,
        ethereumTxHash: null
      }
    }
    const hash = operationHash(op)
    if (state.operations[hash]) throw new BoardError(400, 'SafeOperation already exists')

    const owner = ownerOf(hash, body.signature)
    state.operations[hash] = {
      ...op,
      safeOperationHash: hash,
      created: new Date(now()).toISOString(),
      confirmations: [{ owner, signature: body.signature, created: new Date(now()).toISOString() }]
    }
    save()
    return null
  }

  function getSafeOperation (hash) {
    const op = state.operations[hash]
    if (!op) throw new BoardError(404, 'Not found.')
    return { ...op, preparedSignature: null }
  }

  function confirmSafeOperation (hash, body) {
    const op = state.operations[hash]
    if (!op) throw new BoardError(404, 'Not found.')
    const owner = ownerOf(hash, body?.signature)
    if (op.confirmations.some((c) => lower(c.owner) === lower(owner))) throw new BoardError(400, 'Owner already confirmed')
    op.confirmations.push({ owner, signature: body.signature, created: new Date(now()).toISOString() })
    save()
    return null
  }

  // ── Family requests ──────────────────────────────────────────────────

  function view (request) {
    const op = request.proposalId ? state.operations[request.proposalId] : null
    const approvals = op ? op.confirmations.map((c) => ({ address: c.owner, name: memberName(c.owner), at: c.created })) : []
    let status = request.status
    if (status === 'pending' && op) status = request.executionHash ? 'paid' : 'approving'
    return { ...request, status, approvals, threshold: family.threshold }
  }

  function find (id) {
    const request = state.requests.find((r) => r.id === id)
    if (!request) throw new BoardError(404, 'Request not found')
    return request
  }

  function createRequest (body) {
    if (!UINT.test(String(body?.amount)) || BigInt(body.amount) === 0n) throw new BoardError(400, 'amount must be a positive integer in base units')
    const reason = String(body.reason ?? '').trim().slice(0, 80)
    if (!reason) throw new BoardError(400, 'reason is required')
    const kind = body.kind === 'allowance' ? 'allowance' : 'request'
    const request = {
      id: randomUUID(),
      kind,
      amount: String(body.amount),
      reason,
      to: family.child,
      // A seeded history entry may carry its own time; a live request is stamped now.
      createdAt: Number.isFinite(body.createdAt) ? body.createdAt : now(),
      status: 'pending',
      proposalId: null,
      executionHash: null,
      rejectedBy: null,
      note: null
    }
    state.requests.push(request)
    save()
    return view(request)
  }

  function linkProposal (id, body) {
    const request = find(id)
    if (request.status !== 'pending') throw new BoardError(409, 'Request is closed')
    if (!HASH.test(body?.proposalId) || !state.operations[body.proposalId]) throw new BoardError(400, 'Unknown proposalId')
    request.proposalId = body.proposalId
    save()
    return view(request)
  }

  function markPaid (id, body) {
    const request = find(id)
    if (!request.proposalId) throw new BoardError(409, 'Request has no proposal')
    const op = state.operations[request.proposalId]
    if (op.confirmations.length < family.threshold) throw new BoardError(409, 'Not enough approvals')
    request.executionHash = String(body?.executionHash ?? '')
    if (Number.isFinite(body?.paidAt)) request.paidAt = body.paidAt
    else request.paidAt = now()
    op.userOperation.ethereumTxHash = request.executionHash
    save()
    return view(request)
  }

  function reject (id, body) {
    const request = find(id)
    if (request.status !== 'pending' || request.executionHash) throw new BoardError(409, 'Request is closed')
    if (!body?.by || !owners.has(lower(body.by))) throw new BoardError(403, 'Only a parent can turn down a request')
    request.status = 'declined'
    request.rejectedBy = memberName(body.by)
    request.note = body.note ? String(body.note).slice(0, 120) : null
    request.closedAt = now()
    save()
    return view(request)
  }

  function listRequests () {
    return [...state.requests].sort((a, b) => b.createdAt - a.createdAt).map(view)
  }

  // ── HTTP ─────────────────────────────────────────────────────────────

  async function readBody (req) {
    let raw = ''
    for await (const chunk of req) raw += chunk
    if (!raw) return {}
    try { return JSON.parse(raw) } catch { throw new BoardError(400, 'Body must be JSON') }
  }

  const send = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json', 'access-control-allow-origin': '*' })
    res.end(body === null ? '' : JSON.stringify(body))
  }

  async function handle (req, res) {
    const url = new URL(req.url, 'http://localhost')
    const path = url.pathname
    const parts = path.split('/').filter(Boolean)
    try {
      if (req.method === 'OPTIONS') {
        res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'GET,POST' })
        return res.end()
      }
      if (req.method === 'GET' && path === '/health') return send(res, 200, { ok: true })
      if (req.method === 'GET' && path === '/family') return send(res, 200, family)

      // /safe/v1/safes/:safe/safe-operations/
      if (parts[0] === 'safe' && parts[1] === 'v1') {
        if (req.method === 'POST' && parts[2] === 'safes' && parts[4] === 'safe-operations' && parts.length === 5) {
          return send(res, 201, addSafeOperation(parts[3], await readBody(req)))
        }
        if (parts[2] === 'safe-operations' && HASH.test(parts[3] ?? '')) {
          if (req.method === 'GET' && parts.length === 4) return send(res, 200, getSafeOperation(parts[3]))
          if (req.method === 'GET' && parts[4] === 'confirmations') {
            const results = getSafeOperation(parts[3]).confirmations
            return send(res, 200, { count: results.length, results })
          }
          if (req.method === 'POST' && parts[4] === 'confirmations') return send(res, 201, confirmSafeOperation(parts[3], await readBody(req)))
        }
      }

      if (parts[0] === 'requests') {
        if (req.method === 'GET' && parts.length === 1) return send(res, 200, listRequests())
        if (req.method === 'POST' && parts.length === 1) return send(res, 201, createRequest(await readBody(req)))
        if (req.method === 'GET' && parts.length === 2) return send(res, 200, view(find(parts[1])))
        if (req.method === 'POST' && parts[2] === 'proposal') return send(res, 200, linkProposal(parts[1], await readBody(req)))
        if (req.method === 'POST' && parts[2] === 'paid') return send(res, 200, markPaid(parts[1], await readBody(req)))
        if (req.method === 'POST' && parts[2] === 'reject') return send(res, 200, reject(parts[1], await readBody(req)))
      }
      return send(res, 404, { detail: 'Not found.' })
    } catch (error) {
      if (error instanceof BoardError) return send(res, error.status, { detail: error.message })
      console.error(`${req.method} ${path} failed:`, error)
      return send(res, 500, { detail: 'Board error' })
    }
  }

  return { handle, state: () => state }
}
