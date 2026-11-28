// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TradingVault} from "../src/TradingVault.sol";
import {IToken, IExactInputSwap} from "../src/TradeInterfaces.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {OmniPayer} from "../src/Omni.sol";

interface Vm {
    struct Log {
        bytes32[] topics;
        bytes data;
        address emitter;
    }

    function prank(address sender) external;
    function expectRevert(bytes4 selector) external;
    function warp(uint256 timestamp) external;
    function chainId(uint256 chainId_) external;
    function recordLogs() external;
    function getRecordedLogs() external returns (Log[] memory);
    function deal(address account, uint256 balance) external;
    function mockCall(address target, bytes calldata callData, bytes calldata response) external;
    function clearMockedCalls() external;
}

contract MockSwap is IExactInputSwap {
    IToken private immutable input;
    IToken private immutable output;
    bool public wrongInput;
    bool public wrongOutput;

    constructor(IToken input_, IToken output_) {
        input = input_;
        output = output_;
    }

    function setMismatch(bool skipInput, bool skipOutput) external {
        wrongInput = skipInput;
        wrongOutput = skipOutput;
    }

    function swapExactInput(uint256 amountIn, uint256 minimumOut, address recipient) external {
        if (!wrongInput) require(input.transferFrom(msg.sender, address(this), amountIn), "input transfer");
        if (!wrongOutput) require(output.transfer(recipient, minimumOut), "output transfer");
    }
}

