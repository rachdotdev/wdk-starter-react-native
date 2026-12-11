// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {Test} from "forge-std/Test.sol";
import {SproutVault} from "../src/SproutVault.sol";
import {SproutFactory} from "../src/SproutFactory.sol";
import {MockUSDT, MockAavePool, MockAToken} from "./mocks/Mocks.sol";

contract SproutVaultTest is Test {
    uint256 constant USD = 1e6;

    MockUSDT token;
    MockAavePool pool;
    MockAToken aToken;
    SproutFactory factory;
    SproutVault vault;

    address parentA = makeAddr("parentA");
    address parentB = makeAddr("parentB");
    address child = makeAddr("child");
    address grandma = makeAddr("grandma");
    address stranger = makeAddr("stranger");

    function setUp() public {
        vm.warp(1_765_000_000);
        token = new MockUSDT();
        pool = new MockAavePool(token);
        aToken = pool.aToken();
        factory = new SproutFactory();
        vm.prank(parentA);
        vault = SproutVault(factory.createVault(parentB, child, address(token), address(pool), address(aToken), 0));

        token.mint(grandma, 1_000 * USD);
        token.mint(parentA, 1_000 * USD);
        token.mint(parentB, 1_000 * USD);
    }

    // ------------------------------------------------------------------ helpers

    function _gift(uint256 amount) internal {
        vm.prank(grandma);
        token.transfer(address(vault), amount);
    }

    function _quest(address parent, uint256 reward) internal returns (uint256 id) {
        vm.prank(parent);
        id = vault.createQuest(uint128(reward), 0, SproutVault.QuestKind.Task, "Clean your room", "", "home", 0);
    }

    function _earn(uint256 amount) internal {
        uint256 id = _quest(parentA, amount);
        vm.prank(child);
        vault.submitQuest(id);
        vm.prank(parentB);
        vault.verifyQuest(id);
    }

    function _requestSpend(uint256 amount) internal returns (uint256 id) {
        vm.prank(child);
        id = vault.requestSpend(uint128(amount), 3 days, "Cinema with Lily");
    }

    function _requestGrow(uint256 amount) internal returns (uint256 id) {
        vm.prank(child);
        id = vault.requestGrow(uint128(amount), 3 days, "Let it grow");
    }

    // ------------------------------------------------------- External -> Allowance

    function test_GiftFromAnyWalletLandsInAllowance() public {
        _gift(25 * USD);
        assertEq(vault.allowanceTotal(), 25 * USD);
        assertEq(vault.save(), 0);
    }

    function test_FundWithMemo() public {
        vm.startPrank(parentA);
        token.approve(address(vault), 10 * USD);
        vault.fund(10 * USD, "weekly");
        vm.stopPrank();
        assertEq(vault.allowanceTotal(), 10 * USD);
    }

    // --------------------------------------------------------- Allowance -> Save

    function test_QuestLifecycleMovesRewardToSave() public {
        _gift(100 * USD);
        uint256 id = _quest(parentA, 20 * USD);
        assertEq(vault.reserved(), 20 * USD);
        assertEq(vault.allowanceAvailable(), 80 * USD);

        vm.startPrank(child);
        vault.startQuest(id);
        vault.reportProgress(id, 1);
        vault.submitQuest(id);
        vm.stopPrank();

        vm.prank(parentB);
        vault.verifyQuest(id);

        assertEq(vault.save(), 20 * USD);
        assertEq(vault.reserved(), 0);
        assertEq(vault.allowanceTotal(), 80 * USD);
        (,,, SproutVault.QuestStatus status,) = vault.quests(id);
        assertEq(uint8(status), uint8(SproutVault.QuestStatus.Completed));
    }

    function test_QuestRewardPaidOnlyOnce() public {
        _gift(100 * USD);
        uint256 id = _quest(parentA, 20 * USD);
        vm.prank(child);
        vault.submitQuest(id);
        vm.prank(parentA);
        vault.verifyQuest(id);
        vm.prank(parentB);
        vm.expectRevert(SproutVault.InvalidStatus.selector);
        vault.verifyQuest(id);
        assertEq(vault.save(), 20 * USD);
    }

    function test_ReservedRewardsNeverExceedAllowance() public {
        _gift(100 * USD);
        _quest(parentA, 90 * USD);
        vm.prank(parentB);
        vm.expectRevert(SproutVault.InsufficientAllowance.selector);
        vault.createQuest(uint128(20 * USD), 0, SproutVault.QuestKind.Task, "x", "", "", 0);
    }

    function test_CancelRejectExpireReleaseReservation() public {
        _gift(100 * USD);
        uint256 q1 = _quest(parentA, 10 * USD);
        uint256 q2 = _quest(parentA, 10 * USD);
        vm.prank(parentA);
        uint256 q3 = vault.createQuest(
            uint128(10 * USD), uint64(block.timestamp + 1 days), SproutVault.QuestKind.Task, "x", "", "", 0
        );
        assertEq(vault.reserved(), 30 * USD);

        vm.prank(parentB);
        vault.cancelQuest(q1);

        vm.prank(child);
        vault.submitQuest(q2);
        vm.prank(parentA);
        vault.rejectQuest(q2);

        vm.expectRevert(SproutVault.NotExpired.selector);
        vault.expireQuest(q3);
        vm.warp(block.timestamp + 2 days);
        vm.prank(child);
        vm.expectRevert(SproutVault.Expired.selector);
        vault.submitQuest(q3);
        vault.expireQuest(q3); // anyone

        assertEq(vault.reserved(), 0);
        assertEq(vault.allowanceAvailable(), 100 * USD);
        assertEq(vault.save(), 0);
    }

    function test_OnlyParentsCreateAndVerifyQuests() public {
        _gift(100 * USD);
        vm.prank(child);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.createQuest(uint128(5 * USD), 0, SproutVault.QuestKind.Task, "x", "", "", 0);

        uint256 id = _quest(parentA, 5 * USD);
        vm.prank(child);
        vault.submitQuest(id);
        vm.prank(child);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.verifyQuest(id);
        vm.prank(stranger);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.verifyQuest(id);
    }

    // ----------------------------------------------------------- Save -> Spend

    function test_SpendNeedsBothParentsAndStaysLockedAfterOne() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        assertEq(vault.locked(), 5 * USD);

        vm.prank(parentA);
        vault.approveRequest(id);
        // Brief §17 step 10: funds remain locked after one approval.
        assertEq(token.balanceOf(child), 0);
        assertEq(vault.save(), 20 * USD);

        vm.prank(parentB);
        vault.approveRequest(id);
        assertEq(token.balanceOf(child), 5 * USD);
        assertEq(vault.save(), 15 * USD);
        assertEq(vault.locked(), 0);
    }

    function test_OneParentCannotApproveTwice() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        vm.startPrank(parentA);
        vault.approveRequest(id);
        vm.expectRevert(SproutVault.AlreadyApproved.selector);
        vault.approveRequest(id);
        vm.stopPrank();
        assertEq(token.balanceOf(child), 0);
    }

    function test_ExecutedRequestCannotRunAgain() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        vm.prank(parentA);
        vault.approveRequest(id);
        vm.prank(parentB);
        vault.approveRequest(id);
        vm.prank(parentA);
        vm.expectRevert(SproutVault.InvalidStatus.selector);
        vault.approveRequest(id);
        assertEq(token.balanceOf(child), 5 * USD);
    }

    function test_ConcurrentRequestsCannotSpendTheSameFunds() public {
        _gift(100 * USD);
        _earn(20 * USD);
        _requestSpend(15 * USD);
        vm.prank(child);
        vm.expectRevert(SproutVault.InsufficientSave.selector);
        vault.requestGrow(uint128(10 * USD), 3 days, "");
    }

    function test_ExpiredRequestCannotBeApprovedAndUnlocks() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        vm.prank(parentA);
        vault.approveRequest(id);
        vm.warp(block.timestamp + 4 days);
        vm.prank(parentB);
        vm.expectRevert(SproutVault.Expired.selector);
        vault.approveRequest(id);
        vault.expireRequest(id);
        assertEq(vault.locked(), 0);
        assertEq(token.balanceOf(child), 0);
    }

    function test_EitherParentCanRejectAndChildCanCancel() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 a = _requestSpend(5 * USD);
        uint256 b = _requestSpend(5 * USD);
        vm.prank(parentB);
        vault.rejectRequest(a);
        vm.prank(child);
        vault.cancelRequest(b);
        assertEq(vault.locked(), 0);
        vm.prank(parentA);
        vm.expectRevert(SproutVault.InvalidStatus.selector);
        vault.approveRequest(a);
    }

    function test_RequestTtlBounds() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.startPrank(child);
        vm.expectRevert(SproutVault.InvalidTtl.selector);
        vault.requestSpend(uint128(1 * USD), 10 minutes, "");
        vm.expectRevert(SproutVault.InvalidTtl.selector);
        vault.requestSpend(uint128(1 * USD), 31 days, "");
        vm.stopPrank();
    }

    // ------------------------------------------------------- Save <-> Grow

    function test_GrowNeedsOneParentAndWithdrawsOnlyToSave() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestGrow(10 * USD);
        vm.prank(parentB);
        vault.approveRequest(id);
        assertEq(vault.growValue(), 10 * USD);
        assertEq(vault.save(), 10 * USD);
        assertEq(token.allowance(address(vault), address(pool)), 0, "approval reset");

        pool.accrue(address(vault), 50_000); // +$0.05 yield
        assertEq(vault.growValue(), 10 * USD + 50_000);

        vm.prank(parentA);
        vault.withdrawGrow(type(uint256).max);
        assertEq(vault.growValue(), 0);
        assertEq(vault.save(), 20 * USD + 50_000);
        assertEq(token.balanceOf(parentA), 1_000 * USD, "parent got nothing");
        assertEq(token.balanceOf(child), 0, "child got nothing");
    }

    function test_ChildRequestsGrowWithdrawal() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.prank(parentA);
        vault.moveToGrow(10 * USD);
        vm.prank(child);
        uint256 id = vault.requestGrowWithdraw(uint128(4 * USD), 3 days, "bike");
        vm.prank(parentB);
        vault.approveRequest(id);
        assertEq(vault.save(), 14 * USD);
        assertEq(vault.growValue(), 6 * USD);
    }

    function test_GrowCannotBypassDualApproval() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.startPrank(parentA);
        vault.moveToGrow(20 * USD);
        // Nothing a single parent can call sends vault funds anywhere but Save or Grow.
        vm.expectRevert(); // parent holds no aTokens; the vault's can't be pulled by others
        pool.withdraw(address(token), 1, parentA);
        vault.withdrawGrow(20 * USD);
        vault.moveToGrow(20 * USD);
        vault.withdrawGrow(20 * USD);
        vm.stopPrank();
        assertEq(vault.save(), 20 * USD);
        assertEq(token.balanceOf(child), 0);
        assertEq(token.balanceOf(parentA), 1_000 * USD);
    }

    function test_ChildAndStrangerCannotMoveGrow() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.prank(child);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.moveToGrow(1 * USD);
        vm.prank(stranger);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.withdrawGrow(1 * USD);
    }

    // ------------------------------------------------------- Spend -> Save

    function test_ChildReturnsSpendToSave() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        vm.prank(parentA);
        vault.approveRequest(id);
        vm.prank(parentB);
        vault.approveRequest(id);

        vm.startPrank(child);
        token.approve(address(vault), 2 * USD);
        vault.returnToSave(2 * USD);
        vm.stopPrank();
        assertEq(vault.save(), 17 * USD);
        assertEq(token.balanceOf(child), 3 * USD);
    }

    // ------------------------------------------------------- Goals

    function test_GoalsAreAllocationsInsideSave() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.startPrank(child);
        uint256 bike = vault.createGoal(uint128(200 * USD), "New bicycle", "bike");
        vault.allocateToGoal(bike, uint128(15 * USD));
        vm.expectRevert(SproutVault.InsufficientSave.selector);
        vault.allocateToGoal(bike, uint128(6 * USD));
        // Allocated money can't be requested for Spend until it's released from the goal.
        vm.expectRevert(SproutVault.InsufficientSave.selector);
        vault.requestSpend(uint128(6 * USD), 3 days, "");
        vault.releaseFromGoal(bike, uint128(5 * USD));
        vault.requestSpend(uint128(6 * USD), 3 days, "");
        vm.stopPrank();
        assertEq(vault.goalAllocated(), 10 * USD);
        assertEq(vault.save(), 20 * USD);
    }

    // ------------------------------------------------------- Matching

    function test_MatchingPaysOnceForTheSameFunds() public {
        _gift(100 * USD);
        _earn(20 * USD);
        vm.prank(parentB);
        vault.setMatching(2000); // 20%

        vm.startPrank(child);
        uint256 g1 = vault.createGoal(uint128(60 * USD), "Video game", "game");
        uint256 g2 = vault.createGoal(uint128(80 * USD), "Boots", "boot");
        vault.allocateToGoal(g1, uint128(10 * USD));
        vm.stopPrank();
        assertEq(vault.matchOwed(), 2 * USD);

        vm.startPrank(parentB);
        token.approve(address(vault), 2 * USD);
        uint256 q = vault.fundMatch();
        vm.stopPrank();
        assertEq(vault.allowanceTotal(), 82 * USD);
        assertEq(vault.reserved(), 2 * USD);

        vm.prank(parentA);
        vault.verifyQuest(q); // released through the normal quest path
        assertEq(vault.save(), 22 * USD);

        // Shuffle the same $10 to another goal: nothing new to match.
        vm.startPrank(child);
        vault.releaseFromGoal(g1, uint128(10 * USD));
        vault.allocateToGoal(g2, uint128(10 * USD));
        vm.stopPrank();
        assertEq(vault.matchOwed(), 0);
        vm.prank(parentB);
        vm.expectRevert(SproutVault.NothingToMatch.selector);
        vault.fundMatch();

        vm.prank(parentA);
        vm.expectRevert(SproutVault.NotFunder.selector);
        vault.fundMatch();
    }

    // ------------------------------------------------------- Recurring allowance

    function test_ScheduledAllowancePullsOncePerPeriod() public {
        vm.startPrank(parentA);
        uint256 id = vault.setSchedule(uint128(10 * USD), 7 days, uint64(block.timestamp));
        token.approve(address(vault), 100 * USD);
        vm.stopPrank();

        vm.prank(stranger); // anyone can trigger
        vault.pullAllowance(id);
        assertEq(vault.allowanceTotal(), 10 * USD);

        vm.expectRevert(SproutVault.NotDue.selector);
        vault.pullAllowance(id);

        vm.warp(block.timestamp + 21 days); // three periods missed
        vault.pullAllowance(id);
        assertEq(vault.allowanceTotal(), 20 * USD, "missed periods are not batched");
        vm.expectRevert(SproutVault.NotDue.selector);
        vault.pullAllowance(id);

        vm.prank(parentB);
        vault.setScheduleActive(id, false);
        vm.warp(block.timestamp + 7 days);
        vm.expectRevert(SproutVault.InvalidStatus.selector);
        vault.pullAllowance(id);
    }

    function test_ScheduleOnlyPullsFromTheParentWhoSetIt() public {
        vm.prank(parentB);
        token.approve(address(vault), 100 * USD);
        vm.prank(parentA);
        uint256 id = vault.setSchedule(uint128(10 * USD), 7 days, uint64(block.timestamp));
        // parentA never approved the vault, so nothing is pulled from anyone.
        vm.expectRevert();
        vault.pullAllowance(id);
        assertEq(token.balanceOf(parentB), 1_000 * USD);
    }

    // ------------------------------------------------------- Recovery

    function test_ReplacedParentsApprovalNoLongerCounts() public {
        _gift(100 * USD);
        _earn(20 * USD);
        uint256 id = _requestSpend(5 * USD);
        vm.prank(parentA);
        vault.approveRequest(id);

        address newA = makeAddr("newA");
        vm.prank(parentA);
        vault.rotateMyKey(newA);

        vm.prank(parentB);
        vault.approveRequest(id);
        assertEq(token.balanceOf(child), 0, "old key's approval must not count");

        vm.prank(newA);
        vault.approveRequest(id);
        assertEq(token.balanceOf(child), 5 * USD);
    }

    function test_LostParentKeyReplacedAfterTimelockAndCancellable() public {
        address newA = makeAddr("newA");
        vm.prank(parentB);
        vault.proposeParentChange(parentA, newA);
        vm.expectRevert(SproutVault.TooEarly.selector);
        vault.executeParentChange();

        vm.prank(parentA); // the old key is not lost after all
        vault.cancelParentChange();
        vm.expectRevert(SproutVault.NoPendingChange.selector);
        vault.executeParentChange();

        vm.prank(parentB);
        vault.proposeParentChange(parentA, newA);
        vm.warp(block.timestamp + 7 days);
        vault.executeParentChange();
        assertEq(vault.parentA(), newA);
    }

    function test_ChildCannotProposeAndParentCannotReplaceSelfOrBecomeBoth() public {
        vm.prank(child);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.proposeParentChange(parentA, child);
        vm.prank(parentB);
        vm.expectRevert(SproutVault.InvalidAddress.selector);
        vault.proposeParentChange(parentA, parentB); // B can't take both seats
        vm.prank(parentB);
        vm.expectRevert(SproutVault.InvalidAddress.selector);
        vault.proposeParentChange(parentA, child);
    }

    function test_ChildChangeNeedsBothParents() public {
        address newChild = makeAddr("newChild");
        vm.prank(parentA);
        vault.proposeChildChange(newChild);
        vm.prank(parentA);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.confirmChildChange(newChild);
        vm.prank(parentB);
        vault.confirmChildChange(newChild);
        assertEq(vault.child(), newChild);
    }

    // ------------------------------------------------------- Factory

    function test_FactoryAddressIsPredictableAndUnique() public {
        address predicted = factory.predictVault(parentA, parentB, child, 0);
        assertEq(predicted, address(vault));
        vm.prank(parentA);
        vm.expectRevert();
        factory.createVault(parentB, child, address(token), address(pool), address(aToken), 0);
        // A stranger can't claim the family's address: the salt includes the caller.
        vm.prank(stranger);
        address other = factory.createVault(parentB, child, address(token), address(pool), address(aToken), 0);
        assertTrue(other != address(vault));
    }

    function test_CannotReinitialize() public {
        vm.expectRevert();
        vault.initialize(stranger, parentB, child, address(token), address(pool), address(aToken));
        SproutVault impl = SproutVault(factory.implementation());
        vm.expectRevert();
        impl.initialize(stranger, parentB, child, address(token), address(pool), address(aToken));
    }

    // ------------------------------------------------------- Fuzz

    function testFuzz_ReservedNeverExceedsAllowance(uint96 gift, uint96 r1, uint96 r2) public {
        gift = uint96(bound(gift, 1, 500 * USD));
        _gift(gift);
        for (uint256 i; i < 2; i++) {
            uint256 r = bound(i == 0 ? r1 : r2, 1, 600 * USD);
            vm.prank(parentA);
            try vault.createQuest(uint128(r), 0, SproutVault.QuestKind.Task, "", "", "", 0) {} catch {}
            assertLe(vault.reserved(), vault.allowanceTotal());
        }
    }

    function testFuzz_SpendOnlyWithBothApprovals(uint96 amount, bool approveA, bool approveB) public {
        _gift(100 * USD);
        _earn(50 * USD);
        amount = uint96(bound(amount, 1, 50 * USD));
        uint256 id = _requestSpend(amount);
        if (approveA) {
            vm.prank(parentA);
            vault.approveRequest(id);
        }
        if (approveB) {
            vm.prank(parentB);
            vault.approveRequest(id);
        }
        assertEq(token.balanceOf(child), approveA && approveB ? amount : 0);
        assertEq(token.balanceOf(address(vault)) - vault.save(), vault.allowanceTotal());
    }

    // ------------------------------------------------------- Brief §17, end to end

    function test_EndToEndDemo() public {
        // 2. Fund Allowance with 100
        vm.startPrank(parentA);
        token.approve(address(vault), 100 * USD);
        vault.fund(100 * USD, "first deposit");
        // 3. Quest with a $20 reward
        uint256 q = vault.createQuest(uint128(20 * USD), 0, SproutVault.QuestKind.Task, "Read a book", "", "book", 3);
        vm.stopPrank();
        // 4. Child completes it
        vm.startPrank(child);
        vault.startQuest(q);
        vault.submitQuest(q);
        vm.stopPrank();
        // 5-6. One parent verifies, $20 moves to Save
        vm.prank(parentB);
        vault.verifyQuest(q);
        assertEq(vault.save(), 20 * USD);
        assertEq(vault.allowanceTotal(), 80 * USD);
        // 7. Savings goal
        vm.prank(child);
        vault.createGoal(uint128(200 * USD), "New bicycle", "bike");
        // 8-12. $5 Save -> Spend with both parents
        uint256 s = _requestSpend(5 * USD);
        vm.prank(parentA);
        vault.approveRequest(s);
        assertEq(token.balanceOf(child), 0); // 10. still locked
        vm.prank(parentB);
        vault.approveRequest(s);
        assertEq(token.balanceOf(child), 5 * USD);
        // 13. Child pays $2 on their own
        vm.prank(child);
        token.transfer(makeAddr("bakery"), 2 * USD);
        assertEq(token.balanceOf(child), 3 * USD);
        // 14-16. $10 Save -> Grow with one parent
        uint256 g = _requestGrow(10 * USD);
        vm.prank(parentA);
        vault.approveRequest(g);
        assertEq(vault.growValue(), 10 * USD);
        // 17. Withdraw from Grow back to Save
        pool.accrue(address(vault), 40_000);
        vm.prank(parentB);
        vault.withdrawGrow(type(uint256).max);
        assertEq(vault.save(), 15 * USD + 40_000);
        // Unauthorised attempts
        vm.prank(child);
        vm.expectRevert(SproutVault.NotParent.selector);
        vault.withdrawGrow(1);
        vm.prank(parentA);
        vm.expectRevert(SproutVault.NotChild.selector);
        vault.requestSpend(uint128(1 * USD), 3 days, "");
    }
}
