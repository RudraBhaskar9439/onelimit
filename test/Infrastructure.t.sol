// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {DemoToken} from "../src/DemoToken.sol";
import {DemoOmni, DemoCallbackProxy} from "../src/DemoTransport.sol";
import {OneLimitCoordinator} from "../src/OneLimitCoordinator.sol";
import {IOmni, OmniPayer, OmniReceiver} from "../src/Omni.sol";
import {Vm} from "./TradingVault.t.sol";

contract CallbackReceiverHarness is OmniReceiver {
    uint256 public value;
    error Rejected();

    constructor(address proxy, address reactive_) OmniReceiver(proxy, reactive_) {}

    function receiveValue(address sender, uint256 value_) external onlyCallback(sender) {
        if (value_ == 0) revert Rejected();
        value = value_;
    }
}

contract PaymentServiceHarness {
    bool private rejecting;

    function collect(OmniPayer contract_, uint256 amount) external {
        contract_.pay(amount);
    }

    function setRejecting() external {
        rejecting = true;
    }

    receive() external payable {
        require(!rejecting, "payment rejected");
    }
}

contract InfrastructureTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    address private constant OUTSIDER = address(0xBAD);
    address private constant RC = address(0xBEEF);

    function testDemoTokenReportsExactBalancesAndApproval() public {
        DemoToken usd = new DemoToken("Demo USD", "dUSD", 6, 10e6);
        vm.expectRevert(DemoToken.InsufficientAllowance.selector);
        vm.prank(OUTSIDER);
        usd.transferFrom(address(this), OUTSIDER, 1);
        vm.expectRevert(DemoToken.InvalidRecipient.selector);
        usd.transfer(address(0), 1);
        vm.expectRevert(DemoToken.InsufficientBalance.selector);
        usd.transfer(OUTSIDER, 11e6);
        usd.approve(OUTSIDER, type(uint256).max);
        vm.prank(OUTSIDER);
        usd.transferFrom(address(this), OUTSIDER, 9e6);
        require(usd.balanceOf(OUTSIDER) == 9e6 && usd.balanceOf(address(this)) == 1e6, "wrong transfer");
        require(usd.allowance(address(this), OUTSIDER) == type(uint256).max, "unlimited allowance was changed");
        require(usd.totalSupply() == 10e6, "unexpected supply change");
    }

    function testOnlyConfiguredServiceCanCollectItsPayment() public {
        PaymentServiceHarness service = new PaymentServiceHarness();
        CallbackReceiverHarness payer = new CallbackReceiverHarness(address(service), RC);
        vm.deal(address(this), 2 ether);
        (bool funded,) = address(payer).call{value: 1 ether}("");
        require(funded, "funding rejected");

        vm.expectRevert(OmniPayer.Unauthorized.selector);
        payer.pay(0.2 ether);
        service.collect(payer, 0.2 ether);
        require(address(service).balance == 0.2 ether && address(payer).balance == 0.8 ether, "wrong payment");
        service.setRejecting();
        vm.expectRevert(OmniPayer.PaymentFailed.selector);
        service.collect(payer, 0.1 ether);
        require(address(payer).balance == 0.8 ether, "failed payment changed funds");
    }

    function testMissingCallbackProxyOrReactiveAddressPreventsDeployment() public {
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        new CallbackReceiverHarness(address(0), RC);
        vm.expectRevert(OmniPayer.InvalidConfiguration.selector);
        new CallbackReceiverHarness(address(this), address(0));
    }

    function testDemoProxyInsertsSenderAndPropagatesFailures() public {
        DemoCallbackProxy proxy = new DemoCallbackProxy();
        CallbackReceiverHarness receiver = new CallbackReceiverHarness(address(proxy), RC);
        bytes memory payload = abi.encodeCall(receiver.receiveValue, (address(0), 42));
        vm.expectRevert(DemoCallbackProxy.Unauthorized.selector);
        vm.prank(OUTSIDER);
        proxy.deliver(address(receiver), RC, payload);
        vm.expectRevert(DemoCallbackProxy.BadPayload.selector);
        proxy.deliver(address(receiver), RC, hex"1234");
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        proxy.deliver(address(receiver), OUTSIDER, payload);
        proxy.deliver(address(receiver), RC, payload);
        require(receiver.value() == 42, "callback dropped the argument");
        vm.expectRevert(CallbackReceiverHarness.Rejected.selector);
        proxy.deliver(address(receiver), RC, abi.encodeCall(receiver.receiveValue, (address(0), 0)));
        require(receiver.value() == 42, "failed callback changed state");
    }

    function testOnlyOperatorCanReplayAnOriginLogInDemo() public {
        DemoOmni omni = new DemoOmni();
        OneLimitCoordinator coordinator =
            new OneLimitCoordinator(address(omni), keccak256("demo"), 84532, 1301, 650_000);
        coordinator.activate(address(1), address(2));
        IOmni.LogRecord memory log;

        vm.expectRevert(DemoOmni.Unauthorized.selector);
        vm.prank(OUTSIDER);
        omni.observe(coordinator, log);
        omni.observe(coordinator, log);
        require(coordinator.activeTransfer() == bytes32(0), "unknown log opened a transfer");

        vm.recordLogs();
        omni.requestCallbackV_1_0(IOmni.CallbackConfiguration_V_1_0(84532, address(1), 650_000, hex"1234"));
        Vm.Log[] memory queued = vm.getRecordedLogs();
        (address sender, uint64 gasLimit, bytes memory payload) = abi.decode(queued[0].data, (address, uint64, bytes));
        require(queued[0].topics[0] == DemoOmni.CallbackQueued.selector && sender == address(this), "wrong sender");
        require(gasLimit == 650_000 && keccak256(payload) == keccak256(hex"1234"), "wrong envelope");
    }
}
