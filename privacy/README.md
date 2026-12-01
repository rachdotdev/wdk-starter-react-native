# Privacy article checks

Runs every code sample from "Privacy in WDK: Shielded Balances with Bermuda and
Hinkal" as published. These are Node.js scripts, not part of the React Native
app: the article notes that Bermuda's prover doesn't load in WDK worklet bundles yet.

Snippets are copied verbatim from the article. The only added code is in files
named `glue-*` (Bermuda) and the header/footer in `hinkal/build-stuck.mjs`.

## Bermuda (Plasma testnet, chain ID 9746)

```sh
cd privacy/bermuda
cp .env.example .env        # testnet-only seed phrase
npm run install:article     # the article's install command
npm run typecheck           # needs: npm i -D typescript @types/node
npm run accounts            # Step 3: public + shielded address (no funds needed)
npm run wdk                 # Step 3: WDK instance + standalone manager
npm run balance             # Step 4: public and shielded balances (no funds needed)
npm run deposit             # Step 5: approve + shield 1 USD₮0   (needs XPL + 1.1 USD₮0)
npm run native              # Step 5: shield 1 XPL               (needs > 1 XPL)
npm run transfer            # Step 6: pay 0.5 USD₮0 to account (0, 1)
npm run withdraw            # Step 7: unshield 0.25 USD₮0 to getAccount(7)
```

## Hinkal (any EVM chain Hinkal supports, real funds)

```sh
cd privacy/hinkal
cp .env.example .env
npm run install:article
npm run native-esm          # expects the "Named export 'BN' not found" error
npm run bad-input           # expects "Check your input: Invalid recipient address"
npm run stuck               # read-only: stuckUtxoBalances()
npm run send                # privateSend() of 1 unit of TOKEN to RECIPIENT
```

## Demo screens in the app

`privacy/server` backs two screens, reachable from the Wallet tab when
`EXPO_PUBLIC_PRIVACY_SERVER_URL` is set:

| Screen | Module | Network | Server routes |
|---|---|---|---|
| Private payments (`src/app/privacy`) | Bermuda | Plasma testnet | `GET /balances`, `POST /shield`, `/pay`, `/withdraw` |
| Private send (`src/app/private-send`) | Hinkal | Arbitrum One (real funds) | `GET /hinkal/status`, `POST /hinkal/send`, `GET /hinkal/send-status`, `POST /hinkal/recover` |

```sh
cd privacy/server
cp .env.example .env     # SEED_PHRASE (testnet) and, for Hinkal, HINKAL_SEED_PHRASE + HINKAL_RECIPIENT
npm install
npm start                # Node.js 26 for Hinkal; on Node.js 22 its SDK doesn't load as native ESM
```

The Hinkal screen moves real funds. The server fixes the amount (`HINKAL_DEMO_AMOUNT`)
and refuses anything above `HINKAL_MAX_AMOUNT`. Both screens are demos only: the
server signs with seeds from its `.env`, which makes the setup custodial.
