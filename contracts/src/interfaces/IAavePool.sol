// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

/// @notice The two Aave V3 Pool functions Sprout uses. Nothing else (no borrow).
interface IAavePool {
    function supply(address asset, uint256 amount, address onBehalfOf, uint16 referralCode) external;

    function withdraw(address asset, uint256 amount, address to) external returns (uint256);
}
