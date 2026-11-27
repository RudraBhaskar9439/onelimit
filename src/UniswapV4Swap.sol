// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IUnlockCallback} from "@uniswap/v4-core/src/interfaces/callback/IUnlockCallback.sol";
import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {IHooks} from "@uniswap/v4-core/src/interfaces/IHooks.sol";
import {Currency} from "@uniswap/v4-core/src/types/Currency.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {SwapParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta, BalanceDeltaLibrary} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {TickMath} from "@uniswap/v4-core/src/libraries/TickMath.sol";
import {IExactInputSwap, IToken} from "./TradeInterfaces.sol";

contract UniswapV4Swap is IExactInputSwap, IUnlockCallback {
    using BalanceDeltaLibrary for BalanceDelta;

    error InvalidPool();
    error InvalidSwap();
    error UnauthorizedCallback();
    error IncorrectSettlement();
    error MinimumOutput();

    IPoolManager public immutable manager;
    address public immutable input;
    address public immutable output;
    uint24 public immutable fee;
    int24 public immutable tickSpacing;
    bool public immutable zeroForOne;

    constructor(IPoolManager manager_, address input_, address output_, uint24 fee_, int24 tickSpacing_) {
        if (
            address(manager_).code.length == 0 || input_.code.length == 0 || output_.code.length == 0
                || input_ == output_ || fee_ >= 1_000_000 || tickSpacing_ <= 0
        ) revert InvalidPool();
        manager = manager_;
        input = input_;
        output = output_;
        fee = fee_;
        tickSpacing = tickSpacing_;
        zeroForOne = input_ < output_;
    }

    function poolKey() public view returns (PoolKey memory key) {
        (address token0, address token1) = zeroForOne ? (input, output) : (output, input);
        key = PoolKey(Currency.wrap(token0), Currency.wrap(token1), fee, tickSpacing, IHooks(address(0)));
    }

    function swapExactInput(uint256 amountIn, uint256 minimumOut, address recipient) external {
        if (
            amountIn == 0 || amountIn > uint256(uint128(type(int128).max)) || minimumOut == 0 || recipient == address(0)
        ) {
            revert InvalidSwap();
        }
        manager.unlock(abi.encode(msg.sender, recipient, amountIn, minimumOut));
    }

    function unlockCallback(bytes calldata data) external returns (bytes memory) {
        if (msg.sender != address(manager)) revert UnauthorizedCallback();
        (address payer, address recipient, uint256 amountIn, uint256 minimumOut) =
            abi.decode(data, (address, address, uint256, uint256));
        bool direction = zeroForOne;
        BalanceDelta delta = manager.swap(
            poolKey(),
            SwapParams(
                direction, -int256(amountIn), direction ? TickMath.MIN_SQRT_PRICE + 1 : TickMath.MAX_SQRT_PRICE - 1
            ),
            ""
        );
        int128 debit = direction ? delta.amount0() : delta.amount1();
        int128 credit = direction ? delta.amount1() : delta.amount0();
        if (int256(debit) != -int256(amountIn)) revert IncorrectSettlement();
        if (credit <= 0 || uint256(uint128(credit)) < minimumOut) revert MinimumOutput();

        manager.sync(Currency.wrap(input));
        if (!IToken(input).transferFrom(payer, address(manager), amountIn) || manager.settle() != amountIn) {
            revert IncorrectSettlement();
        }
        manager.take(Currency.wrap(output), recipient, uint256(uint128(credit)));
        return "";
    }
}
