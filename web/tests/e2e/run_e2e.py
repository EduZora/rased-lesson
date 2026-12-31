#!/usr/bin/env python3
"""CLI runner for «راصد الحصة» Playwright E2E test suite (stdlib unittest).

Examples:
    python3 rased_web/tests/e2e/run_e2e.py --list
    python3 rased_web/tests/e2e/run_e2e.py --tier 1 --verbose
    python3 rased_web/tests/e2e/run_e2e.py --tier all --screenshots-dir /home/antigravity/rased_web_screenshots
"""

from __future__ import annotations

import argparse
import os
import sys
import time
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
if str(HERE) not in sys.path:
    sys.path.insert(0, str(HERE))

TIER_MODULES = {
    "1": "test_tier1_features",
    "2": "test_tier2_boundaries",
    "3": "test_tier3_cross_feature",
    "4": "test_tier4_scenarios",
}


def iter_suite_tests(suite: unittest.TestSuite):
    for item in suite:
        if isinstance(item, unittest.TestSuite):
            yield from iter_suite_tests(item)
        else:
            yield item


def load_tier_suite(tier_key: str) -> unittest.TestSuite:
    loader = unittest.TestLoader()
    mod_name = TIER_MODULES[tier_key]
    return loader.loadTestsFromName(mod_name)


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run «راصد الحصة» Playwright E2E tests (Tiers 1–4).",
    )
    parser.add_argument(
        "--tier",
        choices=["1", "2", "3", "4", "all"],
        default="all",
        help="Which tier to run/list (default: all).",
    )
    parser.add_argument(
        "--list",
        action="store_true",
        help="List discovered tests and counts without launching Chromium.",
    )
    parser.add_argument(
        "--base-dir",
        default="/home/antigravity/rased_web",
        help="Directory containing index.html to serve (default: /home/antigravity/rased_web).",
    )
    parser.add_argument(
        "--screenshots-dir",
        default="",
        help="Optional directory to save verification PNG screenshots.",
    )
    parser.add_argument(
        "--verbose",
        "-v",
        action="store_true",
        help="Verbose unittest output.",
    )
    parser.add_argument(
        "--fail-fast",
        action="store_true",
        help="Stop on first failure or error.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    os.environ["RASED_E2E_BASE_DIR"] = str(Path(args.base_dir).resolve())
    if args.screenshots_dir:
        os.environ["RASED_E2E_SCREENSHOTS_DIR"] = str(Path(args.screenshots_dir).resolve())
    else:
        os.environ.pop("RASED_E2E_SCREENSHOTS_DIR", None)

    selected_tiers = ["1", "2", "3", "4"] if args.tier == "all" else [args.tier]

    if args.list:
        grand_total = 0
        print("Discovered E2E Tests («راصد الحصة»):")
        print("=" * 60)
        for tier_key in selected_tiers:
            suite = load_tier_suite(tier_key)
            tests = list(iter_suite_tests(suite))
            grand_total += len(tests)
            print(f"\nTier {tier_key} ({TIER_MODULES[tier_key]}): {len(tests)} test methods")
            for t in tests:
                print(f"  - {t.id()}")
        print("\n" + "=" * 60)
        print(f"Total: {grand_total} test methods across {len(selected_tiers)} tier(s)")
        return 0

    summary: list[tuple[str, int, int, int, float]] = []
    any_failure = False
    verbosity = 2 if args.verbose else 1

    for tier_key in selected_tiers:
        suite = load_tier_suite(tier_key)
        runner = unittest.TextTestRunner(verbosity=verbosity, failfast=args.fail_fast)
        print(f"\n=== Running Tier {tier_key}: {TIER_MODULES[tier_key]} ===", flush=True)
        start = time.time()
        result = runner.run(suite)
        elapsed = time.time() - start
        passed = result.testsRun - len(result.failures) - len(result.errors) - len(result.skipped)
        summary.append(
            (
                f"Tier {tier_key}",
                result.testsRun,
                passed,
                len(result.failures) + len(result.errors),
                elapsed,
            )
        )
        if not result.wasSuccessful():
            any_failure = True
            if args.fail_fast:
                break

    print("\n" + "=" * 64)
    print(f"{'Tier':<10} {'Run':>6} {'Passed':>8} {'Failed':>8} {'Duration':>10}")
    print("-" * 64)
    total_run = total_pass = total_fail = 0
    total_sec = 0.0
    for label, run, passed, failed, sec in summary:
        print(f"{label:<10} {run:>6} {passed:>8} {failed:>8} {sec:>9.2f}s")
        total_run += run
        total_pass += passed
        total_fail += failed
        total_sec += sec
    print("-" * 64)
    print(f"{'TOTAL':<10} {total_run:>6} {total_pass:>8} {total_fail:>8} {total_sec:>9.2f}s")
    print("=" * 64)

    return 1 if any_failure else 0


if __name__ == "__main__":
    raise SystemExit(main())
