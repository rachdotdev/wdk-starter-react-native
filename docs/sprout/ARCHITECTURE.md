# Sprout: architecture proposal

> Small savings. Big futures.

Status: **proposal, before any app code**. This is the pre-implementation
deliverable the brief asks for: WDK review, module selection, architecture,
how the four buckets are enforced on-chain, which contracts we have to write,
blockers, and the stack. Nothing here is built yet; section 9 lists the
order we build it in.

---

## 1. Where we start from

Branch `kids-wallet` is cut from `main` of `rachdotdev/wdk-starter-react-native`
with `sda` merged in.

| Branch | What it has | Taken? | Why |
|---|---|---|---|
| `main` | Expo + `@tetherto/wdk-react-native-core` starter: onboarding, password vault, cloud backup, multi-network balances, send/receive, activity (WDK Indexer) | **Base** | The whole wallet shell Sprout needs |
| `sda` | WDK upgraded to `@tetherto/wdk` beta.23 and `wdk-wallet-evm-7702-gasless` beta.13, Expo pinned to SDK 55 (main's Expo 58 bump breaks `npm install`), Xcode 27 / iOS 16 build fixes, Candide Smart Deposit Addresses | **Merged** | The build fixes and WDK upgrade are needed anyway; SDA is a later path for "gift from an exchange or another chain" |
| `swaps` | LI.FI / 0x / Rhino / Symbiosis swaps, Transak buy, Morpho earn + borrow on mainnet, Solana | No | Swaps, fiat on-ramp and borrowing are out of scope (brief §20). We reuse two ideas by hand: the native-gas-balance hook and the APY display |
| `privacy` | Bermuda / Hinkal private payments | No | Not a kids-wallet feature; its build fixes duplicate `sda`'s |
| `qvac-chat` | On-device AI assistant (20 commits behind) | No | Out of scope |
| `develop` | Old pre-`wdk-react-native-core` history (38 behind) | No | Superseded by `main` |
| `claude/*`, `dependabot/*` | Article scripts, CI bumps | No | Not app code |

## 2. WDK review: what we use, and what WDK does not do

Checked against the published npm packages (Dec 2026) and the WDK module index.

| Need | WDK module | Used for |
|---|---|---|
| Wallet for every family member | `@tetherto/wdk-wallet-evm-7702-gasless` (beta.15) | Each parent and the child get their own EIP-7702 smart account. Gas is sponsored by a paymaster on testnet, so nobody needs ETH. `sendTransaction` accepts **an array** of calls (one UserOperation), which we use for `approve + returnToSave` in one tap. `chainId` in the config makes the module refuse a provider on the wrong chain |
| React Native host | `@tetherto/wdk-react-native-core` + `wdk-worklet-bundler` | Keys live in the Bare worklet and never reach JS |
| Prices | `@tetherto/wdk-pricing-coingecko-http` | USD totals (USD₮ ≈ $1, but the hook stays for other assets) |
| History | `@tetherto/wdk-indexer-http` | Spend-bucket history on the child's own address (bucket history comes from our contract's events) |
| Address checks, payment URIs | `@tetherto/wdk-utils` | QR pay / gift links |
| Seed backup | `@tetherto/wdk-backup-cloud` (already wired) | Each person backs up their own seed |

Evaluated and **not** used as the enforcement layer:

| Module | Why not |
|---|---|
| `@tetherto/wdk-wallet-multisig-safe` | A Safe has **one** threshold. Sprout needs 2-of-2 for Save→Spend, 1-of-2 for Save→Grow and Grow→Save, quest-gated Allowance→Save, and a child who can trigger some moves but is not an owner. Doing that on Safe means a Safe per bucket plus custom Guards/Modules to restrict destinations, and it relies on the Safe Transaction Service API. A purpose-built vault is smaller and easier to audit. |
| `@tetherto/wdk-protocol-lending-aave-evm` | It acts on the **WDK account's own funds** (`supply` from the signer). Grow funds sit in our vault contract, not in a parent's account, so the contract has to call the yield protocol itself. Also its address map is **mainnet only** (no Sepolia / Base Sepolia). |
| `@tetherto/wdk-policies` | Its own description: "runs in the caller's process and is **not a security boundary**". We may add it on the child's device as defence in depth, never as the enforcement. |

