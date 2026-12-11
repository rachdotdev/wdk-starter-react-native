// Sets up the Sprout family on the local copy of Arbitrum One that up.sh starts.
//
//   node seed.mjs family   Makes three demo wallets (Parent 1, Parent 2, Child), works out the family Safe's
//                          address (2 of 2: both parents), and writes .state/family.json plus ../.env.local
//                          for the app. Runs offline; safe to repeat (keeps the wallets it already made).
//   node seed.mjs fund     Needs the chain, bundler and board running. Gives the Safe and the child USD₮0,
//                          then makes the history (an allowance, a paid request, a declined one) with real
//                          Safe operations signed by both parents through the WDK Safe module.
//
// Everything here happens on a local fork: no real funds move.

import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Wallet, JsonRpcProvider, Contract, parseEther } from 'ethers'
import WalletManagerMultisigSafe, { WalletAccountReadOnlyMultisigSafe } from '@tetherto/wdk-wallet-multisig-safe'

const here = dirname(fileURLToPath(import.meta.url))
const stateDir = join(here, '.state')
mkdirSync(stateDir, { recursive: true })

const RPC = process.env.DEMO_RPC_URL || 'http://127.0.0.1:8545'
const BUNDLER = process.env.DEMO_BUNDLER_URL || 'http://127.0.0.1:4337'
const BOARD = process.env.DEMO_BOARD_URL || 'http://127.0.0.1:8788'
const CHAIN_ID = 42161n
const USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9'
// Aave's aArbUSDT holds plenty of USD₮0 on Arbitrum One. On the fork we borrow its identity to hand out
// demo balances; nothing leaves the real chain.
const USDT0_HOLDER = process.env.DEMO_USDT0_HOLDER || '0x6ab707Aca953eDAeFBc4fD23bA73294241490620'
const CHILD_NAME = process.env.DEMO_CHILD_NAME || 'Maya'

const usdt = (n) => BigInt(Math.round(n * 1_000_000))
const DAY = 24 * 60 * 60 * 1000

function seeds () {
  const file = join(stateDir, 'seeds.json')
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'))
  const made = {
    parent1: Wallet.createRandom().mnemonic.phrase,
    parent2: Wallet.createRandom().mnemonic.phrase,
    child: Wallet.createRandom().mnemonic.phrase
  }
  writeFileSync(file, JSON.stringify(made, null, 2))
  return made
}

// m/44'/60'/0'/0/0: the address both the 7702 wallet and the Safe module's owner signer use.
const addressOf = (mnemonic) => Wallet.fromPhrase(mnemonic).address

function safeConfig (owners) {
  return {
    provider: RPC,
    bundlerUrl: BUNDLER,
    chainId: CHAIN_ID,
    txServiceUrl: `${BOARD}/safe`,
    safeOptions: { owners, threshold: 2 },
    useNativeCoins: true
  }
}

async function family () {
  const s = seeds()
  const members = [
    { role: 'parent1', label: 'Parent 1', name: 'Parent 1', address: addressOf(s.parent1) },
    { role: 'parent2', label: 'Parent 2', name: 'Parent 2', address: addressOf(s.parent2) },
    { role: 'child', label: 'Child', name: CHILD_NAME, address: addressOf(s.child) }
  ]
  const owners = [members[0].address, members[1].address]
  const safeAddress = await new WalletAccountReadOnlyMultisigSafe(safeConfig(owners)).getAddress()

  const fam = { chainId: CHAIN_ID.toString(), safeAddress, owners, threshold: 2, child: members[2].address, members }
  writeFileSync(join(stateDir, 'family.json'), JSON.stringify(fam, null, 2))

  // Expo reads .env.local after .env, so these win over the starter's values for this build only.
  const env = {
    EXPO_PUBLIC_SPROUT_FAMILY: '1',
    EXPO_PUBLIC_SPROUT_SHOW_TOUCHES: '1',
    EXPO_PUBLIC_FAMILY_BOARD_URL: BOARD,
    EXPO_PUBLIC_FAMILY_SAFE_ADDRESS: safeAddress,
    EXPO_PUBLIC_FAMILY_BUNDLER_URL: BUNDLER,
    EXPO_PUBLIC_FAMILY_PARENT1_ADDRESS: members[0].address,
    EXPO_PUBLIC_FAMILY_PARENT2_ADDRESS: members[1].address,
    EXPO_PUBLIC_FAMILY_CHILD_ADDRESS: members[2].address,
    EXPO_PUBLIC_FAMILY_CHILD_NAME: CHILD_NAME,
    EXPO_PUBLIC_EVM_ARBITRUM_PROVIDER: RPC,
    EXPO_PUBLIC_EVM_ARBITRUM_BUNDLER_URL: BUNDLER,
    EXPO_PUBLIC_EVM_ARBITRUM_PAYMASTER_URL: '',
    EXPO_PUBLIC_EVM_ARBITRUM_PAYMASTER_ADDRESS: '',
    EXPO_PUBLIC_SPROUT_DEMO_SEED_PARENT1: s.parent1,
    EXPO_PUBLIC_SPROUT_DEMO_SEED_PARENT2: s.parent2,
    EXPO_PUBLIC_SPROUT_DEMO_SEED_CHILD: s.child
  }
  const lines = ['# Written by demo/seed.mjs for the local Sprout demo. Local fork only: never fund these wallets.']
  for (const [k, v] of Object.entries(env)) lines.push(`${k}=${v}`)
  writeFileSync(join(here, '..', '.env.local'), lines.join('\n') + '\n')

  console.log(`Family Safe ${safeAddress} (owners ${owners.join(', ')}, 2 of 2)`)
  console.log(`Child ${CHILD_NAME} ${members[2].address}`)
  console.log('Wrote demo/.state/family.json and .env.local')
}

