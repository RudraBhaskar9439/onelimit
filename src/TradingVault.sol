// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IToken, IExactInputSwap} from "./TradeInterfaces.sol";
import {OmniReceiver} from "./Omni.sol";
import {Quota} from "./Quota.sol";

contract TradingVault is OmniReceiver {
    error InvalidOrder();
    error ExpiredOrder();
    error InsufficientAllowance();
    error InsufficientFunds();
    error SwapAmountsMismatch();
    error TokenTransferFailed();
    error ReentrantCall();
    error InvalidTransfer();
    error PendingTransfer();
    error NoShortfall();

    event VaultFunded(uint256 amount);
    event VaultWithdrawn(uint256 amount);
    event OrderSubmitted(bytes32 indexed orderId, uint256 amountIn, uint256 minimumOut, uint64 deadline);
    event OrderFilled(bytes32 indexed orderId, uint256 amountIn, uint256 amountOut, uint256 remaining);
    event BudgetRequested(bytes32 indexed transferId, Quota.Move move);
    event BudgetDecided(bytes32 indexed transferId, Quota.Outcome outcome);
    event BudgetApplied(bytes32 indexed transferId, Quota.Outcome outcome);
    event FillDeferred(bytes32 indexed orderId, bytes4 reason);

    uint256 private constant AUTO_FILL_GAS = 400_000;
    uint256 private constant FINALIZE_GAS = 35_000;

    struct Config {
        address owner;
        address agent;
        IToken input;
        IToken output;
        IExactInputSwap adapter;
        uint128 initialAllowance;
        bytes32 budgetId;
        uint256 peerChain;
        address proxy;
        address coordinator;
    }

    struct Order {
        uint128 amountIn;
        uint128 minimumOut;
        uint64 deadline;
        bool filled;
    }

    address public immutable owner;
    address public immutable agent;
    IToken public immutable input;
    IToken public immutable output;
    IExactInputSwap public immutable adapter;
    bytes32 public immutable budgetId;
    uint256 public immutable chain;
    uint256 public immutable peerChain;
    address public peerVault;
    uint256 public available;
    uint256 public spent;
    bytes32 public pendingTransfer;
    mapping(bytes32 => Order) public orders;
    mapping(bytes32 => Quota.Outcome) public sourceDecisions;
    mapping(bytes32 => Quota.Outcome) public destinationDecisions;
    mapping(bytes32 => Quota.Move) private requests;
    uint64 private nextNonce;
    bool private entered;

    constructor(Config memory config) OmniReceiver(config.proxy, config.coordinator) {
        if (
            config.owner == address(0) || config.agent == address(0) || address(config.input).code.length == 0
                || address(config.output).code.length == 0 || address(config.input) == address(config.output)
                || address(config.adapter).code.length == 0 || config.budgetId == bytes32(0) || config.peerChain == 0
                || config.peerChain == block.chainid
        ) revert InvalidConfiguration();
        owner = config.owner;
        agent = config.agent;
        input = config.input;
        output = config.output;
        adapter = config.adapter;
        available = config.initialAllowance;
        budgetId = config.budgetId;
        chain = block.chainid;
        peerChain = config.peerChain;
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    modifier onlyAgent() {
        if (msg.sender != agent) revert Unauthorized();
        _;
    }

    modifier nonReentrant() {
        if (entered) revert ReentrantCall();
        entered = true;
        _;
        entered = false;
    }

    function linkPeer(address peer) external onlyOwner {
        if (peer == address(0) || peerVault != address(0)) revert InvalidConfiguration();
        peerVault = peer;
    }

    function deposit(uint256 amount) external onlyOwner nonReentrant {
        if (!input.transferFrom(owner, address(this), amount)) revert TokenTransferFailed();
        emit VaultFunded(amount);
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        if (!input.transfer(owner, amount)) revert TokenTransferFailed();
        emit VaultWithdrawn(amount);
    }

    function submitOrder(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline) external onlyAgent {
        _submitOrder(orderId, amountIn, minimumOut, deadline);
    }

    function submitAndExecute(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline)
        external
        onlyAgent
        nonReentrant
        returns (uint256)
    {
        _submitOrder(orderId, amountIn, minimumOut, deadline);
        return _executeOrder(orderId);
    }

    function submitAndRequest(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline)
        external
        onlyAgent
        returns (bytes32)
    {
        _submitOrder(orderId, amountIn, minimumOut, deadline);
        return _requestQuota(orderId);
    }

    function _submitOrder(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline) private {
        if (orderId == bytes32(0) || amountIn == 0 || minimumOut == 0 || orders[orderId].amountIn != 0) {
            revert InvalidOrder();
        }
        if (block.timestamp >= deadline) revert ExpiredOrder();
        orders[orderId] = Order(amountIn, minimumOut, deadline, false);
        emit OrderSubmitted(orderId, amountIn, minimumOut, deadline);
    }

    function executeOrder(bytes32 orderId) external onlyAgent nonReentrant returns (uint256) {
        return _executeOrder(orderId);
    }

    // A separate call rolls back only the swap if the router or order rejects it.
    function executeFromCredit(bytes32 orderId) external {
        if (msg.sender != address(this) || !entered) revert Unauthorized();
        _executeOrder(orderId);
    }

    function _executeOrder(bytes32 orderId) private returns (uint256 amountOut) {
        Order storage order = _openOrder(orderId);
        uint256 amountIn = order.amountIn;
        if (available < amountIn) revert InsufficientAllowance();

        uint256 inputBefore = input.balanceOf(address(this));
        if (inputBefore < amountIn) revert InsufficientFunds();
        uint256 outputBefore = output.balanceOf(owner);

        order.filled = true;
        available -= amountIn;
        spent += amountIn;

        if (!input.approve(address(adapter), amountIn)) revert TokenTransferFailed();
        adapter.swapExactInput(amountIn, order.minimumOut, owner);
        if (!input.approve(address(adapter), 0)) revert TokenTransferFailed();

        uint256 outputAfter = output.balanceOf(owner);
        if (
            input.balanceOf(address(this)) != inputBefore - amountIn || outputAfter < outputBefore
                || outputAfter - outputBefore < order.minimumOut
        ) {
            revert SwapAmountsMismatch();
        }
        amountOut = outputAfter - outputBefore;
        emit OrderFilled(orderId, amountIn, amountOut, available);
    }

    function requestQuota(bytes32 orderId) external onlyAgent returns (bytes32 transferId) {
        return _requestQuota(orderId);
    }

    function _requestQuota(bytes32 orderId) private returns (bytes32 transferId) {
        if (peerVault == address(0)) revert InvalidConfiguration();
        if (pendingTransfer != bytes32(0)) revert PendingTransfer();
        Order storage order = _openOrder(orderId);
        if (available >= order.amountIn) revert NoShortfall();

        Quota.Move memory move = Quota.Move({
            budgetId: budgetId,
            sourceChain: peerChain,
            destinationChain: chain,
            sourceVault: peerVault,
            destinationVault: address(this),
            orderId: orderId,
            amount: uint128(order.amountIn - available),
            deadline: order.deadline,
            nonce: ++nextNonce
        });
        transferId = Quota.id(move);
        requests[transferId] = move;
        pendingTransfer = transferId;
        emit BudgetRequested(transferId, move);
    }

    function requestedMove(bytes32 transferId) external view returns (Quota.Move memory) {
        return requests[transferId];
    }

    function releaseQuota(address sender, Quota.Move calldata move) external onlyCallback(sender) nonReentrant {
        if (
            peerVault == address(0) || move.budgetId != budgetId || move.sourceVault != address(this)
                || move.destinationVault != peerVault || move.sourceChain != chain || move.destinationChain != peerChain
                || move.amount == 0 || move.nonce == 0 || move.orderId == bytes32(0)
        ) revert InvalidTransfer();

        bytes32 transferId = Quota.id(move);
        if (sourceDecisions[transferId] != Quota.Outcome.Unset) return;

        Quota.Outcome outcome = Quota.Outcome.Denied;
        if (block.timestamp < move.deadline && available >= move.amount) {
            available -= move.amount;
            outcome = Quota.Outcome.Released;
        }
        sourceDecisions[transferId] = outcome;
        emit BudgetDecided(transferId, outcome);
    }

    function applyQuota(address sender, bytes32 transferId, Quota.Outcome outcome)
        external
        onlyCallback(sender)
        nonReentrant
    {
        if (outcome == Quota.Outcome.Unset) revert InvalidTransfer();
        Quota.Outcome previous = destinationDecisions[transferId];
        if (previous != Quota.Outcome.Unset) {
            if (previous != outcome) revert InvalidTransfer();
            return;
        }
        if (transferId == bytes32(0) || pendingTransfer != transferId) revert InvalidTransfer();

        delete pendingTransfer;
        destinationDecisions[transferId] = outcome;
        Quota.Move storage move = requests[transferId];
        if (outcome == Quota.Outcome.Released) available += move.amount;
        emit BudgetApplied(transferId, outcome);
        if (outcome == Quota.Outcome.Released && !orders[move.orderId].filled) _tryFill(move.orderId);
    }

    function _tryFill(bytes32 orderId) private {
        if (gasleft() < AUTO_FILL_GAS + FINALIZE_GAS) {
            emit FillDeferred(orderId, bytes4(0));
            return;
        }

        // Copy only the first four bytes of a revert, even if an adapter returns a larger payload.
        bytes memory payload = abi.encodeCall(this.executeFromCredit, (orderId));
        bytes4 reason;
        bool ok;
        uint256 gasLimit = AUTO_FILL_GAS;
        assembly ("memory-safe") {
            ok := call(gasLimit, address(), 0, add(payload, 32), mload(payload), 0, 0)
            if iszero(ok) {
                mstore(0, 0)
                if gt(returndatasize(), 3) { returndatacopy(0, 0, 4) }
                reason := mload(0)
            }
        }
        if (!ok) emit FillDeferred(orderId, reason);
    }

    function announceRequest(bytes32 transferId) external {
        if (transferId == bytes32(0) || transferId != pendingTransfer) revert InvalidTransfer();
        emit BudgetRequested(transferId, requests[transferId]);
    }

    function announceDecision(bytes32 transferId) external {
        Quota.Outcome outcome = sourceDecisions[transferId];
        if (outcome == Quota.Outcome.Unset) revert InvalidTransfer();
        emit BudgetDecided(transferId, outcome);
    }

    function announceApplied(bytes32 transferId) external {
        Quota.Outcome outcome = destinationDecisions[transferId];
        if (outcome == Quota.Outcome.Unset) revert InvalidTransfer();
        emit BudgetApplied(transferId, outcome);
    }

    function _openOrder(bytes32 orderId) internal view returns (Order storage order) {
        order = orders[orderId];
        if (order.amountIn == 0 || order.filled) revert InvalidOrder();
        if (block.timestamp >= order.deadline) revert ExpiredOrder();
    }
}
