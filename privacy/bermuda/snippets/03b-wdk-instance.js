import WDK from '@tetherto/wdk'
import WalletManagerBermuda from '@bermuda/wdk-wallet-evm-bermuda'

const config = { provider: process.env.PLASMA_TESTNET_RPC, transactionMaxFee: 100_000_000_000_000n }

// Public side: the usual WDK flow, with protocols and middleware
const wdk = new WDK(process.env.SEED_PHRASE).registerWallet('plasma', WalletManagerBermuda, config)
const publicAccount = await wdk.getAccount('plasma', 0)

// Shielded side: a manager of your own, from the same seed
const bermuda = new WalletManagerBermuda(process.env.SEED_PHRASE, config)
const shielded = await bermuda.getBermudaAccount(0, 0)

// When you're done, both hold keys in memory
wdk.dispose()
bermuda.dispose()