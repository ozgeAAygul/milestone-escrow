// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {Script, console} from "forge-std/Script.sol";
import {MilestoneEscrow} from "../src/MilestoneEscrow.sol";

/// @notice MilestoneEscrow'u Monad Testnet'e dağıtır.
/// @dev Kullanım için README'deki "Dağıtım" bölümüne bakın.
contract Deploy is Script {
    uint256 internal constant MONAD_TESTNET_CHAIN_ID = 10143;

    function run() external returns (MilestoneEscrow escrow) {
        require(block.chainid == MONAD_TESTNET_CHAIN_ID, "Monad Testnet only");

        // Anahtar koda yazılmaz: --account (keystore), --private-key veya --ledger ile komut satırından verilir.
        vm.startBroadcast();
        escrow = new MilestoneEscrow();
        vm.stopBroadcast();

        console.log("MilestoneEscrow deployed at:", address(escrow));
    }
}
