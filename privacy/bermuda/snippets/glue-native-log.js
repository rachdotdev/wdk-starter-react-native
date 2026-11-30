// Glue (not in the article): wait for the native deposit and dispose.
console.log('Native deposit:', hash, 'success:', (await publicAccount.waitForTransaction(hash)).success)
wallet.dispose()
