// A fresh public address that has never been used gives the best privacy
const freshAccount = await wallet.getAccount(7)
const freshAddress = await freshAccount.getAddress()

try {
  const hash = await designer.withdraw({
    token: USDT0,
    amount: 250_000n, // 0.25 USD₮0 (6 decimals)
    to: freshAddress
  })
  const result = await publicAccount.waitForTransaction(hash)
  console.log('Withdrawal:', hash, 'success:', result.success)
} catch (error) {
  console.error('Withdrawal failed:', error.message)
}

wallet.dispose() // erase every key from memory, shielded ones included