contract TradingVaultTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant AGENT = address(0xA6E);
    address private constant STRANGER = address(0xBAD);
    bytes32 private constant ORDER = keccak256("buy");

    DemoToken private usdc;
    DemoToken private weth;
    MockSwap private adapter;
    TradingVault private vault;

    function setUp() public {
        usdc = new DemoToken("Demo USDC", "dUSDC", 6, 2_000e6);
        weth = new DemoToken("Demo WETH", "dWETH", 18, 2 ether);
        adapter = new MockSwap(IToken(address(usdc)), IToken(address(weth)));
        require(weth.transfer(address(adapter), 2 ether), "fund swap");
        vault = new TradingVault(_config(AGENT, adapter));
        usdc.approve(address(vault), 500e6);
    }

    function testExactLimitSwapDebitsQuotaAndPaysOwner() public {
        vault.deposit(500e6);
        _submit(300e6);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);

        require(vault.available() == 0 && vault.spent() == 300e6, "wrong quota");
        require(usdc.balanceOf(address(vault)) == 200e6, "wrong vault balance");
        require(weth.balanceOf(address(this)) == 0.1 ether, "wrong output recipient");
        require(usdc.allowance(address(vault), address(adapter)) == 0, "approval left open");
    }

    function testFundsAndAllowanceAreSeparate() public {
        vault.deposit(500e6);
        _submit(301e6);
        vm.expectRevert(TradingVault.InsufficientAllowance.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);

        require(vault.available() == 300e6 && vault.spent() == 0, "failed trade debited quota");
    }

    function testUnfundedOrderCannotSpend() public {
        _submit(100e6);
        vm.expectRevert(TradingVault.InsufficientFunds.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
    }

    function testExpiredOrderFailsAtDeadline() public {
        vault.deposit(500e6);
        _submit(300e6);
        vm.warp(block.timestamp + 10);
        vm.expectRevert(TradingVault.ExpiredOrder.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
    }

    function testRevertedSwapCanBeRetriedWithoutLosingAllowance() public {
        vault.deposit(500e6);
        _submit(300e6);
        adapter.setMismatch(false, true);
        vm.expectRevert(TradingVault.SwapAmountsMismatch.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);

        require(vault.available() == 300e6 && vault.spent() == 0, "failed swap debited quota");
        require(usdc.balanceOf(address(vault)) == 500e6, "failed swap moved funds");
        adapter.setMismatch(false, false);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
        vm.expectRevert(TradingVault.InvalidOrder.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
    }

    function testVaultRejectsMismatchedSwapInput() public {
        vault.deposit(500e6);
        _submit(300e6);
        adapter.setMismatch(true, false);
        vm.expectRevert(TradingVault.SwapAmountsMismatch.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
        require(weth.balanceOf(address(this)) == 0, "failed swap moved output");
    }

    function testOnlyOwnerCanWithdrawAndOnlyAgentCanTrade() public {
        vault.deposit(500e6);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(AGENT);
        vault.withdraw(1);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(STRANGER);
        vault.submitOrder(ORDER, 1e6, 1, uint64(block.timestamp + 10));
        _submit(100e6);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(STRANGER);
        vault.executeOrder(ORDER);
        vault.withdraw(100e6);
        require(usdc.balanceOf(address(vault)) == 400e6 && vault.available() == 300e6, "wrong withdrawal");
    }

    function testDeploymentRejectsInvalidOwnershipAndRoute() public {
        TradingVault.Config memory config = _config(AGENT, adapter);
        config.owner = address(0);
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        new TradingVault(config);
        config.owner = address(this);
        config.peerChain = block.chainid;
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        new TradingVault(config);
        config.peerChain = 1301;
        config.output = config.input;
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        new TradingVault(config);
    }

    function testPeerCanOnlyBeLinkedOnceByOwner() public {
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(STRANGER);
        vault.linkPeer(address(1));
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        vault.linkPeer(address(0));
        vault.linkPeer(address(1));
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        vault.linkPeer(address(2));
        require(vault.peerVault() == address(1), "peer changed");
    }

    function testInvalidDuplicateAndAlreadyExpiredOrdersAreRejected() public {
        uint64 deadline = uint64(block.timestamp + 10);
        vm.expectRevert(TradingVault.InvalidOrder.selector);
        vm.prank(AGENT);
        vault.submitOrder(ORDER, 1, 0, deadline);
        vm.expectRevert(TradingVault.ExpiredOrder.selector);
        vm.prank(AGENT);
        vault.submitOrder(ORDER, 1, 1, uint64(block.timestamp));
        _submit(300e6);
        vm.expectRevert(TradingVault.InvalidOrder.selector);
        vm.prank(AGENT);
        vault.submitOrder(ORDER, 1, 1, deadline);
        (uint128 amountIn,,, bool filled) = vault.orders(ORDER);
        require(amountIn == 300e6 && !filled, "invalid order overwrote original");
    }

    function testFalseTokenTransfersCannotMoveVaultBalances() public {
        vm.mockCall(address(usdc), abi.encodeWithSelector(IToken.transferFrom.selector), abi.encode(false));
        vm.expectRevert(TradingVault.TokenTransferFailed.selector);
        vault.deposit(1e6);
        require(usdc.balanceOf(address(vault)) == 0, "failed deposit moved tokens");
        vm.clearMockedCalls();
        vault.deposit(500e6);
        vm.mockCall(address(usdc), abi.encodeWithSelector(IToken.transfer.selector), abi.encode(false));
        vm.expectRevert(TradingVault.TokenTransferFailed.selector);
        vault.withdraw(1e6);
        require(usdc.balanceOf(address(vault)) == 500e6, "failed withdrawal moved tokens");
    }

    function testFalseApprovalsRollBackBeforeAndAfterSwap() public {
        vault.deposit(500e6);
        _submit(300e6);
        vm.mockCall(address(usdc), abi.encodeCall(IToken.approve, (address(adapter), 300e6)), abi.encode(false));
        vm.expectRevert(TradingVault.TokenTransferFailed.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
        vm.clearMockedCalls();

        vm.mockCall(address(usdc), abi.encodeCall(IToken.approve, (address(adapter), 0)), abi.encode(false));
        vm.expectRevert(TradingVault.TokenTransferFailed.selector);
        vm.prank(AGENT);
        vault.executeOrder(ORDER);
        require(vault.available() == 300e6 && vault.spent() == 0, "failed approval changed allowance");
        require(
            usdc.balanceOf(address(vault)) == 500e6 && weth.balanceOf(address(this)) == 0, "failed swap moved funds"
        );
        require(usdc.allowance(address(vault), address(adapter)) == 0, "adapter approval remained");
    }

    function testCallbackExecutionCannotBeCalledDirectly() public {
        _submit(300e6);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(AGENT);
        vault.executeFromCredit(ORDER);
    }

    function testAnAdapterThatIsAlsoAgentCannotReenterExecution() public {
        ReentrantAdapter reentrant = new ReentrantAdapter();
        TradingVault target = new TradingVault(_config(address(reentrant), reentrant));
        usdc.approve(address(target), 500e6);
        target.deposit(500e6);
        vm.prank(address(reentrant));
        target.submitOrder(ORDER, 300e6, 1, uint64(block.timestamp + 10));
        vm.expectRevert(TradingVault.ReentrantCall.selector);
        vm.prank(address(reentrant));
        target.executeOrder(ORDER);
        require(target.available() == 300e6 && target.spent() == 0, "reentry moved allowance");
        require(usdc.allowance(address(target), address(reentrant)) == 0, "reentry left an approval");
    }

    function _config(address agent_, IExactInputSwap adapter_) private view returns (TradingVault.Config memory) {
        return TradingVault.Config({
            owner: address(this),
            agent: agent_,
            input: IToken(address(usdc)),
            output: IToken(address(weth)),
            adapter: adapter_,
            initialAllowance: 300e6,
            budgetId: keccak256("budget"),
            peerChain: 1301,
            proxy: address(0x123),
            coordinator: address(0x234)
        });
    }

    function _submit(uint128 amountIn) private {
        vm.prank(AGENT);
        vault.submitOrder(ORDER, amountIn, 0.1 ether, uint64(block.timestamp + 10));
    }
}

contract ReentrantAdapter is IExactInputSwap {
    function swapExactInput(uint256, uint256, address) external {
        TradingVault(payable(msg.sender)).executeOrder(keccak256("buy"));
    }
}
