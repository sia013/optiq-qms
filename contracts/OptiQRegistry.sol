// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @title OptiQRegistry
/// @notice Onchain registry for portfolio-optimization jobs on QMS.
///         A job commits to a problem (hash of assets, assumptions and
///         constraints). Solvers submit allocation weights; the contract
///         verifies the constraints (weights sum to 100%, per-asset cap)
///         and keeps the best-scoring solution per job.
/// @dev No funds are held, there is no owner and no admin function.
///      The score is computed offchain by the solver (expected return
///      minus a risk penalty, scaled by 10,000) and recorded as claimed;
///      constraint validity is enforced onchain.
contract OptiQRegistry {
    struct Job {
        address creator;
        bytes32 problemHash;
        uint8 assetCount;
        uint16 riskBps;
        uint16 maxAllocBps;
        uint64 createdAt;
        uint32 solutionCount;
        address bestSolver;
        int256 bestScore;
        uint16[] bestWeightsBps;
    }

    struct SolverStats {
        uint32 solutionsSubmitted;
        uint32 jobsCreated;
        uint32 bestCount;
    }

    Job[] private _jobs;
    mapping(address => SolverStats) private _solverStats;

    uint256 public totalSolutions;

    event JobCreated(
        uint256 indexed jobId,
        address indexed creator,
        bytes32 problemHash,
        uint8 assetCount,
        uint16 riskBps,
        uint16 maxAllocBps
    );
    event SolutionSubmitted(
        uint256 indexed jobId,
        address indexed solver,
        int256 score,
        bool isBest
    );
    event BestSolutionUpdated(
        uint256 indexed jobId,
        address indexed solver,
        int256 score
    );

    error InvalidAssetCount();
    error InvalidMaxAlloc();
    error InvalidRisk();
    error JobNotFound();
    error WrongWeightsLength();
    error WeightsMustSumTo10000();
    error WeightAboveMaxAlloc();

    /// @notice Register an optimization problem.
    /// @param problemHash keccak256 of the canonical problem definition
    ///        (assets, demo assumptions, budget, risk, constraints).
    /// @param assetCount number of assets in the problem (2..32).
    /// @param riskBps risk-aversion parameter, 0..10000.
    /// @param maxAllocBps per-asset allocation cap in bps (e.g. 6000 = 60%).
    /// @return jobId id of the new job.
    function createJob(
        bytes32 problemHash,
        uint8 assetCount,
        uint16 riskBps,
        uint16 maxAllocBps
    ) external returns (uint256 jobId) {
        if (assetCount < 2 || assetCount > 32) revert InvalidAssetCount();
        if (riskBps > 10000) revert InvalidRisk();
        // Cap must allow a full allocation: assetCount * maxAlloc >= 10000.
        if (maxAllocBps == 0 || maxAllocBps > 10000) revert InvalidMaxAlloc();
        if (uint256(assetCount) * uint256(maxAllocBps) < 10000) {
            revert InvalidMaxAlloc();
        }

        jobId = _jobs.length;
        Job storage job = _jobs.push();
        job.creator = msg.sender;
        job.problemHash = problemHash;
        job.assetCount = assetCount;
        job.riskBps = riskBps;
        job.maxAllocBps = maxAllocBps;
        job.createdAt = uint64(block.timestamp);
        job.bestScore = type(int256).min;

        _solverStats[msg.sender].jobsCreated += 1;

        emit JobCreated(jobId, msg.sender, problemHash, assetCount, riskBps, maxAllocBps);
    }

    /// @notice Submit a solution (allocation weights) for a job.
    /// @param jobId the job to solve.
    /// @param weightsBps one weight per asset, in bps; must sum to 10000
    ///        and each must be <= the job's maxAllocBps.
    /// @param score solver-claimed objective score (scaled by 10,000).
    /// @return isBest true if this became the job's best solution.
    function submitSolution(
        uint256 jobId,
        uint16[] calldata weightsBps,
        int256 score
    ) external returns (bool isBest) {
        if (jobId >= _jobs.length) revert JobNotFound();
        Job storage job = _jobs[jobId];
        if (weightsBps.length != job.assetCount) revert WrongWeightsLength();

        uint256 sum;
        for (uint256 i = 0; i < weightsBps.length; i++) {
            if (weightsBps[i] > job.maxAllocBps) revert WeightAboveMaxAlloc();
            sum += weightsBps[i];
        }
        if (sum != 10000) revert WeightsMustSumTo10000();

        job.solutionCount += 1;
        totalSolutions += 1;
        _solverStats[msg.sender].solutionsSubmitted += 1;

        isBest = score > job.bestScore;
        if (isBest) {
            if (job.bestSolver != address(0) && job.bestSolver != msg.sender) {
                _solverStats[job.bestSolver].bestCount -= 1;
            }
            if (job.bestSolver != msg.sender) {
                _solverStats[msg.sender].bestCount += 1;
            }
            job.bestSolver = msg.sender;
            job.bestScore = score;
            delete job.bestWeightsBps;
            for (uint256 i = 0; i < weightsBps.length; i++) {
                job.bestWeightsBps.push(weightsBps[i]);
            }
            emit BestSolutionUpdated(jobId, msg.sender, score);
        }

        emit SolutionSubmitted(jobId, msg.sender, score, isBest);
    }

    function totalJobs() external view returns (uint256) {
        return _jobs.length;
    }

    function getJob(uint256 jobId)
        external
        view
        returns (
            address creator,
            bytes32 problemHash,
            uint8 assetCount,
            uint16 riskBps,
            uint16 maxAllocBps,
            uint64 createdAt,
            uint32 solutionCount,
            address bestSolver,
            int256 bestScore
        )
    {
        if (jobId >= _jobs.length) revert JobNotFound();
        Job storage job = _jobs[jobId];
        return (
            job.creator,
            job.problemHash,
            job.assetCount,
            job.riskBps,
            job.maxAllocBps,
            job.createdAt,
            job.solutionCount,
            job.bestSolver,
            job.bestScore
        );
    }

    function getBestWeights(uint256 jobId) external view returns (uint16[] memory) {
        if (jobId >= _jobs.length) revert JobNotFound();
        return _jobs[jobId].bestWeightsBps;
    }

    function solverStats(address solver)
        external
        view
        returns (uint32 solutionsSubmitted, uint32 jobsCreated, uint32 bestCount)
    {
        SolverStats storage s = _solverStats[solver];
        return (s.solutionsSubmitted, s.jobsCreated, s.bestCount);
    }
}
