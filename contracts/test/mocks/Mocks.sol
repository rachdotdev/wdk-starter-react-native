// SPDX-License-Identifier: Apache-2.0
pragma solidity 0.8.28;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";

contract MockUSDT is ERC20 {
    constructor() ERC20("Mock USDT0", "USDT0") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract MockAToken is ERC20 {
    address public immutable pool;

    constructor(address pool_) ERC20("Mock aUSDT0", "aUSDT0") {
        pool = pool_;
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        require(msg.sender == pool, "only pool");
        _mint(to, amount);
    }

    function burn(address from, uint256 amount) external {
        require(msg.sender == pool, "only pool");
        _burn(from, amount);
    }
}

/// @notice Minimal Aave V3 Pool stand-in: 1 aToken per token supplied, plus accrue() to simulate yield.
contract MockAavePool {
    MockUSDT public immutable token;
    MockAToken public immutable aToken;

    constructor(MockUSDT token_) {
        token = token_;
        aToken = new MockAToken(address(this));
    }

    function supply(address asset, uint256 amount, address onBehalfOf, uint16) external {
        require(asset == address(token), "asset");
        IERC20(asset).transferFrom(msg.sender, address(this), amount);
        aToken.mint(onBehalfOf, amount);
    }

    function withdraw(address asset, uint256 amount, address to) external returns (uint256) {
        require(asset == address(token), "asset");
        if (amount == type(uint256).max) amount = aToken.balanceOf(msg.sender);
        aToken.burn(msg.sender, amount); // reverts if msg.sender holds too little
        IERC20(asset).transfer(to, amount);
        return amount;
    }

    /// @notice Test helper: give `user` interest.
    function accrue(address user, uint256 amount) external {
        token.mint(address(this), amount);
        aToken.mint(user, amount);
    }
}
