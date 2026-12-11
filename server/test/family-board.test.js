// Drives the real WDK Safe module (propose → approve → execute) against the family board. Only the calls
// that need a chain or a bundler are stubbed: owners, threshold, building the UserOperation and sending it.
// Hashing, signing, the coordinator HTTP calls and signature aggregation are the module's own code.

import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Wallet } from 'ethers'
import { WalletAccountMultisigSafe } from '@tetherto/wdk-wallet-multisig-safe'
import { createFamilyBoard } from '../family-board.js'

const SAFE = '0x5f0a6c3a3e1e1e4bd0b2a4c1df5a9c3b2e7fc3d2'
const ENTRY_POINT = '0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789'
const CHAIN_ID = 42161n

const mnemonics = [Wallet.createRandom().mnemonic.phrase, Wallet.createRandom().mnemonic.phrase, Wallet.createRandom().mnemonic.phrase]

let nonce = 7
let server, base, parent1, parent2, outsider, family, sent

function account (mnemonic, owners) {
  const acct = new WalletAccountMultisigSafe(mnemonic, "0'/0/0", {
    provider: 'http://127.0.0.1:1',
    bundlerUrl: 'http://127.0.0.1:1',
    chainId: CHAIN_ID,
    txServiceUrl: `${base}/safe`,
    safeOptions: { safeAddress: SAFE },
    useNativeCoins: true
  })
  acct.validateSignerIsOwner = async () => {
    if (!owners().includes((await acct.getSignerAddress()).toLowerCase())) throw new Error('not an owner')
  }
  acct.getThreshold = async () => 2
  acct.getOwners = async () => owners()
  acct.getAddress = async () => SAFE
  acct._createSafeOperation = async () => ({
    userOp: {
      sender: SAFE,
      nonce: BigInt(nonce++),
      initCode: '0x',
      callData: '0xa9059cbb00000000000000000000000011111111111111111111111111111111111111110000000000000000000000000000000000000000000000000000000001312d00',
      callGasLimit: 100000n,
      verificationGasLimit: 200000n,
      preVerificationGas: 50000n,
      maxFeePerGas: 10000000n,
      maxPriorityFeePerGas: 1000000n,
      paymasterAndData: '0x',
      signature: '0x'
    }
  })
  acct._getExecutionFee = async () => 0n
  acct._sendUserOperation = async (userOp) => { sent = userOp; return '0xexecuted' }
  return acct
}

before(async () => {
  const signer = (m) => new WalletAccountMultisigSafe(m, "0'/0/0", { provider: 'http://127.0.0.1:1', bundlerUrl: 'x', chainId: CHAIN_ID, safeOptions: { safeAddress: SAFE }, useNativeCoins: true }).getSignerAddress()
  const [a1, a2, a3] = await Promise.all(mnemonics.map(signer))
  family = {
    chainId: '42161',
    safeAddress: SAFE,
    owners: [a1, a2],
    threshold: 2,
    child: '0x1111111111111111111111111111111111111111',
    members: [{ role: 'parent1', name: 'Parent 1', address: a1 }, { role: 'parent2', name: 'Parent 2', address: a2 }]
  }
  const board = createFamilyBoard({ chainId: CHAIN_ID, family })
  server = createServer(board.handle)
  await new Promise((resolve) => server.listen(0, resolve))
  base = `http://127.0.0.1:${server.address().port}`
  const owners = () => family.owners.map((o) => o.toLowerCase())
  parent1 = account(mnemonics[0], owners)
  parent2 = account(mnemonics[1], owners)
  outsider = account(mnemonics[2], () => [...owners(), a3.toLowerCase()])
})

after(() => server.close())

const json = (path, body) => fetch(`${base}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {}).then(async (r) => ({ status: r.status, body: await r.json().catch(() => null) }))

test('a child request is paid only after both parents sign through the WDK Safe module', async () => {
  const created = await json('/requests', { amount: '20000000', reason: 'School trip' })
  assert.equal(created.status, 201)
  assert.equal(created.body.status, 'pending')

  const proposal = await parent1.proposeTransfer({ token: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', recipient: family.child, amount: 20000000n })
  assert.equal(proposal.confirmations, 1)
  const linked = await json(`/requests/${created.body.id}/proposal`, { proposalId: proposal.proposalId })
  assert.equal(linked.body.status, 'approving')
  assert.deepEqual(linked.body.approvals.map((a) => a.name), ['Parent 1'])

  await assert.rejects(parent1.executeProposal(proposal.proposalId), /Not enough confirmations: 1\/2/)
  assert.equal((await json(`/requests/${created.body.id}/paid`, { executionHash: '0x1' })).status, 409)

  const approval = await parent2.approveProposal(proposal.proposalId)
  assert.equal(approval.confirmations, 2)

  const result = await parent2.executeProposal(proposal.proposalId)
  assert.equal(result.hash, '0xexecuted')
  // The aggregated signature holds both owners' 65-byte signatures after the 12-byte validity window.
  assert.equal((sent.signature.length - 2) / 2, 12 + 65 * 2)

  const paid = await json(`/requests/${created.body.id}/paid`, { executionHash: result.hash })
  assert.equal(paid.body.status, 'paid')
  assert.deepEqual(paid.body.approvals.map((a) => a.name), ['Parent 1', 'Parent 2'])
  assert.equal((await parent1.getProposal(proposal.proposalId)).status, 'executed')
})

test('the board refuses signatures from anyone who is not an owner', async () => {
  const before = Object.keys((await json('/requests')).body).length
  await assert.rejects(outsider.proposeTransfer({ token: '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', recipient: family.child, amount: 1n }), /not an owner/i)
  assert.equal(Object.keys((await json('/requests')).body).length, before)
})

test('a parent can turn a request down, and a declined request cannot be paid', async () => {
  const created = await json('/requests', { amount: '15000000', reason: 'New game' })
  assert.equal((await json(`/requests/${created.body.id}/reject`, { by: '0x2222222222222222222222222222222222222222' })).status, 403)
  const declined = await json(`/requests/${created.body.id}/reject`, { by: family.owners[0], note: 'Let’s save for it' })
  assert.equal(declined.body.status, 'declined')
  assert.equal(declined.body.rejectedBy, 'Parent 1')
  assert.equal((await json(`/requests/${created.body.id}/proposal`, { proposalId: '0x' + '0'.repeat(64) })).status, 409)
})
