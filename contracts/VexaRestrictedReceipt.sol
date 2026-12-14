// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Vexa Restricted Receipt
/// @notice A clearly identified, non-transferable, expiring receipt token.
/// @dev NOT USDT, not redeemable for USDT, and not a deposit or payment asset.
///      Wallet display depends on wallet support for custom ERC-20 contracts.
contract VexaRestrictedReceipt {
    string public constant name = "Vexa Restricted Receipt";
    string public constant symbol = "VRR";
    uint8 public constant decimals = 6;

    address public owner;
    uint256 public nextReceiptId = 1;

    struct Receipt {
        address recipient;
        uint256 amount;
        uint64 expiresAt;
        bool revoked;
    }

    mapping(uint256 => Receipt) public receipts;
    mapping(address => uint256[]) private _recipientReceipts;

    event ReceiptIssued(
        uint256 indexed receiptId,
        address indexed recipient,
        uint256 amount,
        uint64 expiresAt
    );
    event ReceiptRevoked(uint256 indexed receiptId, address indexed recipient);
    event OwnershipTransferred(address indexed previousOwner, address indexed newOwner);

    modifier onlyOwner() {
        require(msg.sender == owner, "NOT_AUTHORIZED");
        _;
    }

    constructor() {
        owner = msg.sender;
        emit OwnershipTransferred(address(0), msg.sender);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "ZERO_OWNER");
        emit OwnershipTransferred(owner, newOwner);
        owner = newOwner;
    }

    /// @notice Issue a visible receipt to a wallet. This creates no USDT and no redemption right.
    function issue(address recipient, uint256 amount, uint64 expiresAt)
        external
        onlyOwner
        returns (uint256 receiptId)
    {
        require(recipient != address(0), "ZERO_RECIPIENT");
        require(amount > 0, "ZERO_AMOUNT");
        require(expiresAt > block.timestamp, "INVALID_EXPIRY");

        receiptId = nextReceiptId++;
        receipts[receiptId] = Receipt(recipient, amount, expiresAt, false);
        _recipientReceipts[recipient].push(receiptId);
        emit ReceiptIssued(receiptId, recipient, amount, expiresAt);
    }

    function revoke(uint256 receiptId) external onlyOwner {
        Receipt storage receipt = receipts[receiptId];
        require(receipt.recipient != address(0), "UNKNOWN_RECEIPT");
        require(!receipt.revoked, "ALREADY_REVOKED");
        receipt.revoked = true;
        emit ReceiptRevoked(receiptId, receipt.recipient);
    }

    /// @notice ERC-20-compatible read method; sums only active, unexpired receipts.
    function balanceOf(address account) external view returns (uint256 amount) {
        uint256[] storage ids = _recipientReceipts[account];
        for (uint256 i = 0; i < ids.length; i++) {
            Receipt storage receipt = receipts[ids[i]];
            if (!receipt.revoked && block.timestamp < receipt.expiresAt) {
                amount += receipt.amount;
            }
        }
    }

    function receiptCount(address account) external view returns (uint256) {
        return _recipientReceipts[account].length;
    }

    function receiptIdAt(address account, uint256 index) external view returns (uint256) {
        return _recipientReceipts[account][index];
    }

    // This contract intentionally cannot transfer, approve, or redeem receipts.
    function transfer(address, uint256) external pure returns (bool) {
        revert("RESTRICTED_RECEIPT_NON_TRANSFERABLE");
    }

    function approve(address, uint256) external pure returns (bool) {
        revert("RESTRICTED_RECEIPT_NON_TRANSFERABLE");
    }

    function transferFrom(address, address, uint256) external pure returns (bool) {
        revert("RESTRICTED_RECEIPT_NON_TRANSFERABLE");
    }
}
