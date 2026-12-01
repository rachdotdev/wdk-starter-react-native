import { NATIVE_DEPOSIT_TOKEN } from '@bermuda/wdk-wallet-evm-bermuda'

const hash = await shielded.deposit({ token: NATIVE_DEPOSIT_TOKEN, amount: 1_000_000_000_000_000_000n }) // 1 XPL (18 decimals)