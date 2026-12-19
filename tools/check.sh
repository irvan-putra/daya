#!/bin/sh
# Every check this repository runs, in one place, so the local command and the CI job cannot
# drift apart. Each step fails the script.
#
#   sh tools/check.sh
#
# The tools come from requirements-dev.txt; CI installs that file first.
set -eu

echo "== ruff (lint)"
ruff check dayalib daya tests

echo "== ruff (format)"
ruff format --check dayalib daya tests

echo "== pyright"
pyright

echo "== pytest under coverage"
coverage run --source=dayalib -m pytest -q
coverage report --show-missing --fail-under=100
