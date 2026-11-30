import WalletManagerEvmHinkal, { HinkalError } from '@hinkal/wdk-wallet-evm-hinkal'

async function main () {
  // Only for development and testing. Never hard-code a seed phrase in production.
  const wallet = new WalletManagerEvmHinkal(process.env.SEED_PHRASE, {
    provider: process.env.RPC_URL // the chain is whatever this RPC is connected to
  })
  const account = await wallet.getAccount(0)

  try {
    const { depositTxHash, scheduleId } = await account.privateSend({
      token: process.env.TOKEN,
      recipient: process.env.RECIPIENT, // an ordinary EVM address
      amount: 1_000_000n // 1 unit of a 6-decimal token
    })
    console.log('Deposit:', depositTxHash, 'Schedule:', scheduleId)

    const status = await account.getSendStatus(scheduleId)
    console.log(status.transactions.map(t => t.status)) // e.g. [ 'pending' ]
  } catch (error) {
    if (error instanceof HinkalError && error.isUserActionable) {
      console.error('Check your input:', error.message) // bad recipient or amount
    } else {
      throw error
    }
  } finally {
    wallet.dispose()
  }
}

main()