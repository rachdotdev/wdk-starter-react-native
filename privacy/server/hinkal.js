// The Private send screen's backend: the article's Hinkal flow behind four calls.
//   GET  /hinkal/status          address, balances and stuck funds
//   POST /hinkal/send            privateSend() of HINKAL_DEMO_AMOUNT to HINKAL_RECIPIENT
//   GET  /hinkal/send-status     getSendStatus(scheduleId)
//   POST /hinkal/recover         withdrawStuckUtxos() back to the sender
//
// Hinkal has no testnet: this moves REAL funds on the chain HINKAL_RPC_URL points to
// (Arbitrum One by default). The amount is fixed by the server and capped by
// HINKAL_MAX_AMOUNT, so the app can't ask for more.
//
// Hinkal's SDK doesn't load as native ESM on Node.js 22 (it does on Node.js 26),
// so the module is imported lazily: the Bermuda routes keep working either way.
import { createRequire, registerHooks } from 'node:module'
import { InputError, parseUnits, formatUnits } from './bermuda.js'

// @hinkal/common is bundled by Rolldown, whose ESM output calls a global `require`
// for Node built-ins such as "path". Native ESM has none, so give it one.
globalThis.require ??= createRequire(import.meta.url)

// It also does `import * as forge from 'node-forge'`, which only works through a
// bundler. Point that import at a shim with named exports (see node-forge-esm.js).
const forgeShim = new URL('./node-forge-esm.js', import.meta.url).href
registerHooks({
  resolve (specifier, context, nextResolve) {
    if (specifier === 'node-forge' && context.parentURL?.includes('/@hinkal/')) {
      return { url: forgeShim, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  }
})

const ARBITRUM_USDT0 = '0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9' // USD₮0 on Arbitrum One (6 decimals)

export function createHinkalService ({
  seedPhrase = process.env.HINKAL_SEED_PHRASE,
  provider = process.env.HINKAL_RPC_URL || 'https://arb1.arbitrum.io/rpc',
  token = process.env.HINKAL_TOKEN || ARBITRUM_USDT0,
  symbol = process.env.HINKAL_TOKEN_SYMBOL || 'USD₮0',
  decimals = Number(process.env.HINKAL_TOKEN_DECIMALS || 6),
  recipient = process.env.HINKAL_RECIPIENT,
  amount = process.env.HINKAL_DEMO_AMOUNT || '1',
  maxAmount = process.env.HINKAL_MAX_AMOUNT || '2',
  explorer = process.env.HINKAL_EXPLORER || 'https://arbiscan.io'
} = {}) {
  const enabled = Boolean(seedPhrase && recipient)
  const units = parseUnits(amount, decimals)
  if (units > parseUnits(maxAmount, decimals)) {
    throw new Error(`HINKAL_DEMO_AMOUNT (${amount}) is above HINKAL_MAX_AMOUNT (${maxAmount})`)
  }

  let session
  const open = () => {
    if (!enabled) throw new InputError('Hinkal isn\'t set up: set HINKAL_SEED_PHRASE and HINKAL_RECIPIENT in privacy/server/.env')
    session ??= (async () => {
      const { default: WalletManagerEvmHinkal } = await import('@hinkal/wdk-wallet-evm-hinkal')
      const wallet = new WalletManagerEvmHinkal(seedPhrase, { provider })
      const account = await wallet.getAccount(0)
      return { wallet, account }
    })().catch((error) => {
      session = undefined
      throw error
    })
    return session
  }

  // One private send or recovery at a time.
  let queue = Promise.resolve()
  const serial = (fn) => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }

  const fmt = (value, d = decimals) => ({ units: value, formatted: formatUnits(value, d) })

  async function getStatus () {
    if (!enabled) return { enabled: false }
    const { account } = await open()
    const [address, network, eth, balance, stuck] = await Promise.all([
      account.getAddress(),
      account._provider.getNetwork(),
      account.getBalance(),
      account.getTokenBalance(token),
      account.stuckUtxoBalances()
    ])
    return {
      enabled: true,
      network: { chainId: Number(network.chainId), explorer },
      token: { address: token, symbol, decimals },
      amount: fmt(units),
      sender: { address, eth: fmt(eth, 18), balance: fmt(balance) },
      recipient,
      stuck: stuck
        .filter(s => s.balance > 0n)
        .map(s => ({ token: s.token, balance: fmt(s.balance) }))
    }
  }

  // The article's privateSend(): deposit now, private withdrawal to the recipient later.
  const send = () => serial(async () => {
    const { account } = await open()
    const { depositTxHash, scheduleId } = await account.privateSend({ token, recipient, amount: units })
    return { depositTxHash, scheduleId, explorerUrl: `${explorer}/tx/${depositTxHash}` }
  })

  async function sendStatus ({ scheduleId }) {
    if (!scheduleId) throw new InputError('scheduleId is required')
    const { account } = await open()
    const status = await account.getSendStatus(String(scheduleId))
    return {
      scheduleId: status.scheduleId,
      transactions: status.transactions.map(t => ({
        status: t.status,
        scheduledTime: t.scheduledTime,
        txHash: t.txHash,
        explorerUrl: t.txHash ? `${explorer}/tx/${t.txHash}` : null
      }))
    }
  }

  // The article's recovery: stuck funds go back to this account's own address.
  const recover = () => serial(async () => {
    const { account } = await open()
    const { hashes } = await account.withdrawStuckUtxos({ token })
    return { hashes, explorerUrls: hashes.map(h => `${explorer}/tx/${h}`) }
  })

  return {
    enabled,
    getStatus,
    send,
    sendStatus,
    recover,
    dispose: () => session?.then(({ wallet }) => wallet.dispose()).catch(() => {})
  }
}
