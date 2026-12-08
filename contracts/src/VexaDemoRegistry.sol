// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title VexaDemoRegistry
/// @notice Privacy-preserving anchor for VexaChain demonstration records.
/// @dev Only a salted bytes32 commitment is stored on-chain. Recipient network,
/// recipient address, demonstration quantity, and other record details remain
/// off-chain in Neon. This contract is not a token and does not affect balances.
contract VexaDemoRegistry {
    struct Anchor {
        address creator;
        uint64 createdAt;
        uint64 expiresAt;
    }

    mapping(bytes32 => Anchor) private anchors;

    event RecordAnchored(
        bytes32 indexed recordHash,
        address indexed creator,
        uint64 createdAt,
        uint64 expiresAt
    );

    error InvalidRecordHash();
    error InvalidDuration();
    error RecordAlreadyAnchored();
    error RecordNotFound();

    /// @notice Anchor a salted commitment to a VexaChain demonstration record.
    /// @param recordHash keccak256 commitment computed off-chain using the
    /// documented VexaChainDemoRecord:v1 encoding and a private random salt.
    /// @param durationSeconds One of the supported logical durations.
    function anchorRecord(bytes32 recordHash, uint32 durationSeconds) external {
        if (recordHash == bytes32(0)) revert InvalidRecordHash();
        if (!_validDuration(durationSeconds)) revert InvalidDuration();
        if (anchors[recordHash].creator != address(0)) revert RecordAlreadyAnchored();

        uint64 createdAt = uint64(block.timestamp);
        uint64 expiresAt = uint64(block.timestamp + uint256(durationSeconds));
        anchors[recordHash] = Anchor({
            creator: msg.sender,
            createdAt: createdAt,
            expiresAt: expiresAt
        });

        emit RecordAnchored(recordHash, msg.sender, createdAt, expiresAt);
    }

    function getAnchor(bytes32 recordHash) external view returns (Anchor memory anchor) {
        anchor = anchors[recordHash];
        if (anchor.creator == address(0)) revert RecordNotFound();
    }

    function isExpired(bytes32 recordHash) external view returns (bool) {
        Anchor memory anchor = anchors[recordHash];
        if (anchor.creator == address(0)) revert RecordNotFound();
        return block.timestamp >= anchor.expiresAt;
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
