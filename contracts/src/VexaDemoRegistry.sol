// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title VexaDemoRegistry
/// @notice Stores expiring demonstration metadata only. It does not mint,
/// transfer, approve, hold, or interact with any ERC-20 token, including USDT.
/// @dev demoAmountMicrounits is an arbitrary display quantity with six
/// decimal places; it has no token or monetary value.
contract VexaDemoRegistry {
    struct DemoRecord {
        address creator;
        address recipient;
        uint256 demoAmountMicrounits;
        uint64 createdAt;
        uint64 expiresAt;
    }

    uint256 public nextRecordId = 1;
    mapping(uint256 => DemoRecord) private records;

    event DemoRecordCreated(
        uint256 indexed recordId,
        uint256 indexed chainId,
        address indexed creator,
        address recipient,
        uint256 demoAmountMicrounits,
        uint64 createdAt,
        uint64 expiresAt
    );

    error InvalidRecipient();
    error InvalidDemoAmount();
    error InvalidDuration();
    error RecordNotFound();

    /// @notice Creates a public, expiring demonstration record on this chain.
    /// @param recipient Wallet address the record refers to; no assets are sent.
    /// @param demoAmountMicrounits Arbitrary demo display quantity, 6 decimals.
    /// @param durationSeconds One of the supported demonstration durations.
    function createDemoRecord(
        address recipient,
        uint256 demoAmountMicrounits,
        uint32 durationSeconds
    ) external returns (uint256 recordId) {
        if (recipient == address(0)) revert InvalidRecipient();
        if (demoAmountMicrounits == 0) revert InvalidDemoAmount();
        if (!_validDuration(durationSeconds)) revert InvalidDuration();

        uint64 createdAt = uint64(block.timestamp);
        uint64 expiresAt = uint64(block.timestamp + uint256(durationSeconds));

        recordId = nextRecordId++;
        records[recordId] = DemoRecord({
            creator: msg.sender,
            recipient: recipient,
            demoAmountMicrounits: demoAmountMicrounits,
            createdAt: createdAt,
            expiresAt: expiresAt
        });

        emit DemoRecordCreated(
            recordId,
            block.chainid,
            msg.sender,
            recipient,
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

    /// @notice Expiry changes the record's logical status; it does not erase
    /// the permanent on-chain record or hide it from block explorers.
    function isExpired(uint256 recordId) external view returns (bool) {
        DemoRecord memory record = records[recordId];
        if (record.creator == address(0)) revert RecordNotFound();
        return block.timestamp >= record.expiresAt;
    }

    function _validDuration(uint32 durationSeconds)
        private
        pure
        returns (bool)
    {
        return durationSeconds == 3600
            || durationSeconds == 21600
            || durationSeconds == 43200
            || durationSeconds == 86400
            || durationSeconds == 259200
            || durationSeconds == 604800
            || durationSeconds == 2592000;
    }
}
