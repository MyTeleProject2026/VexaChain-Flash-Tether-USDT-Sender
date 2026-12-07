// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title Vexa USD Token
/// @notice A distinct, fixed-supply ERC-20 asset. It is not Tether USDt (USDT).
/// @dev The deployer chooses the initial supply and treasury at deployment.
///      No post-deployment mint, burn, freeze, blacklist, or admin controls.
contract VexaUSDToken {
    string public constant name = "Vexa USD Token";
    string public constant symbol = unicode"USDŦ";
    uint8 public constant decimals = 6;

    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    error ZeroAddress();
    error InsufficientBalance();
    error InsufficientAllowance();

    constructor(address treasury, uint256 initialSupplyWholeTokens) {
        if (treasury == address(0)) revert ZeroAddress();
        require(initialSupplyWholeTokens > 0, "Initial supply is zero");
        uint256 supply = initialSupplyWholeTokens * 10 ** uint256(decimals);
        totalSupply = supply;
        balanceOf[treasury] = supply;
        emit Transfer(address(0), treasury, supply);
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _transfer(msg.sender, to, value);
        return true;
    }

    function approve(address spender, uint256 value) external returns (bool) {
        if (spender == address(0)) revert ZeroAddress();
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) {
            if (allowed < value) revert InsufficientAllowance();
            unchecked { allowance[from][msg.sender] = allowed - value; }
            emit Approval(from, msg.sender, allowance[from][msg.sender]);
        }
        _transfer(from, to, value);
        return true;
    }

    function _transfer(address from, address to, uint256 value) internal {
        if (to == address(0)) revert ZeroAddress();
        uint256 balance = balanceOf[from];
        if (balance < value) revert InsufficientBalance();
        unchecked {
            balanceOf[from] = balance - value;
            balanceOf[to] += value;
        }
        emit Transfer(from, to, value);
    }
}
