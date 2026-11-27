// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

library Quota {
    enum Outcome {
        Unset,
        Released,
        Denied
    }

    struct Move {
        bytes32 budgetId;
        uint256 sourceChain;
        uint256 destinationChain;
        address sourceVault;
        address destinationVault;
        bytes32 orderId;
        uint128 amount;
        uint64 deadline;
        uint64 nonce;
    }

    function id(Move memory move) internal pure returns (bytes32) {
        return keccak256(abi.encode(move));
    }
}
