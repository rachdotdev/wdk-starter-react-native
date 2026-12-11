// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {SproutVault} from "./SproutVault.sol";

/// @title SproutFactory
/// @notice Deploys one SproutVault per child as a minimal clone and initializes
///         it in the same transaction. The salt includes the caller (parent A),
///         parent B, the child and a nonce, so nobody else can claim a family's
///         address. Deploy this factory with CREATE2 and the same salt on every
///         chain, and a family's vault has the same address on all of them.
contract SproutFactory {
    address public immutable implementation;

    event VaultCreated(
        address indexed vault,
        address indexed parentA,
        address indexed parentB,
        address child,
        address token,
        address pool,
        address aToken,
        uint256 nonce
    );

    constructor() {
        implementation = address(new SproutVault());
    }

    function salt(address parentA, address parentB, address child, uint256 nonce) public pure returns (bytes32) {
        return keccak256(abi.encode(parentA, parentB, child, nonce));
    }

    function predictVault(address parentA, address parentB, address child, uint256 nonce)
        external
        view
        returns (address)
    {
        return Clones.predictDeterministicAddress(implementation, salt(parentA, parentB, child, nonce));
    }

    /// @notice Called by parent A.
    function createVault(address parentB, address child, address token, address pool, address aToken, uint256 nonce)
        external
        returns (address vault)
    {
        vault = Clones.cloneDeterministic(implementation, salt(msg.sender, parentB, child, nonce));
        SproutVault(vault).initialize(msg.sender, parentB, child, token, pool, aToken);
        emit VaultCreated(vault, msg.sender, parentB, child, token, pool, aToken, nonce);
    }
}
