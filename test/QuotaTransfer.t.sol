// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IToken} from "../src/TradeInterfaces.sol";
import {IOmni, OmniPayer} from "../src/Omni.sol";
import {Quota} from "../src/Quota.sol";
import {TradingVault} from "../src/TradingVault.sol";
import {OneLimitCoordinator} from "../src/OneLimitCoordinator.sol";
import {DemoToken} from "../src/DemoToken.sol";
import {MockSwap, Vm} from "./TradingVault.t.sol";

contract MockOmni is IOmni {
    uint256 private constant REACTIVE_IGNORE = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    CallbackConfiguration_V_1_0[] private callbacks;
    address[] private requesters;
    uint256 public subscriptions;

    function subscribe(uint256, address, uint256, uint256 topic1, uint256 topic2, uint256 topic3) external {
        require(topic1 == REACTIVE_IGNORE && topic2 == REACTIVE_IGNORE && topic3 == REACTIVE_IGNORE, "invalid filter");
        subscriptions++;
    }

    function requestCallbackV_1_0(CallbackConfiguration_V_1_0 calldata config) external {
        callbacks.push(config);
        requesters.push(msg.sender);
    }

    function count() external view returns (uint256) {
        return callbacks.length;
    }

    function observe(OneLimitCoordinator coordinator, uint256 originChain, Vm.Log memory entry) external {
        LogRecord memory log;
        log.chainId = originChain;
        log.contractAddress = entry.emitter;
        log.topic0 = uint256(entry.topics[0]);
        log.topic1 = uint256(entry.topics[1]);
        log.opCode = entry.topics.length;
        log.data = entry.data;
        coordinator.react(log);
    }

    function deliver(uint256 index, uint256 expectedChain, address expectedVault) external {
        CallbackConfiguration_V_1_0 storage config = callbacks[index];
        require(config.chainId == expectedChain && config.recipient == expectedVault, "wrong callback route");
        address sender = requesters[index];
        bytes memory payload = config.payload;
        assembly ("memory-safe") {
            mstore(add(payload, 36), sender)
        }
        (bool ok, bytes memory result) = expectedVault.call(payload);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(result, 32), mload(result))
            }
        }
    }
}

