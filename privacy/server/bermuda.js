// The Privacy screen's backend: the article's Bermuda flow on Plasma testnet,
// behind four calls. Accounts and addresses are the article's:
//   publicAccount  getAccount(0)            pays gas and funds the shield step
//   you            getBermudaAccount(0, 0) shielded account that shields and pays
//   designer       getBermudaAccount(0, 1) shielded recipient that withdraws
//   fresh          getAccount(7)           unused public address for withdrawals
//
// The demo uses USD₮0 when the wallet holds any. With only XPL it shields the
// native currency (NATIVE_DEPOSIT_TOKEN), which the pool holds as WXPL, so pay
// and withdraw then move WXPL.
import WalletManagerBermuda, { NATIVE_DEPOSIT_TOKEN } from '@bermuda/wdk-wallet-evm-bermuda'

export const USDT0 = '0x502012b361AebCE43b26Ec812B74D9a51dB4D412' // USD₮0 on Plasma testnet (6 decimals)
export const BERMUDA_POOL = '0xa1F6bB903B994d4eeBE77867947EaE422D2D34DB' // Bermuda pool on Plasma testnet
export const EXPLORER = 'https://testnet.plasmascan.to'

export class InputError extends Error {}

const TOKENS = {
  usdt0: { symbol: 'USD₮0', decimals: 6 },
  xpl: { symbol: 'XPL', decimals: 18 }
}

export function parseUnits (value, decimals) {
  const text = String(value ?? '').trim()
  if (!/^\d+(\.\d+)?$/.test(text)) throw new InputError(`Invalid amount: ${text || '(empty)'}`)
  const [whole, fraction = ''] = text.split('.')
  if (fraction.length > decimals) throw new InputError(`Too many decimals for this token: ${text}`)
  const units = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(fraction.padEnd(decimals, '0') || '0')
  if (units <= 0n) throw new InputError('Amount must be above zero')
  return units
}

export function formatUnits (units, decimals) {
  const negative = units < 0n
  const abs = negative ? -units : units
  const base = 10n ** BigInt(decimals)
  const fraction = (abs % base).toString().padStart(decimals, '0').replace(/0+$/, '')
  return `${negative ? '-' : ''}${abs / base}${fraction ? `.${fraction}` : ''}`
}