What WDK does not provide, so we build it:

1. **Per-bucket authorization rules** → a custom contract, `SproutVault` (section 4).
2. **Yield on testnet** → `SproutVault` deposits into an ERC-4626 vault: Aave V3's testnet static aToken for USDT where it exists, else a clearly labelled `TestYieldVault`.
3. **Recurring allowance automation** → a pull schedule inside `SproutVault` that anyone can trigger when it is due (section 6).
4. **Family coordination** (requests, approvals, quests) → the contract's events are the shared state. No backend holds keys or funds.

## 3. Networks and token

Two EVM testnets, same authorization model on both:

| | Ethereum Sepolia | Base Sepolia |
|---|---|---|
| Chain id | 11155111 | 84532 |
| Bundler / paymaster | Candide public or Pimlico (both EntryPoint v0.8) | same |
| Test USD₮ | Aave testnet USDT `0xaA8E…33D0` (6 dp, mint from the Aave faucet) | Aave testnet USDT `0x0a21…E54a` |
| Grow | Aave V3 Sepolia static aUSDT (ERC-4626) `0x9782…B750` | Aave V3 Base Sepolia stata USDT `0xf63d…eC0F` |

The UI calls it **"Test USD₮"** everywhere and the network chip says
"Testnet". Addresses come from `@bgd-labs/aave-address-book`; we verify each
on-chain before relying on it (see blockers).

Bitcoin and Spark stay in the code but are hidden in Sprout: the bucket rules
can't be enforced on them (no contracts), and the brief requires the rules on
**every** supported network.

## 4. How the buckets are enforced

### The model

One `SproutVault` contract **per child per chain**. It holds that child's
Allowance, Save and Grow funds. **Spend is the child's own WDK wallet**: once
both parents approve, the money actually leaves the vault and becomes the
child's to spend, with no further approval.

```
 Family, friends ──transfer──▶ ┌──────────────── SproutVault (per child, per chain) ───────────────┐
 Parents (fund / schedule) ──▶ │  Allowance = token balance − Save                                  │
                               │     │  quest verified by either parent                            │
                               │     ▼                                                            │
                               │  Save  ── goals are labels on Save, not wallets                  │
                               │     │  ▲                         │  ▲                             │
                               │ both │  │ child returns   either │  │ either parent              │
                               │parents│  │                parent │  │ (only back to Save)        │
                               └──────┼──┼────────────────────────▼──┼────────────────────────────┘
                                      ▼  │                     Grow (ERC-4626 shares held by the vault)
                               Child's own WDK wallet = Spend ──▶ any address (child signs)
```

| Origin → destination | Contract function | Who can call | Enforced how |
|---|---|---|---|
| External → Allowance | plain ERC-20 `transfer` to the vault | anyone | Allowance is computed as `balance − save`; any unaccounted token is Allowance |
| Allowance → Save | `verifyQuest(id)` | parent A or B | Quest must be `AwaitingVerification`; reward was reserved at creation; status moves to `Completed` once |
| Save → Spend | `approveSpend(id)` | parent A **and** B | Executes inside the second approval; destination is the **child address stored in the vault**, never a parameter |
| Save → Grow | `approveGrow(id)` | parent A or B | Only to the immutable `growVault` set at deploy, exact-amount approval reset to 0 after |
| Grow → Save | `withdrawGrow(amount)` / `approveGrowWithdraw(id)` | parent A or B | `receiver` and `owner` are hard-coded to the vault; the amount is credited to Save |
| Spend → Save | `returnToSave(amount)` | child | `transferFrom(child)` then `save += amount` (batched with the approve in one UserOp) |
| Spend → external | ordinary WDK `transfer` from the child's wallet | child | It's the child's own wallet |
| Anything else | no function exists | nobody | e.g. there is no Allowance→Spend, Grow→Spend, or "parent withdraws to self" |

### Why a parent can't use Grow's lower threshold to reach Spend

Grow has one exit and it goes to Save. Save's only exit to the child is the
2-of-2 path. The `growVault` address and the token are `immutable`; there is
no setter, owner or upgrade proxy. A single parent can move money between
Save and Grow as often as they like, and it never leaves the vault.

