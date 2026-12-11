# Sprout family multisig demo

A recorded demo of the Sprout family wallet: two parents and one child, each on their own phone. The
family's money sits in a Safe that both parents own, and every payment needs both of their signatures
(2 of 2). The child can only ask.

Everything runs on a **local copy of Arbitrum One** (an anvil fork). It uses the real USD₮0, Safe and
ERC-4337 contracts, but no real funds move, and every take starts from the same balances and history.

## What is real and what is staged

| Part | How it runs |
|---|---|
| Wallets | Three WDK wallets, one per simulator, restored from demo seeds that `seed.mjs` makes |
| Family Safe | `@tetherto/wdk-wallet-multisig-safe`: propose, approve and execute are the module's own calls |
| Signatures | Shared between the parents' phones by the family board (`server/family-board.js`), which speaks the Safe Transaction Service API the module expects |
| Chain | anvil fork of Arbitrum One, chain id 42161, with the Alto bundler |
| Balances and history | Seeded on the fork: real Safe operations signed by both parents |
| Notifications | In-app banners driven by the family board, not Apple push |
| Taps | Driven by Maestro; the app draws a circle at each touch |

## Run it (macOS)

Needs Xcode with an iOS simulator runtime, CocoaPods, Node 22.9+, [Foundry](https://getfoundry.sh)
(`anvil`), [Maestro](https://maestro.mobile.dev) and ffmpeg (`brew install ffmpeg`).

```bash
npm install                     # repo root: app dependencies and fonts
(cd demo && npm install)

bash demo/up.sh                 # chain, bundler, family board, seeded family
node demo/sims.mjs              # three simulators, Release build, each set up as its family member
bash demo/up.sh                 # fresh chain and board right before the take
node demo/record.mjs --with-decline
```

The video and contact sheet land in `demo/out/`. `node demo/compose.mjs` re-edits the last take without
recording again. `bash demo/up.sh down` stops the backend.

## Settings

| Variable | Default | |
|---|---|---|
| `DEMO_FORK_URL` | `https://arb1.arbitrum.io/rpc` | Arbitrum One RPC to fork from |
| `DEMO_FORK_BLOCK` | latest | Pin the fork for identical takes |
| `DEMO_DEVICE` | newest "iPhone N Pro" | Simulator model for all three phones |
| `DEMO_CHILD_NAME` | `Maya` | Name the app uses for the child |
| `DEMO_HOLD` | `1.5` | Seconds each still moment stays on screen in the edit |
