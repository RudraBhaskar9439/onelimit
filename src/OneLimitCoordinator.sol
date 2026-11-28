// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IOmni, OmniPayer} from "./Omni.sol";
import {Quota} from "./Quota.sol";
import {TradingVault} from "./TradingVault.sol";

contract OneLimitCoordinator is OmniPayer {
    enum Stage {
        Unset,
        AwaitingSource,
        AwaitingDestination,
        Complete
    }

    event Routed(bytes32 indexed transferId, Stage stage, Quota.Outcome outcome);

    uint256 private constant ANY_TOPIC = 0xa65f96fc951c35ead38878e0f0b7a3c744a6f5ccc1476b313353ce31712313ad;
    uint256 public constant RETRY_DELAY = 3 seconds;

    address public immutable owner;
    bytes32 public immutable budgetId;
    uint256 public immutable chainA;
    uint256 public immutable chainB;
    uint64 public immutable callbackGas;
    address public vaultA;
    address public vaultB;
    bytes32 public activeTransfer;
    mapping(bytes32 => Stage) public stages;
    mapping(bytes32 => Quota.Outcome) public outcomes;
    mapping(bytes32 => uint256) public retryAfter;
    mapping(bytes32 => Quota.Move) private moves;

    constructor(address system, bytes32 budgetId_, uint256 chainA_, uint256 chainB_, uint64 callbackGas_)
        OmniPayer(system)
    {
        if (budgetId_ == bytes32(0) || chainA_ == 0 || chainB_ == 0 || chainA_ == chainB_ || callbackGas_ == 0) {
            revert InvalidConfiguration();
        }
        owner = msg.sender;
        budgetId = budgetId_;
        chainA = chainA_;
        chainB = chainB_;
        callbackGas = callbackGas_;
    }

    function activate(address vaultA_, address vaultB_) external {
        if (msg.sender != owner) revert Unauthorized();
        if (vaultA != address(0) || vaultA_ == address(0) || vaultB_ == address(0)) {
            revert InvalidConfiguration();
        }
        vaultA = vaultA_;
        vaultB = vaultB_;

        _subscribe(chainA, vaultA_);
        _subscribe(chainB, vaultB_);
    }

    function react(IOmni.LogRecord calldata log) external onlyService {
        address origin = _vaultFor(log.chainId);
        if (origin == address(0) || origin != log.contractAddress || log.opCode != 2) return;
        bytes32 transferId = bytes32(log.topic1);

        if (log.topic0 == uint256(TradingVault.BudgetRequested.selector)) {
            _onRequest(log, transferId);
        } else if (transferId != bytes32(0) && transferId == activeTransfer) {
            if (log.topic0 == uint256(TradingVault.BudgetDecided.selector)) {
                _onDecision(log, transferId);
            } else if (log.topic0 == uint256(TradingVault.BudgetApplied.selector)) {
                _onApplied(log, transferId);
            }
        }
    }

    function _onRequest(IOmni.LogRecord calldata log, bytes32 transferId) private {
        Quota.Move memory move = abi.decode(log.data, (Quota.Move));
        if (
            transferId == bytes32(0) || transferId != Quota.id(move) || move.budgetId != budgetId
                || move.destinationVault != log.contractAddress || move.destinationChain != log.chainId
                || move.sourceChain == move.destinationChain || move.sourceVault == address(0)
                || move.sourceVault != _vaultFor(move.sourceChain) || move.amount == 0 || move.nonce == 0
                || move.orderId == bytes32(0)
        ) return;

        Stage stage = stages[transferId];
        if (stage == Stage.Unset && activeTransfer == bytes32(0)) {
            moves[transferId] = move;
            activeTransfer = transferId;
            stages[transferId] = Stage.AwaitingSource;
            emit Routed(transferId, Stage.AwaitingSource, Quota.Outcome.Unset);
        } else if (
            stage != Stage.AwaitingSource || activeTransfer != transferId || block.timestamp < retryAfter[transferId]
        ) {
            return;
        }

        retryAfter[transferId] = block.timestamp + RETRY_DELAY;
        _callback(move.sourceChain, move.sourceVault, abi.encodeCall(TradingVault.releaseQuota, (address(0), move)));
    }

    function _onDecision(IOmni.LogRecord calldata log, bytes32 transferId) private {
        Quota.Move storage move = moves[transferId];
        if (log.chainId != move.sourceChain) return;
        Quota.Outcome outcome = abi.decode(log.data, (Quota.Outcome));
        if (outcome == Quota.Outcome.Unset) return;

        Stage stage = stages[transferId];
        if (stage == Stage.AwaitingSource) {
            outcomes[transferId] = outcome;
            stages[transferId] = Stage.AwaitingDestination;
            emit Routed(transferId, Stage.AwaitingDestination, outcome);
        } else if (
            stage != Stage.AwaitingDestination || outcomes[transferId] != outcome
                || block.timestamp < retryAfter[transferId]
        ) {
            return;
        }

        retryAfter[transferId] = block.timestamp + RETRY_DELAY;
        _callback(
            move.destinationChain,
            move.destinationVault,
            abi.encodeCall(TradingVault.applyQuota, (address(0), transferId, outcome))
        );
    }

    function _onApplied(IOmni.LogRecord calldata log, bytes32 transferId) private {
        if (stages[transferId] != Stage.AwaitingDestination || moves[transferId].destinationChain != log.chainId) {
            return;
        }
        Quota.Outcome outcome = abi.decode(log.data, (Quota.Outcome));
        if (outcomes[transferId] != outcome) return;

        stages[transferId] = Stage.Complete;
        delete activeTransfer;
        delete retryAfter[transferId];
        emit Routed(transferId, Stage.Complete, outcome);
    }

    function _subscribe(uint256 chain, address vault) private {
        IOmni system = IOmni(service);
        system.subscribe(chain, vault, uint256(TradingVault.BudgetRequested.selector), ANY_TOPIC, ANY_TOPIC, ANY_TOPIC);
        system.subscribe(chain, vault, uint256(TradingVault.BudgetDecided.selector), ANY_TOPIC, ANY_TOPIC, ANY_TOPIC);
        system.subscribe(chain, vault, uint256(TradingVault.BudgetApplied.selector), ANY_TOPIC, ANY_TOPIC, ANY_TOPIC);
    }

    function _vaultFor(uint256 chain) private view returns (address) {
        if (chain == chainA) return vaultA;
        if (chain == chainB) return vaultB;
        return address(0);
    }

    function _callback(uint256 chain, address recipient, bytes memory payload) private {
        IOmni(service).requestCallbackV_1_0(IOmni.CallbackConfiguration_V_1_0(chain, recipient, callbackGas, payload));
    }
}