### Approvals bound to exact parameters, replay and duplicates

Approvals are **on-chain calls by each parent's own wallet**, not off-chain
signatures, so there is nothing to replay on another chain or contract.

- A request stores `{kind, amount, reasonHash, createdAt, expiresAt}` when the child creates it. Nothing can change it afterwards; parents approve **the request id**.
- Each parent's approval is a bit on the request. The second bit executes it in the same transaction. Status goes `Pending → Executed | Rejected | Expired` once.
- Concurrent requests can't double-spend: creating a request **locks** its amount out of free Save (`save − locked − goalAllocated ≥ amount`), rejection or expiry unlocks it.
- Quest rewards are reserved from Allowance at creation (`reserved ≤ allowance` is checked), so total reserved rewards can never exceed Allowance.
- Amount > 0, token and chain are fixed by the contract; the app also passes `chainId` to the WDK account so a signing request on the wrong network is refused before it's sent.

### Who can't do what

| Actor | Cannot |
|---|---|
| Child | Withdraw from Allowance, Save or Grow; approve anything; change parents |
| One parent | Move Save to Spend alone; send vault funds anywhere but Save, Grow or (with the other parent) the child |
| Both parents together | Send vault funds to themselves or anyone but the child. Funds given to the child stay the child's (see limitations) |
| Our app / any backend | Move funds at all. There is no backend key and no admin role |

## 5. Contracts to write

All in `contracts/` (Foundry, Solidity 0.8.x, OpenZeppelin `SafeERC20`, `Clones`, `ReentrancyGuard`).

1. **`SproutVault`** (per child, per chain). Roles: `parentA`, `parentB`, `child`. State: `save`, `reserved`, `locked`, goals, quests, requests, `growPrincipal`, schedules, matching settings. Events for everything the UI shows.
2. **`SproutFactory`**. Deploys vaults as minimal clones with `cloneDeterministic(salt = keccak(parentA, parentB, child, nonce))` and initializes them in the same transaction, so nobody can front-run initialization. Deployed through the deterministic CREATE2 deployer, so the factory **and every vault get the same address on Sepolia and Base Sepolia**: one gift address for the child on both chains.
3. **`TestYieldVault`** (only if a testnet Aave reserve is unusable). ERC-4626 that accrues a fixed test rate, named "Test yield (not real)" in the UI.

Goals, quests and matching also live in `SproutVault`, because their rules
touch money:

- **Goals**: `allocate/deallocate(goalId, amount)` by the child; `goalAllocated ≤ save − locked`. Reaching a goal unlocks nothing.
- **Matching**: parent sets `matchBps`. Matching is paid on the **high-water mark** of total allocated: re-shuffling the same funds between goals never raises it. `fundMatch()` pulls the parent's contribution into the vault (Allowance) and creates a `Match` quest for it, released by the normal verify step.
- **Quests**: `createQuest(reward, deadline, meta)`, `startQuest`, `submitQuest` (child), `verifyQuest`, `rejectQuest`, `cancelQuest` (parent), `expireQuest` (anyone, after the deadline). Rejected, cancelled and expired quests release their reservation.

## 6. Recurring allowance

Smart contracts can't run on a timer. `SproutVault` stores a schedule
`{funder, amount, period (7d | 30d), nextDue, active}`. The funding parent
gives the vault an ERC-20 allowance once (for example 12 × the amount).
`pullAllowance(scheduleId)` can be called by **anyone** once `nextDue` has
passed; it pulls exactly `amount` from the funder into Allowance and moves
`nextDue` forward one period. The child's app calls it when it opens.

If nobody triggers it, or the parent's allowance or balance is short, the
app shows a labelled **"Allowance due: tap to remind Mum"** card, never a fake
"paid" state. A keeper (Gelato / Chainlink Automation) is a production option.

## 7. Recovery and trust assumptions

