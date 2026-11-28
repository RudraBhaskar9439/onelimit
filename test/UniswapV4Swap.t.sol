// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IPoolManager} from "@uniswap/v4-core/src/interfaces/IPoolManager.sol";
import {PoolKey} from "@uniswap/v4-core/src/types/PoolKey.sol";
import {ModifyLiquidityParams} from "@uniswap/v4-core/src/types/PoolOperation.sol";
import {BalanceDelta} from "@uniswap/v4-core/src/types/BalanceDelta.sol";
import {IToken} from "../src/TradeInterfaces.sol";
import {Quota} from "../src/Quota.sol";
import {TradingVault} from "../src/TradingVault.sol";
import {UniswapV4Swap} from "../src/UniswapV4Swap.sol";
import {DemoToken} from "../src/DemoToken.sol";

interface FixtureVm {
    function getCode(string calldata artifact) external view returns (bytes memory);
    function prank(address sender) external;
    function expectRevert(bytes4 selector) external;
    function mockCall(address target, bytes calldata callData, bytes calldata response) external;
}

interface ILiquidityFixture {
    function modifyLiquidity(PoolKey calldata key, ModifyLiquidityParams calldata params, bytes calldata hookData)
        external
        payable
        returns (BalanceDelta);
}

contract UniswapV4SwapTest {
    FixtureVm private constant vm = FixtureVm(address(uint160(uint256(keccak256("hevm cheat code")))));
    string private constant ARTIFACT_ROOT = "node_modules/@uniswap/v4-core/out/";
    uint160 private constant FORWARD_PRICE = 1771595571142957102961017161607260;
    uint160 private constant REVERSE_PRICE = 3543191142285914205922034;
    address private constant AGENT = address(0xA6E);
    address private constant PROXY = address(0x2020);
    address private constant COORDINATOR = address(0x3030);
    bytes32 private constant ORDER = keccak256("v4-order");

    IPoolManager private manager;
    DemoToken private usd;
    DemoToken private weth;
    UniswapV4Swap private adapter;
    TradingVault private vault;

    function setUp() public {
        address deployedManager = block.chainid == 84532
            ? 0x05E73354cFDd6745C338b50BcFDfA3Aa6fA03408
            : block.chainid == 1301 ? 0x00B036B58a818B1BC34d502D3fE730Db729e62AC : address(0);
        manager = IPoolManager(
            deployedManager == address(0)
                ? _deploy("PoolManager.sol/PoolManager.json", abi.encode(address(this)))
                : deployedManager
        );
        require(address(manager).code.length != 0, "missing fork PoolManager");
        address liquidity = _deploy("PoolModifyLiquidityTest.sol/PoolModifyLiquidityTest.json", abi.encode(manager));
        usd = new DemoToken("Demo USDC", "dUSDC", 6, 1_000_000e6);
        weth = new DemoToken("Demo WETH", "dWETH", 18, 100 ether);
        adapter = new UniswapV4Swap(manager, address(usd), address(weth), 3000, 60);
        manager.initialize(adapter.poolKey(), adapter.zeroForOne() ? FORWARD_PRICE : REVERSE_PRICE);
        usd.approve(liquidity, 1_000_000e6);
        weth.approve(liquidity, 100 ether);
        ILiquidityFixture(liquidity)
            .modifyLiquidity(adapter.poolKey(), ModifyLiquidityParams(-887220, 887220, 1e15, bytes32(0)), "");

        vault = new TradingVault(
            TradingVault.Config(
                address(this),
                AGENT,
                IToken(address(usd)),
                IToken(address(weth)),
                adapter,
                300e6,
                keccak256("v4-fixture"),
                block.chainid == 1301 ? 84532 : 1301,
                PROXY,
                COORDINATOR
            )
        );
        usd.approve(address(vault), 500e6);
        vault.deposit(500e6);
        vault.linkPeer(address(0x4040));
    }

    function testVaultSwapsThroughTheCanonicalPoolManager() public {
        uint256 beforeOut = weth.balanceOf(address(this));
        vm.prank(AGENT);
        uint256 amountOut = vault.submitAndExecute(ORDER, 300e6, 0.14 ether, uint64(block.timestamp + 20));
        require(amountOut >= 0.14 ether && amountOut < 0.15 ether, "unexpected output");
        require(weth.balanceOf(address(this)) - beforeOut == amountOut, "owner did not receive output");
        require(usd.balanceOf(address(vault)) == 200e6 && vault.spent() == 300e6, "wrong accounting");
    }

    function testMinimumOutputFailurePreservesCreditAndFunds() public {
        uint256 beforeOut = weth.balanceOf(address(this));
        vm.prank(AGENT);
        bytes32 transferId = vault.submitAndRequest(ORDER, 400e6, 1 ether, uint64(block.timestamp + 20));
        vm.prank(PROXY);
        vault.applyQuota(COORDINATOR, transferId, Quota.Outcome.Released);

        require(vault.available() == 400e6 && vault.spent() == 0, "credit lost on failed swap");
        require(weth.balanceOf(address(this)) == beforeOut && usd.balanceOf(address(vault)) == 500e6, "tokens moved");
        vm.prank(AGENT);
        vault.submitAndExecute(keccak256("fresh-quote"), 400e6, 0.18 ether, uint64(block.timestamp + 20));
        require(vault.spent() == 400e6, "retained credit could not be spent");
    }

    function testConfiguredCallbackGasCoversCreditAndSwap() public {
        uint256 beforeOut = weth.balanceOf(address(this));
        vm.prank(AGENT);
        bytes32 transferId = vault.submitAndRequest(ORDER, 400e6, 0.185 ether, uint64(block.timestamp + 20));
        vm.prank(PROXY);
        (bool success,) = address(vault).call{gas: 650_000}(
            abi.encodeCall(vault.applyQuota, (COORDINATOR, transferId, Quota.Outcome.Released))
        );
        require(success && vault.spent() == 400e6 && vault.available() == 0, "callback failed to settle");
        require(weth.balanceOf(address(this)) >= beforeOut + 0.185 ether, "callback missed owner payout");
    }

    function testCallbackInsertionRequiresThePoolManager() public {
        vm.expectRevert(UniswapV4Swap.UnauthorizedCallback.selector);
        adapter.unlockCallback("");
    }

    function testAdapterRejectsInvalidPoolAndSwapConfiguration() public {
        vm.expectRevert(UniswapV4Swap.InvalidPool.selector);
        new UniswapV4Swap(IPoolManager(address(0)), address(usd), address(weth), 3000, 60);
        vm.expectRevert(UniswapV4Swap.InvalidPool.selector);
        new UniswapV4Swap(manager, address(usd), address(usd), 3000, 60);
        vm.expectRevert(UniswapV4Swap.InvalidSwap.selector);
        adapter.swapExactInput(0, 1, address(this));
        vm.expectRevert(UniswapV4Swap.InvalidSwap.selector);
        adapter.swapExactInput(1, 1, address(0));
        vm.expectRevert(UniswapV4Swap.InvalidSwap.selector);
        adapter.swapExactInput(uint256(uint128(type(int128).max)) + 1, 1, address(this));
    }

    function testAdapterRejectsAnyUnexpectedInputDelta() public {
        usd.approve(address(adapter), 100e6);
        vm.mockCall(
            address(manager), abi.encodeWithSelector(IPoolManager.swap.selector), abi.encode(BalanceDelta.wrap(-1))
        );
        uint256 before = usd.balanceOf(address(this));
        vm.expectRevert(UniswapV4Swap.IncorrectSettlement.selector);
        adapter.swapExactInput(100e6, 1, address(this));
        require(usd.balanceOf(address(this)) == before, "unexpected debit moved tokens");
    }

    function testWrongSettledAmountRevertsThePoolAndVaultTogether() public {
        vm.mockCall(address(manager), abi.encodeWithSelector(IPoolManager.settle.selector), abi.encode(0));
        uint256 balance = weth.balanceOf(address(this));
        vm.expectRevert(UniswapV4Swap.IncorrectSettlement.selector);
        vm.prank(AGENT);
        vault.submitAndExecute(ORDER, 300e6, 0.14 ether, uint64(block.timestamp + 20));
        require(vault.available() == 300e6 && vault.spent() == 0, "reverted settlement changed quota");
        require(usd.balanceOf(address(vault)) == 500e6 && weth.balanceOf(address(this)) == balance, "funds moved");
    }

    function testReverseSwapUsesTheOtherSignedCurrencyDelta() public {
        UniswapV4Swap reverse = new UniswapV4Swap(manager, address(weth), address(usd), 3000, 60);
        uint256 beforeUsd = usd.balanceOf(address(this));
        uint256 beforeWeth = weth.balanceOf(address(this));
        weth.approve(address(reverse), 0.1 ether);
        reverse.swapExactInput(0.1 ether, 190e6, address(this));
        require(beforeWeth - weth.balanceOf(address(this)) == 0.1 ether, "wrong reverse input");
        require(usd.balanceOf(address(this)) - beforeUsd >= 190e6, "reverse swap missed minimum");
    }

    function _deploy(string memory name, bytes memory args) private returns (address deployed) {
        bytes memory code = abi.encodePacked(vm.getCode(string.concat(ARTIFACT_ROOT, name)), args);
        assembly ("memory-safe") {
            deployed := create(0, add(code, 32), mload(code))
        }
        require(deployed != address(0), "fixture deployment failed");
    }
}
