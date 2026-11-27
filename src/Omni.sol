// SPDX-License-Identifier: MIT
pragma solidity ^0.8.30;

interface IOmni {
    struct LogRecord {
        uint256 chainId;
        address contractAddress;
        uint256 topic0;
        uint256 topic1;
        uint256 topic2;
        uint256 topic3;
        bytes data;
        uint256 blockNumber;
        uint256 opCode;
        uint256 blockHash;
        uint256 txHash;
        uint256 logIndex;
    }

    struct CallbackConfiguration_V_1_0 {
        uint256 chainId;
        address recipient;
        uint64 gasLimit;
        bytes payload;
    }

    function subscribe(uint256 chainId, address origin, uint256 topic0, uint256 topic1, uint256 topic2, uint256 topic3)
        external;

    function requestCallbackV_1_0(CallbackConfiguration_V_1_0 calldata config) external;
}

abstract contract OmniPayer {
    error Unauthorized();
    error InvalidConfiguration();
    error PaymentFailed();

    address public immutable service;

    constructor(address service_) {
        if (service_ == address(0)) revert InvalidConfiguration();
        service = service_;
    }

    receive() external payable {}

    modifier onlyService() {
        if (msg.sender != service) revert Unauthorized();
        _;
    }

    function pay(uint256 amount) external onlyService {
        (bool paid,) = payable(service).call{value: amount}("");
        if (!paid) revert PaymentFailed();
    }
}

abstract contract OmniReceiver is OmniPayer {
    address public immutable reactive;

    constructor(address proxy, address reactive_) OmniPayer(proxy) {
        if (reactive_ == address(0)) revert InvalidConfiguration();
        reactive = reactive_;
    }

    modifier onlyCallback(address sender) {
        if (msg.sender != service || sender != reactive) revert Unauthorized();
        _;
    }
}

