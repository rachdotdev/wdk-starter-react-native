# Sprout: architecture (WDK modules only)

> Small savings. Big futures.

Status: **plan for review, no app code yet.** Revised on 11 Dec after three
decisions from Raquel:

1. **Mainnet: Arbitrum One**, real USD₮0, Aave V3 for Grow.
2. **WDK modules only, no custom contracts.** Bucket rules come from
   `@tetherto/wdk-wallet-multisig-safe` (audited Safe contracts).
3. **Grow sits inside the Save Safe**, driven by
   `@tetherto/wdk-protocol-lending-aave-evm` on the existing Aave V3 USD₮0 pool.

The first draft (a custom `SproutVault` contract) is in git history at
`2d2eee8`, removed in `9decc73`.

---

## 1. Starting point

Branch `kids-wallet` = `main` + `sda` (WDK beta upgrades, Expo 55 pin, Xcode 27
fixes). `swaps`, `privacy`, `qvac-chat` and `develop` were left out (out of scope
or superseded).

## 2. WDK modules

| Module | Role in Sprout |
|---|---|
| `@tetherto/wdk-wallet-evm-7702-gasless` | Each person's own wallet (parent A, parent B, child). The child's wallet **is the Spend bucket**. Fees in USD₮0 via a token paymaster, so nobody needs ETH for everyday use |
| `@tetherto/wdk-wallet-multisig-safe` | The **Allowance** Safe (1 of 2 parents) and the **Save** Safe (2 of 2 parents), per child. Propose / approve / execute, fees in USD₮0 through the paymaster |
| `@tetherto/wdk-protocol-lending-aave-evm` | **Grow**: supply / withdraw USD₮0 on Aave V3 Arbitrum from the Save Safe; `getAccountData(saveSafe)` for the position |
| `@tetherto/wdk-react-native-core` + worklet bundler | Keys stay in the Bare worklet on each device |
| `@tetherto/wdk-pricing-coingecko-http`, `@tetherto/wdk-indexer-http`, `@tetherto/wdk-utils` | USD totals, history, address checks and payment URIs |

Not used: `wdk-policies` (its own docs: "not a security boundary"), the
community Morpho module (Aave's module is official and the USD₮0 pool already
exists on Arbitrum).

## 3. Buckets

Per child, per chain:

| Bucket | Where the money is | Who controls it |
|---|---|---|
| **Allowance** | Allowance Safe | owners: parent A, parent B · **threshold 1** |
| **Save** | Save Safe | owners: parent A, parent B · **threshold 2** |
| **Grow** | Aave V3 position (aArbUSDT) **owned by the Save Safe** | same as Save: **both parents** |
| **Spend** | The child's own WDK wallet | the child |

The child is not an owner of either Safe. Safe addresses are deterministic
from owners and salt, so a family's Safes can have the same address on every
chain we add later.

### Moves and how each is enforced

| Move | How | Enforced by | vs. the brief |
|---|---|---|---|
| External → Allowance | send USD₮0 to the Allowance Safe (gift QR shows only this address) | nothing to enforce | ✅ same |
| Allowance → Save | a parent verifies the quest; the app proposes and executes a transfer from the Allowance Safe to the Save Safe (threshold 1) | Safe threshold | ⚠️ **Looser**: one parent could also send Allowance anywhere. Quest rules (reservations, no double pay) are app rules |
| Save → Spend | child asks; parent A proposes a transfer Save Safe → child; parent B approves; it executes | **Safe 2-of-2** | ✅ same |
| Save → Grow | Aave module `supply` from the Save Safe (approve + supply as one Safe batch) | **Safe 2-of-2** | ⚠️ **Stricter**: both parents instead of one |
| Grow → Save | Aave module `withdraw` to the Save Safe | **Safe 2-of-2** | ⚠️ **Stricter**: both parents instead of one |
| Spend → Save | the child sends USD₮0 to the Save Safe address | nothing to enforce | ✅ same |
| Anything else from Save or Grow | would need both parents' signatures | **Safe 2-of-2** | ✅ no single person can do it |

The important property holds: **no single person can take money out of Save or
Grow**, and Grow can't be used to dodge the two-parent rule (Grow is inside the
same 2-of-2 Safe).

### Grow: Aave module on a Safe

The Aave module calls `sendTransaction` / `quoteSendTransaction` / `getAddress`
on the account it is given. The Safe account has `propose` / `approveProposal` /
`executeProposal` instead. A ~40-line adapter (app glue, not a contract) gives
the Aave module a `sendTransaction` that **proposes** the transaction on the
Save Safe; the second parent approves it like any other request. The Aave
calldata (approve, supply, withdraw) is still built by the WDK module.

## 4. Approvals and the "family board"

