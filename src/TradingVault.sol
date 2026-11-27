// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IToken, IExactInputSwap} from "./TradeInterfaces.sol";

contract TradingVault {
    error Unauthorized();
    error InvalidConfiguration();
    error InvalidOrder();
    error ExpiredOrder();
    error InsufficientAllowance();
    error InsufficientFunds();
    error SwapAmountsMismatch();
    error TokenTransferFailed();
    error ReentrantCall();
    event VaultFunded(uint256 amount);
    event VaultWithdrawn(uint256 amount);
    event OrderSubmitted(bytes32 indexed orderId, uint256 amountIn, uint256 minimumOut, uint64 deadline);
    event OrderFilled(bytes32 indexed orderId, uint256 amountIn, uint256 amountOut, uint256 remaining);

    struct Config {
        address owner;
        address agent;
        IToken input;
        IToken output;
        IExactInputSwap adapter;
        uint128 initialAllowance;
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
    uint256 public available;
    uint256 public spent;
    mapping(bytes32 => Order) public orders;
    bool private entered;

    constructor(Config memory config) {
        if (
            config.owner == address(0) || config.agent == address(0) || address(config.input).code.length == 0
                || address(config.output).code.length == 0 || address(config.input) == address(config.output)
                || address(config.adapter).code.length == 0
        ) revert InvalidConfiguration();
        owner = config.owner;
        agent = config.agent;
        input = config.input;
        output = config.output;
        adapter = config.adapter;
        available = config.initialAllowance;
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

    function deposit(uint256 amount) external onlyOwner nonReentrant {
        if (!input.transferFrom(owner, address(this), amount)) revert TokenTransferFailed();
        emit VaultFunded(amount);
    }

    function withdraw(uint256 amount) external onlyOwner nonReentrant {
        if (!input.transfer(owner, amount)) revert TokenTransferFailed();
        emit VaultWithdrawn(amount);
    }

    function submitOrder(bytes32 orderId, uint128 amountIn, uint128 minimumOut, uint64 deadline) external onlyAgent {
        if (orderId == bytes32(0) || amountIn == 0 || minimumOut == 0 || orders[orderId].amountIn != 0) {
            revert InvalidOrder();
        }
        if (block.timestamp >= deadline) revert ExpiredOrder();
        orders[orderId] = Order(amountIn, minimumOut, deadline, false);
        emit OrderSubmitted(orderId, amountIn, minimumOut, deadline);
    }

    function executeOrder(bytes32 orderId) external onlyAgent nonReentrant returns (uint256 amountOut) {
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
        if (input.balanceOf(address(this)) != inputBefore - amountIn || outputAfter < outputBefore + order.minimumOut) {
            revert SwapAmountsMismatch();
        }
        amountOut = outputAfter - outputBefore;
        emit OrderFilled(orderId, amountIn, amountOut, available);
    }

    function _openOrder(bytes32 orderId) internal view returns (Order storage order) {
        order = orders[orderId];
        if (order.amountIn == 0 || order.filled) revert InvalidOrder();
        if (block.timestamp >= order.deadline) revert ExpiredOrder();
    }
}
