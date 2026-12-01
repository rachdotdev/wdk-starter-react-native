import { TransactionError, TransactionErrorReason } from '@tetherto/wdk-wallet'

const BERMUDA_POOL = '0xa1F6bB903B994d4eeBE77867947EaE422D2D34DB' // Bermuda pool on Plasma testnet

const amount = 1_000_000n // 1 USD₮0 (6 decimals)
const allowance = 1_100_000n // 1.1 USD₮0: the amount plus room for deposit fees

// 1. Let the pool pull the amount and the fees
const approval = await publicAccount.approve({ token: USDT0, spender: BERMUDA_POOL, amount: allowance })
await publicAccount.waitForTransaction(approval.hash)

// 2. Shield it into our own Bermuda account
try {
  const hash = await shielded.deposit({ token: USDT0, amount })
  const result = await publicAccount.waitForTransaction(hash)
  console.log('Deposit:', hash, 'success:', result.success)
} catch (error) {
  if (error instanceof TransactionError && error.reason === TransactionErrorReason.INSUFFICIENT_BALANCE) {
    console.error('Not enough USD₮0 for the amount plus fees:', error.message)
  } else {
    throw error
  }
}