Two kinds of shared state:

1. **Safe proposals and signatures.** The Safe module shares them through the
   Safe Transaction Service (its default coordinator). Safe's docs say not to
   ship the API key in the app, so the existing `server/` (from the `sda`
   branch) gets a small proxy route that adds the key. It never sees a private
   key and cannot sign.
2. **Things that aren't transactions yet**: quests, the child's requests,
   savings goals, matching and allowance settings, notifications. The child
   isn't a Safe owner, so they can't propose. These live on a small **family
   board** in the same `server/` (JSON store, authenticated by each member
   signing requests with their WDK key). The board can't move money: every move
   still needs the Safe signatures above.

Approval requests show amount, chain and asset, from/to bucket, reason,
created and expiry dates, each parent's status and the transaction status.
Safe proposals are bound to the exact transaction (the Safe tx hash includes the
Safe nonce and chain id), which gives replay and duplicate protection.

## 5. Features that are app rules (not on-chain)

Stated plainly in the UI and docs, because the brief asks for honesty here:

- **Quest reservations and "no double reward"**: the board tracks reserved
  rewards and refuses quests above free Allowance; a quest is paid by exactly
  one Safe transaction, recorded on the board.
- **Savings goals**: labels on Save (the brief asks for virtual allocations).
- **Matching**: the board tracks a high-water mark of goal savings, so moving
  money between goals is never matched twice. The parent funds the match into
  Allowance and it becomes a normal quest.
- **Recurring allowance**: no automation without a contract, so it's a
  labelled **reminder** ("Allowance due: tap to send $10"), never a fake payment.

## 6. Network, token, fees

| | Arbitrum One |
|---|---|
| Chain id | 42161 |
| USD₮0 | `0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9` |
| Aave V3 Pool | `0x794a61358D6845594F94dc1DB02A252b5b4814aD` |
| aArbUSDT | `0x6ab707Aca953eDAeFBc4fD23bA73294241490620` |

- Everyday fees: USD₮0 via a token paymaster (Pimlico or Candide).
- **Creating a Safe needs a little ETH** in parent A's wallet (the Safe module's
  docs: deployment needs native gas). On Arbitrum that's a few cents, once per Safe.
- A second network (Polygon PoS has the same Aave addresses) is still open.

## 7. Recovery and trust

- **Lost parent key, Save Safe 2-of-2: Save and Grow are stuck** until that
  parent restores their seed. Plain Safe can't replace an owner without the
  threshold. So each parent **must** back up their seed (cloud backup is
  already in the starter). Production option: a Safe recovery module (for
  example Candide's), which is outside WDK.
- Lost child key: Spend is the child's wallet; recovered from the child's seed
  backup. The parents can point future Spend transfers at a new address.
- Trust: Safe contracts (audited), Aave V3 (protocol risk, variable APY), the
  bundler/paymaster (can refuse, can't move funds), the Safe Transaction
  Service and our board (can withhold or delay, can't move funds), each
  person's device and seed.
- Privacy: board text (quest titles, reasons) stays off-chain; only transfers
  are on-chain.

## 8. App structure (planned)

```
src/sprout/
  chains.ts            Arbitrum: USD₮0, Aave pool/aToken, Safe service URL
  safes/               create + open the Allowance and Save Safes (WDK Safe module)
  grow/                Aave module on the Save Safe (adapter: sendTransaction → propose)
  board/               family board client (quests, requests, goals, notifications)
  family/              local profile, roles, QR family code, demo switcher
src/app/(sprout)/      child + parent screens from the design canvas
server/                + Safe Transaction Service proxy, + family board
```

## 9. Build order

1. Sprout theme + Arbitrum config (fees in USD₮0).
2. Family onboarding: three wallets, QR family code, demo switcher.
3. Create the Allowance and Save Safes for a child; balances for all four buckets.
4. Gifts and parent deposits into Allowance.
5. Quests on the board; verify → Allowance → Save transfer.
6. Spend requests: child asks, parents approve the Save Safe proposal.
7. Grow: Aave supply/withdraw from the Save Safe.
8. Goals, matching, allowance reminders.
9. Activity, notifications, end-to-end demo script, polish.

## 10. Open points and risks

| Item | Plan |
|---|---|
| Allowance threshold 1 lets one parent move Allowance anywhere | Documented; switch to 2-of-2 if you prefer strict over the brief's "either parent verifies" |
| Grow needs both parents | Documented as stricter than the brief |
| Lost parent key locks Save | Seed backup required; recovery module is a production follow-up |
| Safe API key | Server proxy, never in the app |
| ETH for Safe deployment | A few cents in parent A's wallet, once |
| Second network | Decision pending |
| Native builds need a Mac | Run on Raquel's machine |