contract QuotaTransferTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    uint256 private constant BASE = 84532;
    uint256 private constant UNI = 1301;
    address private constant AGENT = address(0xA6E);
    bytes32 private constant BUDGET = keccak256("test-budget");
    bytes32 private constant BASE_ORDER = keccak256("base-buy");
    bytes32 private constant UNI_ORDER = keccak256("unichain-buy");
    uint256 private constant CAP = 500e6;

    TradingVault private base;
    TradingVault private uni;
    MockOmni private omni;
    OneLimitCoordinator private coordinator;

    function setUp() public {
        omni = new MockOmni();
        coordinator = new OneLimitCoordinator(address(omni), BUDGET, BASE, UNI, 350_000);
        base = _vault(BASE, UNI, 300e6);
        uni = _vault(UNI, BASE, 200e6);
        base.linkPeer(address(uni));
        uni.linkPeer(address(base));
        coordinator.activate(address(base), address(uni));
    }

    function testReleaseWinsAndOnlyUnichainCanFill() public {
        _order(base, BASE_ORDER, 300e6);
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);

        _deliverRelease(0, base, BASE);
        _checkConservation(200e6);
        vm.expectRevert(TradingVault.InsufficientAllowance.selector);
        vm.prank(AGENT);
        base.executeOrder(BASE_ORDER);

        _deliverGrant(1, uni, UNI);
        require(base.available() == 100e6 && uni.spent() == 400e6, "wrong winner");
        require(coordinator.stages(id) == OneLimitCoordinator.Stage.Complete, "missing acknowledgement");
        require(coordinator.activeTransfer() == bytes32(0), "slot stayed occupied");
        _checkConservation(0);
    }

    function testBaseSpendWinsAndUnichainGetsNoCredit() public {
        _order(base, BASE_ORDER, 300e6);
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);
        _fill(base, BASE_ORDER);

        _deliverRelease(0, base, BASE);
        _deliverGrant(1, uni, UNI);

        require(uni.destinationDecisions(id) == Quota.Outcome.Denied && uni.available() == 200e6, "wrong denial");
        vm.expectRevert(TradingVault.InsufficientAllowance.selector);
        vm.prank(AGENT);
        uni.executeOrder(UNI_ORDER);
        _checkConservation(0);
    }

    function testLostCreditAndAckCanBeReplayedExactlyOnce() public {
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);
        _deliverRelease(0, base, BASE);
        omni.deliver(0, BASE, address(base));
        _checkConservation(200e6);

        vm.recordLogs();
        base.announceDecision(id);
        omni.observe(coordinator, BASE, _lastLog());
        omni.deliver(2, UNI, address(uni));
        omni.deliver(1, UNI, address(uni));
        require(uni.available() == 0 && uni.spent() == 400e6, "credit or trade applied twice");

        vm.recordLogs();
        uni.announceApplied(id);
        omni.observe(coordinator, UNI, _lastLog());
        require(coordinator.stages(id) == OneLimitCoordinator.Stage.Complete, "ack retry failed");
        _checkConservation(0);
    }

    function testLostReleaseCallbackCanBeRequestedAgain() public {
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);
        vm.recordLogs();
        uni.announceRequest(id);
        omni.observe(coordinator, UNI, _lastLog());
        _deliverRelease(1, base, BASE);
        _deliverGrant(2, uni, UNI);
        require(uni.spent() == 400e6 && base.available() == 100e6, "release retry failed");
        _checkConservation(0);
    }

    function testLateCreditPreservesQuotaButCannotFillExpiredOrder() public {
        _request(uni, UNI, UNI_ORDER, 400e6);
        _deliverRelease(0, base, BASE);
        vm.warp(block.timestamp + 30);
        _deliverGrant(1, uni, UNI);
        vm.expectRevert(TradingVault.ExpiredOrder.selector);
        vm.prank(AGENT);
        uni.executeOrder(UNI_ORDER);
        require(uni.available() == 400e6 && uni.spent() == 0, "late credit lost or spent");
        _checkConservation(0);
    }

    function testExpiredRequestIsDeniedBeforeAnyAllowanceMoves() public {
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);
        vm.warp(block.timestamp + 30);
        _deliverRelease(0, base, BASE);
        _deliverGrant(1, uni, UNI);
        require(base.available() == 300e6 && uni.available() == 200e6, "expired request moved allowance");
        require(uni.destinationDecisions(id) == Quota.Outcome.Denied, "expired request was not denied");
        _checkConservation(0);
    }

    function testSecondRequestCanRetryAfterFirstAcknowledgement() public {
        bytes32 first = _request(uni, UNI, UNI_ORDER, 400e6);
        bytes32 second = _request(base, BASE, BASE_ORDER, 400e6);
        require(omni.count() == 1 && coordinator.activeTransfer() == first, "overlapping requests");

        _deliverRelease(0, base, BASE);
        _deliverGrant(1, uni, UNI);

        vm.recordLogs();
        base.announceRequest(second);
        omni.observe(coordinator, BASE, _lastLog());
        _deliverRelease(2, uni, UNI);
        _deliverGrant(3, base, BASE);

        require(base.available() == 100e6 && uni.spent() == 400e6, "wrong second transfer");
        require(base.destinationDecisions(second) == Quota.Outcome.Denied, "spent allowance was released");
        require(coordinator.stages(second) == OneLimitCoordinator.Stage.Complete, "second request not completed");
        _checkConservation(0);
    }

    function testReverseMoveUsesTheSameRules() public {
        _request(base, BASE, BASE_ORDER, 400e6);
        _deliverRelease(0, uni, UNI);
        _deliverGrant(1, base, BASE);
        require(base.spent() == 400e6 && uni.available() == 100e6, "wrong reverse balances");
        _checkConservation(0);
    }

    function testProxyAndReactiveIdentityAreBothRequired() public {
        bytes32 id = _request(uni, UNI, UNI_ORDER, 400e6);
        Quota.Move memory move = uni.requestedMove(id);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        base.releaseQuota(address(coordinator), move);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        vm.prank(address(omni));
        base.releaseQuota(address(this), move);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        uni.applyQuota(address(coordinator), id, Quota.Outcome.Released);
        vm.expectRevert(OmniPayer.Unauthorized.selector);
        coordinator.react(IOmni.LogRecord(0, address(0), 0, 0, 0, 0, "", 0, 0, 0, 0, 0));
        _checkConservation(0);
    }

    function testWrongOriginCannotTriggerRelease() public {
        _order(uni, UNI_ORDER, 400e6);
        vm.recordLogs();
        vm.prank(AGENT);
        uni.requestQuota(UNI_ORDER);
        Vm.Log memory entry = _lastLog();
        omni.observe(coordinator, BASE, entry);
        entry.emitter = address(this);
        omni.observe(coordinator, UNI, entry);
        require(omni.count() == 0 && omni.subscriptions() == 6, "incorrect subscriptions");
        _checkConservation(0);
    }

    function testFuzzConservesCapWhenTradeAndReleaseCompete(uint128 fuzzSpend, uint128 fuzzShortfall, bool spendFirst)
        public
    {
        uint128 baseSpend = uint128(uint256(fuzzSpend) % 300e6 + 1);
        uint128 shortfall = uint128(uint256(fuzzShortfall) % 300e6 + 1);
        _order(base, BASE_ORDER, baseSpend);
        bytes32 id = _request(uni, UNI, UNI_ORDER, 200e6 + shortfall);
        if (spendFirst) _fill(base, BASE_ORDER);
        bool shouldRelease = base.available() >= shortfall;

        _deliverRelease(0, base, BASE);
        _checkConservation(shouldRelease ? shortfall : 0);
        _deliverGrant(1, uni, UNI);
        omni.deliver(0, BASE, address(base));
        omni.deliver(1, UNI, address(uni));
        if (!spendFirst && base.available() >= baseSpend) _fill(base, BASE_ORDER);

        require(
            uni.destinationDecisions(id) == (shouldRelease ? Quota.Outcome.Released : Quota.Outcome.Denied),
            "incorrect transfer outcome"
        );
        _checkConservation(0);
    }

    function _vault(uint256 chain, uint256 peer, uint128 initial) private returns (TradingVault vault) {
        vm.chainId(chain);
        DemoToken input = new DemoToken("Demo USDC", "dUSDC", 6, 500e6);
        DemoToken output = new DemoToken("Demo WETH", "dWETH", 18, 1 ether);
        MockSwap swap = new MockSwap(IToken(address(input)), IToken(address(output)));
        require(output.transfer(address(swap), 1 ether), "fund swap");
        vault = new TradingVault(
            TradingVault.Config({
                owner: address(this),
                agent: AGENT,
                input: IToken(address(input)),
                output: IToken(address(output)),
                adapter: swap,
                initialAllowance: initial,
                budgetId: BUDGET,
                peerChain: peer,
                proxy: address(omni),
                coordinator: address(coordinator)
            })
        );
        input.approve(address(vault), 500e6);
        vault.deposit(500e6);
    }

    function _order(TradingVault vault, bytes32 id, uint128 amount) private {
        vm.prank(AGENT);
        vault.submitOrder(id, amount, 0.1 ether, uint64(block.timestamp + 30));
    }

    function _fill(TradingVault vault, bytes32 id) private {
        vm.prank(AGENT);
        vault.executeOrder(id);
    }

    function _request(TradingVault vault, uint256 chain, bytes32 orderId, uint128 amount) private returns (bytes32 id) {
        _order(vault, orderId, amount);
        vm.recordLogs();
        vm.prank(AGENT);
        id = vault.requestQuota(orderId);
        omni.observe(coordinator, chain, _lastLog());
    }

    function _deliverRelease(uint256 index, TradingVault vault, uint256 chain) private {
        vm.recordLogs();
        omni.deliver(index, chain, address(vault));
        omni.observe(coordinator, chain, _lastLog());
    }

    function _deliverGrant(uint256 index, TradingVault vault, uint256 chain) private {
        vm.recordLogs();
        omni.deliver(index, chain, address(vault));
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; i++) {
            if (logs[i].emitter == address(vault) && logs[i].topics[0] == TradingVault.BudgetApplied.selector) {
                omni.observe(coordinator, chain, logs[i]);
                return;
            }
        }
        revert("missing credit acknowledgement");
    }

    function _checkConservation(uint256 inTransit) private view {
        require(base.available() + uni.available() + base.spent() + uni.spent() + inTransit == CAP, "cap changed");
    }

    function _lastLog() private returns (Vm.Log memory) {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        return logs[logs.length - 1];
    }
}