export function createPrivacyService ({
  seedPhrase = process.env.SEED_PHRASE,
  provider = process.env.PLASMA_TESTNET_RPC || 'https://testnet-rpc.plasma.to',
  amounts = (process.env.DEMO_AMOUNTS || '1,0.5,0.25').split(',').map(s => s.trim())
} = {}) {
  if (!seedPhrase) throw new Error('SEED_PHRASE is not set (testnet-only seed, see .env.example)')

  const wallet = new WalletManagerBermuda(seedPhrase, {
    provider,
    transactionMaxFee: 100_000_000_000_000n // caps public EVM transactions at 0.0001 XPL, as in the article
  })

  const accounts = (async () => {
    const publicAccount = await wallet.getAccount(0)
    const you = await wallet.getBermudaAccount(0, 0)
    const designer = await wallet.getBermudaAccount(0, 1)
    const fresh = await wallet.getAccount(7)
    const wxpl = you._bermuda?.config?.wrappedNativeToken
    return { publicAccount, you, designer, fresh, wxpl }
  })()

  // Proofs are heavy and every step spends notes the next one reads: one at a time.
  let queue = Promise.resolve()
  const serial = (fn) => {
    const run = queue.then(fn, fn)
    queue = run.catch(() => {})
    return run
  }

  const [shieldAmount, payAmount, withdrawAmount] = amounts

  async function readBalances () {
    const { publicAccount, you, designer, fresh, wxpl } = await accounts
    const [xpl, usdt0, youUsdt0, youWxpl, designerUsdt0, designerWxpl, freshUsdt0, freshWxpl] = await Promise.all([
      publicAccount.getBalance(),
      publicAccount.getTokenBalance(USDT0),
      you.getTokenBalance(USDT0),
      wxpl ? you.getTokenBalance(wxpl) : 0n,
      designer.getTokenBalance(USDT0),
      wxpl ? designer.getTokenBalance(wxpl) : 0n,
      fresh.getTokenBalance(USDT0),
      wxpl ? fresh.getTokenBalance(wxpl) : 0n
    ])
    // USD₮0 when there is any to work with, otherwise the native currency.
    const mode = usdt0 > 0n || youUsdt0 > 0n || designerUsdt0 > 0n ? 'usdt0' : 'xpl'
    return { xpl, usdt0, youUsdt0, youWxpl, designerUsdt0, designerWxpl, freshUsdt0, freshWxpl, mode }
  }

  async function getBalances () {
    const { publicAccount, you, designer, fresh } = await accounts
    const b = await readBalances()
    const token = TOKENS[b.mode]
    const fmt = (units, decimals = token.decimals) => ({ units, formatted: formatUnits(units, decimals) })
    const usdt0Mode = b.mode === 'usdt0'
    return {
      network: { name: 'Plasma testnet', chainId: 9746, explorer: EXPLORER },
      mode: b.mode,
      token: { ...token, shieldedSymbol: usdt0Mode ? 'USD₮0' : 'WXPL' },
      amounts: { shield: shieldAmount, pay: payAmount, withdraw: withdrawAmount },
      public: {
        address: await publicAccount.getAddress(),
        xpl: fmt(b.xpl, 18),
        usdt0: fmt(b.usdt0, 6)
      },
      you: { address: you.getAddress(), balance: fmt(usdt0Mode ? b.youUsdt0 : b.youWxpl) },
      designer: { address: designer.getAddress(), balance: fmt(usdt0Mode ? b.designerUsdt0 : b.designerWxpl) },
      fresh: { address: await fresh.getAddress(), balance: fmt(usdt0Mode ? b.freshUsdt0 : b.freshWxpl) }
    }
  }

  const result = async (hash) => {
    const { publicAccount } = await accounts
    const receipt = await publicAccount.waitForTransaction(hash)
    return { hash, success: receipt?.success ?? null, explorerUrl: `${EXPLORER}/tx/${hash}` }
  }

  // Step 5: shield into our own Bermuda account.
  const shield = ({ amount = shieldAmount } = {}) => serial(async () => {
    const { publicAccount, you } = await accounts
    const { mode } = await readBalances()
    if (mode === 'xpl') {
      const units = parseUnits(amount, 18)
      return { mode, approval: null, ...(await result(await you.deposit({ token: NATIVE_DEPOSIT_TOKEN, amount: units }))) }
    }
    const units = parseUnits(amount, 6)
    const allowance = units + units / 10n // the amount plus room for deposit fees, as in the article
    const approval = await publicAccount.approve({ token: USDT0, spender: BERMUDA_POOL, amount: allowance })
    await publicAccount.waitForTransaction(approval.hash)
    return { mode, approval: approval.hash, ...(await result(await you.deposit({ token: USDT0, amount: units }))) }
  })

  // Step 6: pay the designer privately, with an encrypted memo.
  const pay = ({ amount = payAmount, memo = 'Invoice 42' } = {}) => serial(async () => {
    const { you, designer, wxpl } = await accounts
    const { mode } = await readBalances()
    const token = mode === 'usdt0' ? USDT0 : wxpl
    const units = parseUnits(amount, TOKENS[mode].decimals)
    const hash = await you.transfer({ token, to: designer.getAddress(), amount: units, memo: String(memo).slice(0, 64) })
    return { mode, ...(await result(hash)) }
  })

  // Step 7: the designer withdraws to a fresh public address.
  const withdraw = ({ amount = withdrawAmount } = {}) => serial(async () => {
    const { designer, fresh, wxpl } = await accounts
    const { mode } = await readBalances()
    const token = mode === 'usdt0' ? USDT0 : wxpl
    const units = parseUnits(amount, TOKENS[mode].decimals)
    const hash = await designer.withdraw({ token, amount: units, to: await fresh.getAddress() })
    return { mode, ...(await result(hash)) }
  })

  return { getBalances, shield, pay, withdraw, dispose: () => wallet.dispose() }
}
