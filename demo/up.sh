#!/usr/bin/env bash
# Starts the Sprout demo backend on this Mac: a local copy of Arbitrum One (anvil), an ERC-4337 bundler
# (Alto), the family board, and the seeded family. Nothing touches real funds.
#
#   bash demo/up.sh          start everything and seed the family (fresh fork every time)
#   bash demo/up.sh down     stop everything
#
# Needs: Foundry's anvil (https://getfoundry.sh), Node 22.9+.
set -euo pipefail
cd "$(dirname "$0")"
STATE=.state
LOGS=$STATE/logs
mkdir -p "$LOGS"

FORK_URL=${DEMO_FORK_URL:-https://arb1.arbitrum.io/rpc}
# anvil's well-known dev keys (local chain only): #0 runs the bundler, #1 is its utility account.
EXECUTOR_KEY=0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80
UTILITY_KEY=0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d
ENTRYPOINT_V06=0x5FF137D4b0FDCD49DcA30c7CF57E578a026d2789

stop() {
  for name in board alto anvil; do
    if [[ -f $STATE/$name.pid ]]; then
      kill "$(cat $STATE/$name.pid)" 2>/dev/null || true
      rm -f $STATE/$name.pid
    fi
  done
}

wait_for() { # url, json-rpc?
  for _ in $(seq 1 120); do
    if curl -s -m 2 -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' "$1" >/dev/null 2>&1; then return 0; fi
    sleep 0.5
  done
  echo "Timed out waiting for $1" >&2
  return 1
}

if [[ "${1:-}" == "down" ]]; then stop; echo "Stopped."; exit 0; fi

stop
[[ -d node_modules ]] || npm install --no-audit --no-fund
[[ -d ../server/node_modules ]] || (cd ../server && npm install --no-audit --no-fund)

# A fresh family board each run: the chain is fresh too, so old proposals would not match.
rm -f $STATE/board.json

echo "Starting anvil (fork of Arbitrum One, chain 42161)…"
FORK_BLOCK_ARGS=()
[[ -n "${DEMO_FORK_BLOCK:-}" ]] && FORK_BLOCK_ARGS=(--fork-block-number "$DEMO_FORK_BLOCK")
anvil --fork-url "$FORK_URL" ${FORK_BLOCK_ARGS[@]+"${FORK_BLOCK_ARGS[@]}"} --chain-id 42161 --port 8545 --host 0.0.0.0 \
  > $LOGS/anvil.log 2>&1 &
echo $! > $STATE/anvil.pid
wait_for http://127.0.0.1:8545

echo "Starting Alto bundler (EntryPoint v0.6, used by the Safe module)…"
npx alto --entrypoints $ENTRYPOINT_V06 \
  --executor-private-keys $EXECUTOR_KEY --utility-private-key $UTILITY_KEY \
  --rpc-url http://127.0.0.1:8545 --port 4337 --safe-mode false \
  --deploy-simulations-contract true --log-level warn \
  > $LOGS/alto.log 2>&1 &
echo $! > $STATE/alto.pid
wait_for http://127.0.0.1:4337

echo "Writing the family…"
node seed.mjs family

echo "Starting the family board…"
(cd ../server && exec env FAMILY_FILE=../demo/$STATE/family.json BOARD_STATE_FILE=../demo/$STATE/board.json node family-server.js) \
  > $LOGS/board.log 2>&1 &
echo $! > $STATE/board.pid
for _ in $(seq 1 40); do curl -s -m 1 http://127.0.0.1:8788/health >/dev/null && break; sleep 0.25; done

echo "Funding the family and making its history…"
node seed.mjs fund

echo
echo "Ready. Chain http://127.0.0.1:8545 · bundler http://127.0.0.1:4337 · board http://127.0.0.1:8788"
echo "Logs in demo/$LOGS. Stop with: bash demo/up.sh down"
