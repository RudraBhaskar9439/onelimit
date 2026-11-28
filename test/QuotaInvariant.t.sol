// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {TradingVault} from "../src/TradingVault.sol";
import {OneLimitCoordinator} from "../src/OneLimitCoordinator.sol";
import {Quota} from "../src/Quota.sol";
import {StdInvariant} from "@uniswap/v4-core/lib/forge-std/src/StdInvariant.sol";
import {Vm} from "./TradingVault.t.sol";
import {QuotaFixture, MockOmni} from "./QuotaTransfer.t.sol";

contract QuotaActions {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    TradingVault private immutable base;
    TradingVault private immutable uni;
    MockOmni private immutable omni;
    OneLimitCoordinator private immutable coordinator;
    address private immutable agent;
    uint256 private nonce;

    struct TrackedRequest {
        TradingVault source;
        TradingVault destination;
        bytes32 id;
        uint128 amount;
    }

    TrackedRequest[] private requests;

    constructor(
        TradingVault base_,
        TradingVault uni_,
        MockOmni omni_,
        OneLimitCoordinator coordinator_,
        address agent_
    ) {
        base = base_;
        uni = uni_;
        omni = omni_;
        coordinator = coordinator_;
        agent = agent_;
    }

    function trade(bool onBase, uint128 size) external {
        TradingVault vault = onBase ? base : uni;
        uint256 allowance = vault.available();
        if (allowance == 0) return;
        uint128 amount = uint128(uint256(size) % allowance + 1);
        vm.prank(agent);
        vault.submitAndExecute(bytes32(++nonce), amount, 1, uint64(block.timestamp + 45));
    }

    function request(bool onBase, uint128 size, uint8 expiry) external {
        TradingVault destination = onBase ? base : uni;
        TradingVault source = onBase ? uni : base;
        if (destination.pendingTransfer() != bytes32(0) || source.available() == 0) return;
        uint128 shortfall = uint128(uint256(size) % source.available() + 1);
        uint128 amount = uint128(destination.available()) + shortfall;
        vm.recordLogs();
        vm.prank(agent);
        bytes32 id =
            destination.submitAndRequest(bytes32(++nonce), amount, 1, uint64(block.timestamp + 1 + expiry % 45));
        requests.push(TrackedRequest(source, destination, id, shortfall));
        _ingest(destination);
    }

    function deliver(uint256 selection) external {
        uint256 count = omni.count();
        if (count == 0) return;
        uint256 index = selection % count;
        (uint256 chain, address recipient) = omni.route(index);
        vm.recordLogs();
        omni.deliver(index, chain, recipient);
        _ingest(TradingVault(payable(recipient)));
    }

    function retry(uint256 selection) external {
        if (requests.length == 0) return;
        TrackedRequest storage move = requests[selection % requests.length];
        TradingVault origin;
        vm.recordLogs();
        if (move.destination.destinationDecisions(move.id) != Quota.Outcome.Unset) {
            origin = move.destination;
            origin.announceApplied(move.id);
        } else if (move.source.sourceDecisions(move.id) != Quota.Outcome.Unset) {
            origin = move.source;
            origin.announceDecision(move.id);
        } else {
            origin = move.destination;
            origin.announceRequest(move.id);
        }
        _ingest(origin);
    }

    function advance(uint8 seconds_) external {
        vm.warp(block.timestamp + 1 + seconds_ % 30);
    }

    function checkCap(uint256 expected) external view {
        uint256 inTransit;
        for (uint256 i; i < requests.length; ++i) {
            TrackedRequest storage move = requests[i];
            Quota.Outcome debit = move.source.sourceDecisions(move.id);
            Quota.Outcome credit = move.destination.destinationDecisions(move.id);
            require(credit == Quota.Outcome.Unset || credit == debit, "credit without matching source decision");
            if (debit == Quota.Outcome.Released && credit == Quota.Outcome.Unset) inTransit += move.amount;
            if (coordinator.stages(move.id) == OneLimitCoordinator.Stage.Complete) {
                require(credit != Quota.Outcome.Unset, "coordinator cleared transfer before credit");
            }
        }
        require(base.spent() + uni.spent() + base.available() + uni.available() + inTransit == expected, "cap changed");
        require(base.input().balanceOf(address(base)) + base.spent() == expected, "Base vault balance diverged");
        require(uni.input().balanceOf(address(uni)) + uni.spent() == expected, "Unichain vault balance diverged");
    }

    function _ingest(TradingVault origin) private {
        Vm.Log[] memory logs = vm.getRecordedLogs();
        for (uint256 i; i < logs.length; ++i) {
            if (logs[i].emitter != address(origin) || logs[i].topics.length != 2) continue;
            bytes32 signature = logs[i].topics[0];
            if (
                signature == TradingVault.BudgetRequested.selector || signature == TradingVault.BudgetDecided.selector
                    || signature == TradingVault.BudgetApplied.selector
            ) omni.observe(coordinator, origin.chain(), logs[i]);
        }
    }
}

contract QuotaInvariantTest is QuotaFixture, StdInvariant {
    QuotaActions private actions;

    function setUp() public override {
        super.setUp();
        actions = new QuotaActions(base, uni, omni, coordinator, AGENT);
        targetContract(address(actions));
    }

    function invariant_AllowanceAndTokenBalancesStayConserved() public view {
        actions.checkCap(CAP);
    }
}
