// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {ReentrancyGuardTransient} from "@openzeppelin/contracts/utils/ReentrancyGuardTransient.sol";
import {IAavePool} from "./interfaces/IAavePool.sol";

/// @title SproutVault
/// @notice One vault per child per chain. Holds the child's Allowance, Save and
///         Grow buckets and enforces who may move money between them.
///         Spend is not held here: it is the child's own wallet.
///
///         Allowed moves (everything else has no code path):
///           external  -> Allowance  anyone (plain ERC-20 transfer, or fund())
///           Allowance -> Save       a parent verifies a quest
///           Save      -> Spend      both parents approve the child's request
///           Save      -> Grow       one parent (approves a request, or moves directly)
///           Grow      -> Save       one parent (approves a request, or moves directly)
///           Spend     -> Save       the child (returnToSave)
///
///         There is no owner, admin, pause or upgrade path. Grow can only pay
///         back into this contract, and the Aave pool, aToken and token are fixed
///         at initialization.
contract SproutVault is Initializable, ReentrancyGuardTransient {
    using SafeERC20 for IERC20;

    // ---------------------------------------------------------------------
    // Types
    // ---------------------------------------------------------------------

    enum QuestStatus {
        None,
        Available,
        InProgress,
        AwaitingVerification,
        Completed,
        Rejected,
        Cancelled,
        Expired
    }

    enum QuestKind {
        Task,
        Gift,
        Match
    }

    struct Quest {
        address creator;
        uint128 reward;
        uint64 deadline; // 0 = none
        QuestStatus status;
        QuestKind kind;
    }

    enum RequestKind {
        SaveToSpend,
        SaveToGrow,
        GrowToSave
    }

    enum RequestStatus {
        None,
        Pending,
        Executed,
        Rejected,
        Cancelled,
        Expired
    }

    struct Request {
        RequestKind kind;
        RequestStatus status;
        uint128 amount;
        uint64 createdAt;
        uint64 expiresAt;
        address approverA; // the parentA key that approved, if any
        address approverB; // the parentB key that approved, if any
    }

    struct Goal {
        uint128 target;
        uint128 allocated;
        bool open;
    }

    struct Schedule {
        address funder;
        uint128 amount;
        uint32 period;
        uint64 nextDue;
        bool active;
    }

    struct ParentChange {
        address oldParent;
        address newParent;
        address proposer;
        uint64 eta;
    }

    // ---------------------------------------------------------------------
    // Constants
    // ---------------------------------------------------------------------

    uint64 public constant PARENT_CHANGE_DELAY = 7 days;
    uint64 public constant MIN_REQUEST_TTL = 1 hours;
    uint64 public constant MAX_REQUEST_TTL = 30 days;
    uint32 public constant MIN_SCHEDULE_PERIOD = 1 days;
    uint16 public constant MAX_MATCH_BPS = 10_000;

    // ---------------------------------------------------------------------
    // Configuration (set once)
    // ---------------------------------------------------------------------

    IERC20 public token;
    IAavePool public pool;
    IERC20 public aToken;

    address public parentA;
    address public parentB;
    address public child;

    // ---------------------------------------------------------------------
    // Bucket accounting
    // ---------------------------------------------------------------------

    /// @notice Earned money held in this contract. Includes goal allocations and
    ///         amounts locked by pending requests.
    uint256 public save;
    /// @notice Allowance set aside for open quests.
    uint256 public reserved;
    /// @notice Save locked by pending SaveToSpend / SaveToGrow requests.
    uint256 public locked;
    /// @notice Save assigned to savings goals (virtual, still in Save).
    uint256 public goalAllocated;
    /// @notice Net amount moved into Grow (for display; value is aToken balance).
    uint256 public growPrincipal;

    // Quests, requests, goals, schedules
    uint256 public questCount;
    uint256 public requestCount;
    uint256 public goalCount;
    uint256 public scheduleCount;
    mapping(uint256 => Quest) public quests;
    mapping(uint256 => Request) public requests;
    mapping(uint256 => Goal) public goals;
    mapping(uint256 => Schedule) public schedules;

    // Matching
    address public matchFunder;
    uint16 public matchBps;
    /// @notice Highest total goal allocation ever reached.
    uint256 public allocationHighWater;
    /// @notice Part of the high-water mark that has already been matched.
    uint256 public matchedUpTo;

    // Recovery
    ParentChange public pendingParentChange;
    address public pendingChild;
    address public pendingChildProposer;

    // ---------------------------------------------------------------------
    // Events
    // ---------------------------------------------------------------------

    event VaultInitialized(address parentA, address parentB, address child, address token, address pool, address aToken);
    event FundsAdded(address indexed from, uint256 amount, string memo);

    event QuestCreated(
        uint256 indexed id,
        address indexed creator,
        QuestKind kind,
        uint256 reward,
        uint64 deadline,
        string title,
        string description,
        string icon,
        uint16 steps
    );
    event QuestProgress(uint256 indexed id, uint16 stepsDone);
    event QuestStatusChanged(uint256 indexed id, QuestStatus status, address indexed actor);

    event RequestCreated(uint256 indexed id, RequestKind kind, uint256 amount, uint64 expiresAt, string reason);
    event RequestApproved(uint256 indexed id, address indexed parent);
    event RequestClosed(uint256 indexed id, RequestStatus status, address indexed actor);

    event MovedToSpend(uint256 amount, address indexed child);
    event ReturnedToSave(uint256 amount);
    event GrowDeposited(uint256 amount, address indexed parent);
    event GrowWithdrawn(uint256 amount, address indexed parent);

    event GoalCreated(uint256 indexed id, uint256 target, string name, string icon);
    event GoalAllocationChanged(uint256 indexed id, uint256 allocated, uint256 totalAllocated);
    event GoalClosed(uint256 indexed id);

    event ScheduleSet(uint256 indexed id, address indexed funder, uint256 amount, uint32 period, uint64 nextDue, bool active);
    event AllowancePulled(uint256 indexed id, uint256 amount, uint64 nextDue);

    event MatchingSet(address indexed funder, uint16 bps);
    event MatchFunded(uint256 indexed questId, uint256 amount, uint256 matchedUpTo);

    event ParentChangeProposed(address indexed oldParent, address indexed newParent, address indexed proposer, uint64 eta);
    event ParentChangeCancelled(address indexed by);
    event ParentChanged(address indexed oldParent, address indexed newParent);
    event ChildChangeProposed(address indexed newChild, address indexed proposer);
    event ChildChanged(address indexed oldChild, address indexed newChild);

    // ---------------------------------------------------------------------
    // Errors
    // ---------------------------------------------------------------------

    error NotParent();
    error NotChild();
    error InvalidAddress();
    error InvalidAmount();
    error InsufficientAllowance();
    error InsufficientSave();
    error InvalidStatus();
    error Expired();
    error NotExpired();
    error AlreadyApproved();
    error InvalidTtl();
    error InvalidPeriod();
    error NotDue();
    error NotFunder();
    error NothingToMatch();
    error NoPendingChange();
    error TooEarly();
    error InvalidBps();

    // ---------------------------------------------------------------------
    // Modifiers
    // ---------------------------------------------------------------------

    modifier onlyParent() {
        if (msg.sender != parentA && msg.sender != parentB) revert NotParent();
        _;
    }

    modifier onlyChild() {
        if (msg.sender != child) revert NotChild();
        _;
    }

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address parentA_,
        address parentB_,
        address child_,
        address token_,
        address pool_,
        address aToken_
    ) external initializer {
        if (
            parentA_ == address(0) || parentB_ == address(0) || child_ == address(0) || token_ == address(0)
                || pool_ == address(0) || aToken_ == address(0)
        ) revert InvalidAddress();
        if (parentA_ == parentB_ || parentA_ == child_ || parentB_ == child_) revert InvalidAddress();
        parentA = parentA_;
        parentB = parentB_;
        child = child_;
        token = IERC20(token_);
        pool = IAavePool(pool_);
        aToken = IERC20(aToken_);
        emit VaultInitialized(parentA_, parentB_, child_, token_, pool_, aToken_);
    }

    // ---------------------------------------------------------------------
    // Views
    // ---------------------------------------------------------------------

    /// @notice Allowance = every token in the vault that isn't Save.
    function allowanceTotal() public view returns (uint256) {
        return token.balanceOf(address(this)) - save;
    }

    /// @notice Allowance not reserved by open quests.
    function allowanceAvailable() public view returns (uint256) {
        uint256 total = allowanceTotal();
        return total > reserved ? total - reserved : 0;
    }

    /// @notice Save that is neither locked by a request nor allocated to a goal.
    function saveFree() public view returns (uint256) {
        return save - locked - goalAllocated;
    }

    /// @notice Current value of the Grow position (principal + yield).
    function growValue() public view returns (uint256) {
        return aToken.balanceOf(address(this));
    }

    function isParent(address who) public view returns (bool) {
        return who == parentA || who == parentB;
    }

    // ---------------------------------------------------------------------
    // External -> Allowance
    // ---------------------------------------------------------------------

    /// @notice Labelled deposit into Allowance. A plain ERC-20 transfer to this
    ///         contract lands in Allowance too; this just adds a memo.
    function fund(uint256 amount, string calldata memo) external nonReentrant {
        if (amount == 0) revert InvalidAmount();
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit FundsAdded(msg.sender, amount, memo);
    }

    // ---------------------------------------------------------------------
    // Quests: Allowance -> Save
    // ---------------------------------------------------------------------

    function createQuest(
        uint128 reward,
        uint64 deadline,
        QuestKind kind,
        string calldata title,
        string calldata description,
        string calldata icon,
        uint16 steps
    ) external onlyParent returns (uint256 id) {
        if (kind == QuestKind.Match) revert InvalidStatus(); // only fundMatch() creates these
        id = _createQuest(msg.sender, reward, deadline, kind, QuestStatus.Available, title, description, icon, steps);
    }

    function startQuest(uint256 id) external onlyChild {
        Quest storage q = quests[id];
        if (q.status != QuestStatus.Available) revert InvalidStatus();
        _checkDeadline(q);
        q.status = QuestStatus.InProgress;
        emit QuestStatusChanged(id, QuestStatus.InProgress, msg.sender);
    }

    function reportProgress(uint256 id, uint16 stepsDone) external onlyChild {
        if (quests[id].status != QuestStatus.InProgress) revert InvalidStatus();
        emit QuestProgress(id, stepsDone);
    }

    function submitQuest(uint256 id) external onlyChild {
        Quest storage q = quests[id];
        if (q.status != QuestStatus.Available && q.status != QuestStatus.InProgress) revert InvalidStatus();
        _checkDeadline(q);
        q.status = QuestStatus.AwaitingVerification;
        emit QuestStatusChanged(id, QuestStatus.AwaitingVerification, msg.sender);
    }

    /// @notice Either parent confirms the quest. The reserved reward moves to Save, once.
    function verifyQuest(uint256 id) external onlyParent nonReentrant {
        Quest storage q = quests[id];
        if (q.status != QuestStatus.AwaitingVerification) revert InvalidStatus();
        q.status = QuestStatus.Completed;
        reserved -= q.reward;
        save += q.reward;
        emit QuestStatusChanged(id, QuestStatus.Completed, msg.sender);
    }

    function rejectQuest(uint256 id) external onlyParent {
        Quest storage q = quests[id];
        if (q.status != QuestStatus.AwaitingVerification) revert InvalidStatus();
        _closeQuest(id, q, QuestStatus.Rejected);
    }

    function cancelQuest(uint256 id) external onlyParent {
        Quest storage q = quests[id];
        if (
            q.status != QuestStatus.Available && q.status != QuestStatus.InProgress
                && q.status != QuestStatus.AwaitingVerification
        ) revert InvalidStatus();
        _closeQuest(id, q, QuestStatus.Cancelled);
    }

    /// @notice Anyone may expire a quest whose deadline passed before it was submitted.
    function expireQuest(uint256 id) external {
        Quest storage q = quests[id];
        if (q.status != QuestStatus.Available && q.status != QuestStatus.InProgress) revert InvalidStatus();
        if (q.deadline == 0 || block.timestamp <= q.deadline) revert NotExpired();
        _closeQuest(id, q, QuestStatus.Expired);
    }

    // ---------------------------------------------------------------------
    // Requests: Save -> Spend (2 of 2), Save -> Grow (1 of 2), Grow -> Save (1 of 2)
    // ---------------------------------------------------------------------

    function requestSpend(uint128 amount, uint64 ttl, string calldata reason) external onlyChild returns (uint256) {
        return _createLockingRequest(RequestKind.SaveToSpend, amount, ttl, reason);
    }

    function requestGrow(uint128 amount, uint64 ttl, string calldata reason) external onlyChild returns (uint256) {
        return _createLockingRequest(RequestKind.SaveToGrow, amount, ttl, reason);
    }

    function requestGrowWithdraw(uint128 amount, uint64 ttl, string calldata reason)
        external
        onlyChild
        returns (uint256 id)
    {
        if (amount == 0) revert InvalidAmount();
        id = _newRequest(RequestKind.GrowToSave, amount, ttl, reason);
    }

    /// @notice A parent approves a request by id. The parameters were fixed when
    ///         the child created it. The approval that meets the threshold executes it.
    function approveRequest(uint256 id) external onlyParent nonReentrant {
        Request storage r = requests[id];
        if (r.status != RequestStatus.Pending) revert InvalidStatus();
        if (block.timestamp > r.expiresAt) revert Expired();

        if (msg.sender == parentA) {
            if (r.approverA == parentA) revert AlreadyApproved();
            r.approverA = msg.sender;
        } else {
            if (r.approverB == parentB) revert AlreadyApproved();
            r.approverB = msg.sender;
        }
        emit RequestApproved(id, msg.sender);

        // An approval only counts while the key that gave it is still a parent.
        bool a = r.approverA == parentA;
        bool b = r.approverB == parentB;
        bool met = r.kind == RequestKind.SaveToSpend ? (a && b) : (a || b);
        if (met) _execute(id, r);
    }

    function rejectRequest(uint256 id) external onlyParent {
        Request storage r = requests[id];
        if (r.status != RequestStatus.Pending) revert InvalidStatus();
        _closeRequest(id, r, RequestStatus.Rejected);
    }

    function cancelRequest(uint256 id) external onlyChild {
        Request storage r = requests[id];
        if (r.status != RequestStatus.Pending) revert InvalidStatus();
        _closeRequest(id, r, RequestStatus.Cancelled);
    }

    function expireRequest(uint256 id) external {
        Request storage r = requests[id];
        if (r.status != RequestStatus.Pending) revert InvalidStatus();
        if (block.timestamp <= r.expiresAt) revert NotExpired();
        _closeRequest(id, r, RequestStatus.Expired);
    }

    // ---------------------------------------------------------------------
    // Grow, moved directly by a parent (same 1-of-2 rule as a request)
    // ---------------------------------------------------------------------

    function moveToGrow(uint256 amount) external onlyParent nonReentrant {
        if (amount == 0) revert InvalidAmount();
        if (amount > saveFree()) revert InsufficientSave();
        save -= amount;
        _supply(amount);
    }

    /// @notice Withdraw from Grow back into Save. Pass type(uint256).max for everything.
    function withdrawGrow(uint256 amount) external onlyParent nonReentrant {
        if (amount == 0) revert InvalidAmount();
        _withdraw(amount);
    }

    // ---------------------------------------------------------------------
    // Spend -> Save
    // ---------------------------------------------------------------------

    /// @notice The child puts Spend money back into Save. Needs an ERC-20
    ///         approval for exactly `amount` (batched in one UserOperation by the app).
    function returnToSave(uint256 amount) external onlyChild nonReentrant {
        if (amount == 0) revert InvalidAmount();
        uint256 before = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        uint256 received = token.balanceOf(address(this)) - before;
        save += received;
        emit ReturnedToSave(received);
    }

    // ---------------------------------------------------------------------
    // Savings goals (virtual allocations inside Save)
    // ---------------------------------------------------------------------

    function createGoal(uint128 target, string calldata name, string calldata icon)
        external
        onlyChild
        returns (uint256 id)
    {
        if (target == 0) revert InvalidAmount();
        id = ++goalCount;
        goals[id] = Goal({target: target, allocated: 0, open: true});
        emit GoalCreated(id, target, name, icon);
    }

    function allocateToGoal(uint256 id, uint128 amount) external onlyChild {
        Goal storage g = goals[id];
        if (!g.open) revert InvalidStatus();
        if (amount == 0) revert InvalidAmount();
        if (amount > saveFree()) revert InsufficientSave();
        g.allocated += amount;
        goalAllocated += amount;
        if (goalAllocated > allocationHighWater) allocationHighWater = goalAllocated;
        emit GoalAllocationChanged(id, g.allocated, goalAllocated);
    }

    function releaseFromGoal(uint256 id, uint128 amount) external onlyChild {
        Goal storage g = goals[id];
        if (amount == 0 || amount > g.allocated) revert InvalidAmount();
        g.allocated -= amount;
        goalAllocated -= amount;
        emit GoalAllocationChanged(id, g.allocated, goalAllocated);
    }

    function closeGoal(uint256 id) external onlyChild {
        Goal storage g = goals[id];
        if (!g.open) revert InvalidStatus();
        goalAllocated -= g.allocated;
        g.allocated = 0;
        g.open = false;
        emit GoalAllocationChanged(id, 0, goalAllocated);
        emit GoalClosed(id);
    }

    // ---------------------------------------------------------------------
    // Parental matching
    // ---------------------------------------------------------------------

    /// @notice The calling parent becomes the match funder at `bps` (2000 = 20%).
    function setMatching(uint16 bps) external onlyParent {
        if (bps > MAX_MATCH_BPS) revert InvalidBps();
        matchFunder = msg.sender;
        matchBps = bps;
        emit MatchingSet(msg.sender, bps);
    }

    /// @notice How much the funder owes for goal savings not matched yet.
    function matchOwed() public view returns (uint256) {
        return (allocationHighWater - matchedUpTo) * matchBps / MAX_MATCH_BPS;
    }

    /// @notice The funder pays the owed match into Allowance and it becomes a
    ///         Match quest, released to Save by the normal verify step. Matching
    ///         follows the high-water mark of goal allocations, so moving the same
    ///         money between goals is never matched twice.
    function fundMatch() external nonReentrant returns (uint256 questId) {
        if (msg.sender != matchFunder || !isParent(msg.sender)) revert NotFunder();
        uint256 amount = matchOwed();
        if (amount == 0) revert NothingToMatch();
        matchedUpTo = allocationHighWater;
        token.safeTransferFrom(msg.sender, address(this), amount);
        emit FundsAdded(msg.sender, amount, "match");
        questId = _createQuest(
            msg.sender,
            uint128(amount),
            0,
            QuestKind.Match,
            QuestStatus.AwaitingVerification,
            "Saving bonus",
            "",
            "plus",
            0
        );
        emit MatchFunded(questId, amount, matchedUpTo);
    }

    // ---------------------------------------------------------------------
    // Recurring allowance (pull schedule)
    // ---------------------------------------------------------------------

    /// @notice The calling parent schedules pulls from their own wallet. They
    ///         also need to give this vault an ERC-20 allowance.
    function setSchedule(uint128 amount, uint32 period, uint64 firstDue) external onlyParent returns (uint256 id) {
        if (amount == 0) revert InvalidAmount();
        if (period < MIN_SCHEDULE_PERIOD) revert InvalidPeriod();
        id = ++scheduleCount;
        schedules[id] = Schedule({funder: msg.sender, amount: amount, period: period, nextDue: firstDue, active: true});
        emit ScheduleSet(id, msg.sender, amount, period, firstDue, true);
    }

    function setScheduleActive(uint256 id, bool active) external {
        Schedule storage s = schedules[id];
        if (s.funder == address(0)) revert InvalidStatus();
        if (msg.sender != s.funder && !isParent(msg.sender)) revert NotParent();
        s.active = active;
        emit ScheduleSet(id, s.funder, s.amount, s.period, s.nextDue, active);
    }

    /// @notice Anyone may trigger a due payment. Missed periods are skipped, not
    ///         collected in a batch: one call pays one period.
    function pullAllowance(uint256 id) external nonReentrant {
        Schedule storage s = schedules[id];
        if (!s.active || !isParent(s.funder)) revert InvalidStatus();
        if (block.timestamp < s.nextDue) revert NotDue();
        uint64 missed = uint64((block.timestamp - s.nextDue) / s.period);
        s.nextDue += (missed + 1) * s.period;
        token.safeTransferFrom(s.funder, address(this), s.amount);
        emit FundsAdded(s.funder, s.amount, "allowance");
        emit AllowancePulled(id, s.amount, s.nextDue);
    }

    // ---------------------------------------------------------------------
    // Recovery
    // ---------------------------------------------------------------------

    /// @notice A parent replaces their own key immediately (they hold it).
    function rotateMyKey(address newKey) external onlyParent {
        _checkNewParent(newKey);
        _replaceParent(msg.sender, newKey);
    }

    /// @notice The other parent proposes replacing a lost parent key. Takes effect
    ///         after PARENT_CHANGE_DELAY; the old key can cancel in the meantime.
    function proposeParentChange(address oldParent, address newParent) external onlyParent {
        if (!isParent(oldParent) || oldParent == msg.sender) revert InvalidAddress();
        _checkNewParent(newParent);
        uint64 eta = uint64(block.timestamp) + PARENT_CHANGE_DELAY;
        pendingParentChange = ParentChange({oldParent: oldParent, newParent: newParent, proposer: msg.sender, eta: eta});
        emit ParentChangeProposed(oldParent, newParent, msg.sender, eta);
    }

    function cancelParentChange() external {
        ParentChange memory p = pendingParentChange;
        if (p.eta == 0) revert NoPendingChange();
        if (msg.sender != p.oldParent && msg.sender != p.proposer) revert NotParent();
        delete pendingParentChange;
        emit ParentChangeCancelled(msg.sender);
    }

    function executeParentChange() external {
        ParentChange memory p = pendingParentChange;
        if (p.eta == 0) revert NoPendingChange();
        if (block.timestamp < p.eta) revert TooEarly();
        // Both keys must still be in the same roles as when it was proposed.
        if (!isParent(p.oldParent) || !isParent(p.proposer)) revert InvalidStatus();
        _checkNewParent(p.newParent);
        delete pendingParentChange;
        _replaceParent(p.oldParent, p.newParent);
    }

    /// @notice Changing the child's address needs both parents: one proposes, the other confirms.
    function proposeChildChange(address newChild) external onlyParent {
        if (newChild == address(0) || isParent(newChild) || newChild == child) revert InvalidAddress();
        pendingChild = newChild;
        pendingChildProposer = msg.sender;
        emit ChildChangeProposed(newChild, msg.sender);
    }

    function confirmChildChange(address newChild) external onlyParent {
        if (pendingChild == address(0) || newChild != pendingChild) revert NoPendingChange();
        if (msg.sender == pendingChildProposer || !isParent(pendingChildProposer)) revert NotParent();
        if (isParent(newChild)) revert InvalidAddress();
        address old = child;
        child = newChild;
        pendingChild = address(0);
        pendingChildProposer = address(0);
        emit ChildChanged(old, newChild);
    }

    // ---------------------------------------------------------------------
    // Internals
    // ---------------------------------------------------------------------

    function _createQuest(
        address creator,
        uint128 reward,
        uint64 deadline,
        QuestKind kind,
        QuestStatus status,
        string memory title,
        string memory description,
        string memory icon,
        uint16 steps
    ) internal returns (uint256 id) {
        if (reward == 0) revert InvalidAmount();
        if (deadline != 0 && deadline <= block.timestamp) revert Expired();
        if (reward > allowanceAvailable()) revert InsufficientAllowance();
        reserved += reward;
        id = ++questCount;
        quests[id] = Quest({creator: creator, reward: reward, deadline: deadline, status: status, kind: kind});
        emit QuestCreated(id, creator, kind, reward, deadline, title, description, icon, steps);
        emit QuestStatusChanged(id, status, creator);
    }

    function _checkDeadline(Quest storage q) internal view {
        if (q.deadline != 0 && block.timestamp > q.deadline) revert Expired();
    }

    function _closeQuest(uint256 id, Quest storage q, QuestStatus status) internal {
        q.status = status;
        reserved -= q.reward;
        emit QuestStatusChanged(id, status, msg.sender);
    }

    function _createLockingRequest(RequestKind kind, uint128 amount, uint64 ttl, string calldata reason)
        internal
        returns (uint256 id)
    {
        if (amount == 0) revert InvalidAmount();
        if (amount > saveFree()) revert InsufficientSave();
        locked += amount;
        id = _newRequest(kind, amount, ttl, reason);
    }

    function _newRequest(RequestKind kind, uint128 amount, uint64 ttl, string calldata reason)
        internal
        returns (uint256 id)
    {
        if (ttl < MIN_REQUEST_TTL || ttl > MAX_REQUEST_TTL) revert InvalidTtl();
        id = ++requestCount;
        uint64 expiresAt = uint64(block.timestamp) + ttl;
        requests[id] = Request({
            kind: kind,
            status: RequestStatus.Pending,
            amount: amount,
            createdAt: uint64(block.timestamp),
            expiresAt: expiresAt,
            approverA: address(0),
            approverB: address(0)
        });
        emit RequestCreated(id, kind, amount, expiresAt, reason);
    }

    function _execute(uint256 id, Request storage r) internal {
        r.status = RequestStatus.Executed;
        uint256 amount = r.amount;
        if (r.kind == RequestKind.SaveToSpend) {
            locked -= amount;
            save -= amount;
            token.safeTransfer(child, amount);
            emit MovedToSpend(amount, child);
        } else if (r.kind == RequestKind.SaveToGrow) {
            locked -= amount;
            save -= amount;
            _supply(amount);
        } else {
            _withdraw(amount);
        }
        emit RequestClosed(id, RequestStatus.Executed, msg.sender);
    }

    function _closeRequest(uint256 id, Request storage r, RequestStatus status) internal {
        r.status = status;
        if (r.kind != RequestKind.GrowToSave) locked -= r.amount;
        emit RequestClosed(id, status, msg.sender);
    }

    /// @dev Save -> Grow. Exact approval, supplied on behalf of this vault, approval reset.
    function _supply(uint256 amount) internal {
        token.forceApprove(address(pool), amount);
        pool.supply(address(token), amount, address(this), 0);
        token.forceApprove(address(pool), 0);
        growPrincipal += amount;
        emit GrowDeposited(amount, msg.sender);
    }

    /// @dev Grow -> Save. The receiver is always this vault.
    function _withdraw(uint256 amount) internal {
        uint256 before = token.balanceOf(address(this));
        pool.withdraw(address(token), amount, address(this));
        uint256 received = token.balanceOf(address(this)) - before;
        if (received == 0) revert InvalidAmount();
        save += received;
        growPrincipal = received >= growPrincipal ? 0 : growPrincipal - received;
        emit GrowWithdrawn(received, msg.sender);
    }

    function _checkNewParent(address newParent) internal view {
        if (newParent == address(0) || isParent(newParent) || newParent == child) revert InvalidAddress();
    }

    function _replaceParent(address oldParent, address newParent) internal {
        if (oldParent == parentA) parentA = newParent;
        else parentB = newParent;
        if (matchFunder == oldParent) matchFunder = newParent;
        if (pendingChildProposer == oldParent) {
            pendingChild = address(0);
            pendingChildProposer = address(0);
        }
        emit ParentChanged(oldParent, newParent);
    }
}
