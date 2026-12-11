// Starts the Sprout family board. The family (Safe address, owners, child) comes from the JSON file that
// demo/seed.mjs writes; see demo/README.md.
//
//   FAMILY_FILE=../demo/.state/family.json BOARD_STATE_FILE=../demo/.state/board.json node family-server.js

import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { createFamilyBoard } from './family-board.js'

const familyFile = process.env.FAMILY_FILE
if (!familyFile) throw new Error('Set FAMILY_FILE to the family.json that demo/seed.mjs writes')

const family = JSON.parse(readFileSync(familyFile, 'utf8'))
const board = createFamilyBoard({
  chainId: BigInt(family.chainId),
  family,
  stateFile: process.env.BOARD_STATE_FILE
})

const port = Number(process.env.BOARD_PORT || 8788)
createServer(board.handle).listen(port, '0.0.0.0', () => console.log(`Family board listening on http://localhost:${port}`))
