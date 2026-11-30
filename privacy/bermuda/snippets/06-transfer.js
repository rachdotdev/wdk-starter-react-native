// The recipient shares their Bermuda address with you.
// Here we derive a second account from the same seed to play the recipient.
const designer = await wallet.getBermudaAccount(0, 1)

try {
  const hash = await shielded.transfer({
    token: USDT0,
    to: designer.getAddress(),
    amount: 500_000n, // 0.5 USD₮0 (6 decimals)
    memo: 'Invoice 42' // encrypted: only the recipient can read it
  })
  const result = await publicAccount.waitForTransaction(hash)
  console.log('Transfer:', hash, 'success:', result.success)
} catch (error) {
  console.error('Transfer failed:', error.message)
}