async function rpc (method, params) {
  const response = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })
  const json = await response.json()
  if (json.error) throw new Error(`${method}: ${json.error.message}`)
  return json.result
}

async function boardPost (path, body) {
  const response = await fetch(`${BOARD}${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const json = await response.json().catch(() => null)
  if (!response.ok) throw new Error(`board ${path}: ${json?.detail ?? response.status}`)
  return json
}

async function waitForUserOp (hash) {
  for (let i = 0; i < 60; i++) {
    const response = await fetch(BUNDLER, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getUserOperationReceipt', params: [hash] }) })
    const { result } = await response.json()
    if (result) {
      if (!result.success) throw new Error(`UserOperation ${hash} reverted`)
      return result
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`UserOperation ${hash} not mined`)
}

async function fund () {
  const s = seeds()
  const fam = JSON.parse(readFileSync(join(stateDir, 'family.json'), 'utf8'))
  const provider = new JsonRpcProvider(RPC, Number(CHAIN_ID), { staticNetwork: true })
  const token = new Contract(USDT0, ['function transfer(address,uint256) returns (bool)', 'function balanceOf(address) view returns (uint256)'], provider)

  // Gas: the Safe pays for its own operations in ETH. Parents and child get a little ETH too.
  await rpc('anvil_setBalance', [fam.safeAddress, '0x' + parseEther('1').toString(16)])
  for (const m of fam.members) await rpc('anvil_setBalance', [m.address, '0x' + parseEther('0.1').toString(16)])

  // USD₮0: 300 into the Family Safe, 4.50 already in Maya's Spend wallet.
  await rpc('anvil_impersonateAccount', [USDT0_HOLDER])
  await rpc('anvil_setBalance', [USDT0_HOLDER, '0x' + parseEther('1').toString(16)])
  const holder = await provider.getSigner(USDT0_HOLDER)
  await (await token.connect(holder).transfer(fam.safeAddress, usdt(300))).wait()
  await (await token.connect(holder).transfer(fam.child, usdt(4.5))).wait()
  await rpc('anvil_stopImpersonatingAccount', [USDT0_HOLDER])

  const config = safeConfig(fam.owners)
  const parent1 = await new WalletManagerMultisigSafe(s.parent1, config).getAccount(0)
  const parent2 = await new WalletManagerMultisigSafe(s.parent2, config).getAccount(0)
  if ((await parent1.getAddress()).toLowerCase() !== fam.safeAddress.toLowerCase()) throw new Error('Safe address mismatch: run `node seed.mjs family` again')

  const now = Date.now()
  const history = [
    { kind: 'allowance', amount: 10, reason: 'Weekly allowance', at: now - 6 * DAY, pay: true },
    { kind: 'request', amount: 8, reason: 'Book fair', at: now - 3 * DAY, pay: true },
    { kind: 'request', amount: 15, reason: 'Video game skin', at: now - 1 * DAY, pay: false }
  ]

  for (const item of history) {
    const request = await boardPost('/requests', { kind: item.kind, amount: usdt(item.amount).toString(), reason: item.reason, createdAt: item.at })
    if (!item.pay) {
      await boardPost(`/requests/${request.id}/reject`, { by: fam.owners[1], note: 'Let’s save up for this one' })
      console.log(`History: ${item.reason} declined by Parent 2`)
      continue
    }
    // Parent 1 proposes and signs (1 of 2); Parent 2 signs (2 of 2) and executes. The first one also deploys the Safe.
    const proposal = await parent1.proposeTransfer({ token: USDT0, recipient: fam.child, amount: usdt(item.amount) })
    await boardPost(`/requests/${request.id}/proposal`, { proposalId: proposal.proposalId })
    await parent2.approveProposal(proposal.proposalId)
    const { hash } = await parent2.executeProposal(proposal.proposalId)
    await waitForUserOp(hash)
    await boardPost(`/requests/${request.id}/paid`, { executionHash: hash, paidAt: item.at + 20 * 60 * 1000 })
    console.log(`History: ${item.reason} paid (${hash})`)
  }

  const fmt = (v) => (Number(v) / 1e6).toFixed(2)
  console.log(`Family Safe: ${fmt(await token.balanceOf(fam.safeAddress))} USD₮0 · ${CHILD_NAME}: ${fmt(await token.balanceOf(fam.child))} USD₮0`)
  parent1.dispose()
  parent2.dispose()
}

const step = process.argv[2]
if (step === 'family') await family()
else if (step === 'fund') await fund()
else {
  console.error('Usage: node seed.mjs family|fund')
  process.exit(1)
}
