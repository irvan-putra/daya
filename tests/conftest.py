"""The Chrome-driven scripts are not pytest tests.

They are run directly (`python3 tests/browser_test.py`) and need a browser,
so pytest must not try to collect them.
"""

collect_ignore = [
    "browser_test.py",
    "browser_test_compose.py",
    "browser_test_view.py",
]
