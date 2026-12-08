// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title VexaDemoRegistry
/// @notice Public, expiring demonstration metadata only. This contract does
/// not mint, transfer, approve, hold, or interact with ERC-20 tokens or USDT.
/// @dev A record is anchored on the EVM chain where this contract is deployed.
/// The recipient network/address are descriptive metadata and are NOT a token
/// transfer, deposit, or change to the recipient's wallet balance.
contract VexaDemoRegistry {
    struct DemoRecord {
        address creator;
        string recipientNetwork;
        string recipientAddress;
        uint256 demoAmountMicrounits;
        uint64 createdAt;
        uint64 expiresAt;
    }

    uint256 public nextRecordId = 1;
    mapping(uint256 => DemoRecord) private records;

    event DemoRecordCreated(
        uint256 indexed recordId,
        uint256 indexed anchorChainId,
        address indexed creator,
        string recipientNetwork,
        string recipientAddress,
        uint256 demoAmountMicrounits,
        uint64 createdAt,
        uint64 expiresAt
    );

    error InvalidRecipient();
    error InvalidNetwork();
    error InvalidDemoAmount();
    error InvalidDuration();
    error RecordNotFound();

    /// @notice Creates a permanent on-chain metadata record with a logical expiry.
    /// @param recipientNetwork One of ethereum, bsc, tron, polygon, arbitrum, base.
    /// @param recipientAddress Address string on the selected recipient network.
    /// @param demoAmountMicrounits Arbitrary display quantity with six decimals;
    /// it has no token or monetary value.
    /// @param durationSeconds One of the seven supported demo durations.
    function createDemoRecord(
        string calldata recipientNetwork,
        string calldata recipientAddress,
        uint256 demoAmountMicrounits,
        uint32 durationSeconds
    ) external returns (uint256 recordId) {
        if (bytes(recipientAddress).length == 0 || bytes(recipientAddress).length > 128) {
            revert InvalidRecipient();
        }
        if (!_validNetwork(recipientNetwork)) revert InvalidNetwork();
        if (demoAmountMicrounits == 0) revert InvalidDemoAmount();
        if (!_validDuration(durationSeconds)) revert InvalidDuration();

        uint64 createdAt = uint64(block.timestamp);
        uint64 expiresAt = uint64(block.timestamp + uint256(durationSeconds));
        recordId = nextRecordId++;

        records[recordId] = DemoRecord({
            creator: msg.sender,
            recipientNetwork: recipientNetwork,
            recipientAddress: recipientAddress,
            demoAmountMicrounits: demoAmountMicrounits,
            createdAt: createdAt,
            expiresAt: expiresAt
        });

        emit DemoRecordCreated(
            recordId,
            block.chainid,
            msg.sender,
            recipientNetwork,
            recipientAddress,
            demoAmountMicrounits,
            createdAt,
            expiresAt
        );
    }

    function getDemoRecord(uint256 recordId)
        external
        view
        returns (DemoRecord memory record)
    {
        record = records[recordId];
        if (record.creator == address(0)) revert RecordNotFound();
    }

    /// @notice Expiry is logical only; the permanent record remains public.
    function isExpired(uint256 recordId) external view returns (bool) {
        DemoRecord memory record = records[recordId];
        if (record.creator == address(0)) revert RecordNotFound();
        return block.timestamp >= record.expiresAt;
    }

    function _validNetwork(string calldata network) private pure returns (bool) {
        bytes32 value = keccak256(bytes(network));
        return value == keccak256("ethereum")
            || value == keccak256("bsc")
            || value == keccak256("tron")
            || value == keccak256("polygon")
            || value == keccak256("arbitrum")
            || value == keccak256("base");
    }

    function _validDuration(uint32 durationSeconds) private pure returns (bool) {
        return durationSeconds == 3600
            || durationSeconds == 21600
            || durationSeconds == 43200
            || durationSeconds == 86400
            || durationSeconds == 259200
            || durationSeconds == 604800
            || durationSeconds == 2592000;
    }
}
