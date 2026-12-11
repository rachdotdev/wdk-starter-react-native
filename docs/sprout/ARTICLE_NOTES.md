# Sprout: notes for the article

Running notes, newest last. Each entry is something worth a paragraph.

## Stage 0: before writing code

- **Starting point.** `kids-wallet` = `main` + `sda`. `main`'s Dependabot bump to Expo 58 breaks `npm install`; `sda` already pins Expo 55 and upgrades WDK to the latest betas, so merging it was the cheapest way to a building tree. `swaps` was tempting (Morpho earn) but drags in swaps, a fiat on-ramp and borrowing, all out of scope for a kids wallet.
- **The key insight: WDK gives every person a wallet, not a family a policy.** WDK modules sign for one account. A rule like "both parents for Spend, either parent for Grow" has to live somewhere both parents' wallets can't route around, so it lives in a contract, and WDK becomes the way each family member signs calls to it.
- **Why not the Safe module?** `wdk-wallet-multisig-safe` is great for "N of M owners approve a transaction". Sprout needs different thresholds per destination and a child who can start requests without being an owner. One Safe has one threshold.
- **Why not the Aave module for Grow?** It supplies from the signer's own account. Grow money must never sit in a parent's account, so the vault itself deposits into an ERC-4626 and can only withdraw back to itself. (The module's address map is also mainnet-only.)
- **Quote:** `@tetherto/wdk-policies` describes itself as "an opt-in guardrail ... It runs in the caller's process and is not a security boundary." Good line for the "frontend restrictions are not enforcement" section.
- **Spend is a real wallet.** Once both parents approve, the money leaves the vault for the child's own WDK wallet. That's what makes "no approval per purchase" true rather than a UI promise.
- **Allowance needs no deposit function.** Allowance = vault balance − Save. Grandma can send Test USD₮ from any wallet or exchange and it lands in Allowance automatically.
- **Same address on two chains.** Factory via CREATE2 + clones salted by the family's addresses gives the child one vault address on Sepolia and Base Sepolia.
- **Contracts can't run on a timer.** Recurring allowance is a pull schedule anyone can trigger when due, with an honest reminder when nobody does.
- **Matching uses a high-water mark** so moving the same $10 between goals can't be matched twice.
- **Design workflow.** taste-skill is built for marketing websites (sections, photographs, a browser gate); we used its brand-token generator and interaction rules, not its landing-page gate. Brand is Barbie-*inspired* (hot pink, rounded, bold) without Mattel's marks.

## Decision: mainnet on Arbitrum One

- Raquel moved the build from testnets to **Arbitrum One mainnet**: real USD₮0, fees of a few cents. Aave V3 is live there with a USD₮0 reserve, so Grow earns real (variable) yield.
- Side effect worth a paragraph: on mainnet the WDK Aave module *does* cover the chain, but still can't be the Grow mechanism, because it supplies from the signer's own funds. We use it for reads (`getAccountData(vault)`), and the vault calls `Pool.supply` itself.
- Fees: token-paymaster mode in the 7702 module, so each family member pays fees in USD₮0 from their own wallet; no ETH, and no app operator paying gas.
- Mainnet + unaudited contracts = small amounts only, and a fork test against the real Aave pool before deploying.
