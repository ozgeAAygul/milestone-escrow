// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/MilestoneEscrow.sol";

contract MilestoneEscrowTest is Test {
    MilestoneEscrow escrow;
    address client = makeAddr("client");
    address freelancer = makeAddr("freelancer");
    address arbiter = makeAddr("arbiter");
    address stranger = makeAddr("stranger");

    uint64 constant REVIEW = 3 days;
    uint256 id;

    function setUp() public {
        escrow = new MilestoneEscrow();
        vm.deal(client, 10 ether);

        uint256[] memory amounts = new uint256[](3);
        amounts[0] = 1 ether;
        amounts[1] = 2 ether;
        amounts[2] = 1 ether;

        uint64[] memory deadlines = new uint64[](3);
        deadlines[0] = uint64(block.timestamp + 7 days);
        deadlines[1] = uint64(block.timestamp + 14 days);
        deadlines[2] = uint64(block.timestamp + 21 days);

        vm.prank(client);
        id = escrow.createDeal{value: 4 ether}(freelancer, arbiter, REVIEW, amounts, deadlines);
    }

    // ---------- oluşturma ----------

    function test_FundingMismatchReverts() public {
        uint256[] memory amounts = new uint256[](1);
        amounts[0] = 1 ether;
        uint64[] memory deadlines = new uint64[](1);
        deadlines[0] = uint64(block.timestamp + 1 days);

        vm.prank(client);
        vm.expectRevert("funding mismatch");
        escrow.createDeal{value: 0.5 ether}(freelancer, arbiter, REVIEW, amounts, deadlines);
    }

    function test_MilestoneCount() public view {
        assertEq(escrow.milestoneCount(id), 3);
    }

    // ---------- mutlu yol ----------

    function test_ApproveReleasesPayment() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        escrow.approve(id, 0);

        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 1 ether);
    }

    function test_FullDealAllMilestones() public {
        for (uint256 i = 0; i < 3; i++) {
            vm.prank(freelancer);
            escrow.submit(id, i, keccak256(abi.encode(i)));
            vm.prank(client);
            escrow.approve(id, i);
        }
        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 4 ether);
    }

    // ---------- sessizlik kuralı ----------

    function test_SilenceReleasesToFreelancer() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));

        vm.warp(block.timestamp + REVIEW + 1);
        vm.prank(stranger); // herkes tetikleyebilir
        escrow.claimAfterTimeout(id, 0);

        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 1 ether);
    }

    function test_TimeoutClaimTooEarlyReverts() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));

        vm.expectRevert("review period active");
        escrow.claimAfterTimeout(id, 0);
    }

    // ---------- itiraz ----------

    function test_DisputeResolvedInFavorOfFreelancer() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));

        vm.prank(client);
        escrow.dispute{value: 0.1 ether}(id, 0);

        vm.prank(arbiter);
        escrow.resolve(id, 0, 7000); // %70 freelancer

        // freelancer: 0.7 + depozito 0.1 (pay > %50) = 0.8
        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 0.8 ether);

        // müşteri: 0.3 geri alır
        uint256 before = client.balance;
        vm.prank(client);
        escrow.withdraw();
        assertEq(client.balance - before, 0.3 ether);
    }

    function test_DisputeResolvedInFavorOfClientRefundsDeposit() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        escrow.dispute{value: 0.1 ether}(id, 0);

        vm.prank(arbiter);
        escrow.resolve(id, 0, 2000); // %20 freelancer

        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 0.2 ether);

        uint256 before = client.balance;
        vm.prank(client);
        escrow.withdraw();
        assertEq(client.balance - before, 0.8 ether + 0.1 ether); // iade + depozito
    }

    function test_ArbiterTimeoutSplitsFiftyFifty() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        escrow.dispute{value: 0.1 ether}(id, 0);

        vm.expectRevert("arbiter still has time");
        escrow.resolveAfterArbiterTimeout(id, 0);

        vm.warp(block.timestamp + 14 days + 1);
        escrow.resolveAfterArbiterTimeout(id, 0);

        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 0.5 ether);

        uint256 before = client.balance;
        vm.prank(client);
        escrow.withdraw();
        assertEq(client.balance - before, 0.5 ether + 0.1 ether);
    }

    function test_DisputeWrongDepositReverts() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        vm.expectRevert("wrong deposit");
        escrow.dispute{value: 0.05 ether}(id, 0);
    }

    function test_DisputeAfterReviewPeriodReverts() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.warp(block.timestamp + REVIEW + 1);
        vm.prank(client);
        vm.expectRevert("review period over");
        escrow.dispute{value: 0.1 ether}(id, 0);
    }

    // ---------- sıra ve yetki ----------

    function test_MilestonesMustBeSequential() public {
        vm.prank(freelancer);
        vm.expectRevert("previous milestone unsettled");
        escrow.submit(id, 1, keccak256("skip"));
    }

    function test_OnlyFreelancerSubmits() public {
        vm.prank(stranger);
        vm.expectRevert("not freelancer");
        escrow.submit(id, 0, keccak256("x"));
    }

    function test_OnlyClientApproves() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(stranger);
        vm.expectRevert("not client");
        escrow.approve(id, 0);
    }

    function test_OnlyArbiterResolves() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        escrow.dispute{value: 0.1 ether}(id, 0);
        vm.prank(client);
        vm.expectRevert("not arbiter");
        escrow.resolve(id, 0, 0);
    }

    function test_CannotApproveTwice() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.startPrank(client);
        escrow.approve(id, 0);
        vm.expectRevert("not submitted");
        escrow.approve(id, 0);
        vm.stopPrank();
    }

    // ---------- teslim edilmeyen aşama ----------

    function test_ReclaimAfterDeadline() public {
        vm.warp(block.timestamp + 7 days + 1);
        vm.prank(client);
        escrow.reclaimAfterDeadline(id, 0);

        uint256 before = client.balance;
        vm.prank(client);
        escrow.withdraw();
        assertEq(client.balance - before, 1 ether);
    }

    function test_ReclaimBeforeDeadlineReverts() public {
        vm.prank(client);
        vm.expectRevert("deadline not passed");
        escrow.reclaimAfterDeadline(id, 0);
    }

    // ---------- düzeltilen mantık hataları ----------

    function test_SubmitAfterDeadlineReverts() public {
        vm.warp(escrow.getMilestone(id, 0).deadline + 1);
        vm.prank(freelancer);
        vm.expectRevert("deadline passed");
        escrow.submit(id, 0, keccak256("late"));
    }

    function test_SubmitExactlyOnDeadlineAllowed() public {
        vm.warp(escrow.getMilestone(id, 0).deadline);
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("last-second"));
        assertEq(uint8(escrow.getMilestone(id, 0).state), uint8(MilestoneEscrow.State.Submitted));
    }

    function test_DeadlineBoundaryNeverAllowsBothSubmitAndReclaim() public {
        // Tam son tarihte müşteri henüz geri alamaz, freelancer ise teslim edebilir.
        vm.warp(escrow.getMilestone(id, 0).deadline);
        vm.prank(client);
        vm.expectRevert("deadline not passed");
        escrow.reclaimAfterDeadline(id, 0);
    }

    function test_NextMilestoneSubmittableAfterPreviousReclaimed() public {
        // 0. aşama teslim edilmedi, müşteri parasını geri aldı.
        vm.warp(escrow.getMilestone(id, 0).deadline + 1);
        vm.prank(client);
        escrow.reclaimAfterDeadline(id, 0);

        // 1. aşamanın son tarihi (14 gün) henüz gelmedi: freelancer devam edebilir.
        vm.prank(freelancer);
        escrow.submit(id, 1, keccak256("work-2"));
        assertEq(uint8(escrow.getMilestone(id, 1).state), uint8(MilestoneEscrow.State.Submitted));

        vm.prank(client);
        escrow.approve(id, 1);
        vm.prank(freelancer);
        escrow.withdraw();
        assertEq(freelancer.balance, 2 ether);
    }

    function test_NextMilestoneStillBlockedWhilePreviousPending() public {
        vm.warp(escrow.getMilestone(id, 0).deadline + 1);
        // 0. aşama Pending (geri alınmadı, teslim edilmedi): 1. aşama hâlâ kilitli.
        vm.prank(freelancer);
        vm.expectRevert("previous milestone unsettled");
        escrow.submit(id, 1, keccak256("skip"));
    }

    function test_CannotWithdrawTwice() public {
        vm.prank(freelancer);
        escrow.submit(id, 0, keccak256("work-1"));
        vm.prank(client);
        escrow.approve(id, 0);

        vm.startPrank(freelancer);
        escrow.withdraw();
        vm.expectRevert("nothing to withdraw");
        escrow.withdraw();
        vm.stopPrank();
    }
}
