// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {Script, console} from "forge-std/Script.sol";
import {SproutFactory} from "../src/SproutFactory.sol";

/// @notice Deploys SproutFactory through the deterministic CREATE2 deployer
///         (0x4e59b44847b379578588920ca78fbf26c0b4956c), so it lands at the same
///         address on every chain where it's run with the same salt.
///
///   forge script script/DeployFactory.s.sol --rpc-url arbitrum --account sprout-deployer --broadcast --verify
///
/// The deployer only pays gas: the factory and vaults have no owner or admin.
contract DeployFactory is Script {
    bytes32 constant SALT = keccak256("sprout.factory.v1");

    function run() external returns (SproutFactory factory) {
        vm.startBroadcast();
        factory = new SproutFactory{salt: SALT}();
        vm.stopBroadcast();
        console.log("SproutFactory", address(factory));
        console.log("SproutVault implementation", factory.implementation());
    }
}
