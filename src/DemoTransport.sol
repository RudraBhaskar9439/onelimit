// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

import {IOmni} from "./Omni.sol";
import {OneLimitCoordinator} from "./OneLimitCoordinator.sol";

// Used only by the local Anvil demonstration. The live Omni deployment uses the official system and proxies.
contract DemoOmni is IOmni {
    error Unauthorized();

    event CallbackQueued(
        uint256 indexed chain, address indexed recipient, address sender, uint64 gasLimit, bytes payload
    );

    address private immutable operator = msg.sender;

    function subscribe(uint256, address, uint256, uint256, uint256, uint256) external pure {}

    function requestCallbackV_1_0(CallbackConfiguration_V_1_0 calldata config) external {
        emit CallbackQueued(config.chainId, config.recipient, msg.sender, config.gasLimit, config.payload);
    }

    function observe(OneLimitCoordinator target, LogRecord calldata entry) external {
        if (msg.sender != operator) revert Unauthorized();
        target.react(entry);
    }
}

// Used by the local demonstration and the separately deployed event-driven keeper control.
contract DemoCallbackProxy {
    error Unauthorized();
    error BadPayload();

    address private immutable operator = msg.sender;

    function deliver(address target, address sender, bytes calldata payload) external {
        if (msg.sender != operator) revert Unauthorized();
        if (payload.length < 36) revert BadPayload();
        bytes memory envelope = payload;
        assembly ("memory-safe") {
            mstore(add(envelope, 36), sender)
        }
        (bool ok, bytes memory result) = target.call(envelope);
        if (!ok) {
            assembly ("memory-safe") {
                revert(add(result, 32), mload(result))
            }
        }
    }
}
