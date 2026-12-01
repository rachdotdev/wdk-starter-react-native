import WalletManagerBermuda from '@bermuda/wdk-wallet-evm-bermuda'

// Only for development and testing. Use a testnet-only seed phrase.
const wallet = new WalletManagerBermuda(process.env.SEED_PHRASE, {
  provider: process.env.PLASMA_TESTNET_RPC, // Plasma testnet, chain ID 9746
  transactionMaxFee: 100_000_000_000_000n // caps public EVM transactions (approvals, deposits) at 0.0001 XPL
})

// The public EVM account: same address as WalletManagerEvm gives for this seed
const publicAccount = await wallet.getAccount(0)

// Its shielded twin: Bermuda account 0 of EVM account 0
const shielded = await wallet.getBermudaAccount(0, 0)

console.log('Public address:', await publicAccount.getAddress())
console.log('Shielded address:', shielded.getAddress().slice(0, 20) + '…')