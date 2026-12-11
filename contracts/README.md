# Sprout contracts

`SproutVault` holds one child's Allowance, Save and Grow on one chain and
enforces who can move money between them. `SproutFactory` deploys a vault per
child as a minimal clone. Design and threat model: [`docs/sprout/ARCHITECTURE.md`](../docs/sprout/ARCHITECTURE.md).

| Move | Function | Who |
|---|---|---|
| External → Allowance | ERC-20 `transfer` to the vault, or `fund(amount, memo)` | anyone |
| Allowance → Save | `createQuest` → `submitQuest` → `verifyQuest` | parent creates and verifies, child submits |
| Save → Spend | `requestSpend` → `approveRequest` ×2 | child asks, **both** parents approve |
| Save → Grow | `requestGrow` → `approveRequest`, or `moveToGrow` | one parent |
| Grow → Save | `requestGrowWithdraw` → `approveRequest`, or `withdrawGrow` | one parent |
| Spend → Save | `returnToSave` (after an exact `approve`) | child |

No owner, no admin, no pause, no upgrade. Grow only talks to the Aave V3 pool
and aToken fixed at initialization, and withdrawals always return to the vault.

## Build and test

```bash
cd contracts
git submodule update --init --recursive
forge test                                    # 32 unit + fuzz tests, incl. the brief's §17 demo
ARBITRUM_RPC_URL=https://arb1.arbitrum.io/rpc \
  forge test --match-contract ArbitrumFork    # real Aave V3 + USD₮0 on an Arbitrum One fork
```

CI runs both (`.github/workflows/contracts.yaml`).

## Deploy (Arbitrum One)

Use an encrypted keystore, never a private key in `.env`:

```bash
cast wallet import sprout-deployer --interactive
forge script script/DeployFactory.s.sol --rpc-url https://arb1.arbitrum.io/rpc \
  --account sprout-deployer --broadcast
```

The factory goes through the deterministic CREATE2 deployer, so it lands at the
same address on any chain. Put the printed address in the app's `.env`
(`EXPO_PUBLIC_SPROUT_FACTORY_ARBITRUM`). The deployer key has no powers after
deployment. Families create their own vaults from the app (parent A calls
`createVault`).

**Beta: these contracts are unaudited. Use small amounts.**
