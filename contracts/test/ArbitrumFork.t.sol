// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SproutVault} from "../src/SproutVault.sol";
import {SproutFactory} from "../src/SproutFactory.sol";
import {Arbitrum} from "../script/Addresses.sol";

/// @notice Runs the Grow path against the real Aave V3 pool and USD₮0 on an
///         Arbitrum One fork. Skipped unless ARBITRUM_RPC_URL is set:
///         ARBITRUM_RPC_URL=https://arb1.arbitrum.io/rpc forge test --match-contract ArbitrumFork
contract ArbitrumForkTest is Test {
    uint256 constant USD = 1e6;
    SproutVault vault;
    IERC20 usdt = IERC20(Arbitrum.USDT0);
    IERC20 aToken = IERC20(Arbitrum.AAVE_A_USDT);

    address parentA = makeAddr("parentA");
    address parentB = makeAddr("parentB");
    address child = makeAddr("child");

    bool skipFork;

    function setUp() public {
        string memory rpc = vm.envOr("ARBITRUM_RPC_URL", string(""));
        if (bytes(rpc).length == 0) {
            skipFork = true;
            return;
        }
        vm.createSelectFork(rpc);
        SproutFactory factory = new SproutFactory();
        vm.prank(parentA);
        vault = SproutVault(
            factory.createVault(parentB, child, Arbitrum.USDT0, Arbitrum.AAVE_POOL, Arbitrum.AAVE_A_USDT, 0)
        );
        deal(Arbitrum.USDT0, address(this), 100 * USD);
        usdt.transfer(address(vault), 100 * USD); // a gift: lands in Allowance
    }

    function test_Fork_GrowRoundTripOnRealAave() public {
        if (skipFork) return;
        vm.prank(parentA);
        uint256 q = vault.createQuest(uint128(20 * USD), 0, SproutVault.QuestKind.Task, "Read a book", "", "book", 0);
        vm.prank(child);
        vault.submitQuest(q);
        vm.prank(parentB);
        vault.verifyQuest(q);

        vm.prank(child);
        uint256 r = vault.requestGrow(uint128(10 * USD), 3 days, "grow");
        vm.prank(parentA);
        vault.approveRequest(r);
        assertApproxEqAbs(aToken.balanceOf(address(vault)), 10 * USD, 1);
        assertEq(usdt.allowance(address(vault), Arbitrum.AAVE_POOL), 0);

        vm.warp(block.timestamp + 30 days);
        uint256 grown = vault.growValue();
        assertGt(grown, 10 * USD, "aToken accrues interest");

        vm.prank(parentB);
        vault.withdrawGrow(type(uint256).max);
        assertEq(aToken.balanceOf(address(vault)), 0);
        assertEq(vault.save(), 10 * USD + grown);
        assertEq(usdt.balanceOf(child), 0);
    }
}
