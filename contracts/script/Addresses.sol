// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

/// @notice Arbitrum One addresses, from @bgd-labs/aave-address-book (AaveV3Arbitrum).
///         Verify on Arbiscan before a deploy.
library Arbitrum {
    uint256 internal constant CHAIN_ID = 42161;
    /// USD₮0 (6 decimals)
    address internal constant USDT0 = 0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9;
    /// Aave V3 Pool (proxy)
    address internal constant AAVE_POOL = 0x794a61358D6845594F94dc1DB02A252b5b4814aD;
    /// Aave V3 aToken for USD₮0 (aArbUSDT)
    address internal constant AAVE_A_USDT = 0x6ab707Aca953eDAeFBc4fD23bA73294241490620;
}
