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

    function testCallbackInsertionRequiresThePoolManager() public {
        vm.expectRevert(UniswapV4Swap.UnauthorizedCallback.selector);
        adapter.unlockCallback("");
    }

    function _deploy(string memory name, bytes memory args) private returns (address deployed) {
        bytes memory code = abi.encodePacked(vm.getCode(string.concat(ARTIFACT_ROOT, name)), args);
        assembly ("memory-safe") {
            deployed := create(0, add(code, 32), mload(code))
        }
        require(deployed != address(0), "fixture deployment failed");
    }
}