- **Lost parent key**: the other parent calls `proposeParentChange(old, new)`. It takes effect after a **7-day timelock**, during which the old key can `cancel`. Every device shows a banner while one is pending. There is no instant path and no backend override.
- **Lost child key**: both parents call `changeChild(new)` (2-of-2). Funds already in Spend are in the child's wallet; only the child's seed backup (WDK cloud backup, already in the starter) recovers them.
- **Both parents lost**: funds stay in the vault. That is the honest cost of having no admin. Production option: a guardian chosen at setup with the same 7-day timelock.
- **Trust assumptions**: the contracts (unaudited), the ERC-4626 yield vault (protocol risk, variable APY), the bundler and paymaster (can refuse to sponsor, cannot move funds), the RPC (can lie about reads; writes are still signed locally), and every person's own device and seed.
- **Privacy**: quest titles, goal names and request reasons are emitted in events, so **they are public on-chain**. Fine for a testnet demo; production should store hashes on-chain and encrypted text off-chain. The child's name never goes on-chain.
- **Funds given to the child can't be clawed back.** The brief's table has no Allowance→external path, so an over-deposit stays with the child. We show a confirm step before every deposit.

## 8. App architecture

```
src/
  sprout/
    chains.ts          # Sepolia + Base Sepolia: chainId, token, growVault, factory, explorer
    abi/               # generated from contracts/out
    vault/
      reads.ts         # viem publicClient reads + event log queries (no keys)
      calls.ts         # encodes calldata; sends via the WDK account's sendTransaction
      useVault.ts      # react-query hooks: buckets, quests, requests, goals, schedules
    family/
      store.ts         # local profile: names, avatars, role, vault addresses (zustand + secure-store)
      invite.ts        # QR "family code": addresses only, never keys
    notifications/     # derived from new contract events since last seen
  app/(sprout)/
    child/  (home, allowance, save, spend, grow, quests, goals, pay, receive)
    parent/ (home, approvals, quest-new, fund, recurring, matching, children)
    onboarding/, activity, settings
```

- **Keys**: WDK worklet only. viem is used for ABI encoding and read-only RPC calls; it never sees a key.
- **Writes**: `account.sendTransaction({ to: vault, data })` (or an array for batched calls) on the 7702 gasless account; `quoteSendTransaction` gives the fee shown before confirming.
- **Reads**: contract views + event logs per chain, summed into one USD total, with a per-chain breakdown in a secondary view.
- **Pending / confirmed / failed**: from the UserOperation receipt, shown on every action.
- **Key model (decided)**: every family member has their own WDK wallet on their own device. A clearly labelled **Demo mode** can also hold several members' wallets on one phone (each a separate seed, never one seed with several indexes) behind a role switcher. Live demo: two simulators, the child on one and both parents (switchable) on the other.

## 9. Build order (each stage runs on its own)

1. Design system (Sprout tokens, bucket colours, components) + app shell. *Canvas first, for review.*
2. Family onboarding and roles (local profiles, QR family code, per-person WDK wallet).
3. Networks: Sepolia + Base Sepolia in `networks.ts` / `wdk.config.js`; Test USD₮ balances.
4. Contracts + Foundry tests for every row of the rules table and every bypass attempt; deploy scripts.
5. Four-bucket dashboard wired to the vault.
6. Approval workflows (Spend 2-of-2, Grow 1-of-2).
7. Quests and rewards.
8. Savings goals.
9. Grow on Aave testnet (or labelled TestYieldVault).
10. Recurring allowance and matching.
11. QR pay and family gifting.
12. Activity and notifications.
13. End-to-end demo script (brief §17) on both chains, polish.

## 10. Blockers and risks

| Item | Impact | Plan |
|---|---|---|
| No official USD₮ on testnets | Must use a stand-in | Aave's testnet USDT, labelled "Test USD₮" |
| Aave testnet faucet limits / reserve paused or capped | Grow deposit could fail | Check reserve status before demo; fallback `TestYieldVault`, labelled |
| WDK Aave module is mainnet-only and account-based | Can't use it for Grow | Vault calls the ERC-4626 directly (documented above) |
| Paymaster sponsorship on Base Sepolia | Sends fail without gas | Candide public endpoint or a free Pimlico key; show "can't cover fees" state |
| `wdk-react-native-core` beta API drift | Build breaks | Pin versions from `sda`; keep the merge's lockfile |
| Building iOS/Android needs a Mac / device | Can't be verified from the cloud session | Contracts and logic are tested here; app runs are on Raquel's machine |
| Contracts are unaudited | Not production-ready | Stated in UI and docs; testnet only |
