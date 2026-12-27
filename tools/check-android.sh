#!/bin/sh
# The Android half of the check list, the same way tools/check.sh is the Python and page half.
# One Gradle command, so configuration happens once and any step failing fails the script.
#
#     sh tools/check-android.sh
#
# Needs a JDK 17 and the Android SDK; CI gets both from the emulator workflow.
set -eu

cd "$(dirname "$0")/../android"

# The report first, so the numbers are on screen even when the gate below is the thing that fails.
./gradlew --no-daemon \
    spotlessCheck \
    :app:jacocoTestReport \
    :app:lintDebug \
    :app:assembleDebug
python3 tools/coverage-summary.py \
    app/build/reports/jacoco/jacocoTestReport/jacocoTestReport.csv
./gradlew --no-daemon :app:jacocoTestCoverageVerification
