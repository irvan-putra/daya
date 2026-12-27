#!/usr/bin/env bash
# The emulator half of the check list: install the debug APK on the running device, take the two
# screens the smoke test is about, and run the instrumented test.
#
#     bash android/ci/run.sh
#
# The emulator itself comes from the workflow; this script only uses adb.
set -euo pipefail
cd "$(dirname "$0")/.."

adb install -r app/build/outputs/apk/debug/daya-v*-debug.apk
adb shell am start -W -n com.vanipy.daya/.MainActivity
sleep 5
mkdir -p ci/shots
adb exec-out screencap -p > ci/shots/home.png
adb shell input tap 600 120 || true
sleep 3
adb exec-out screencap -p > ci/shots/models.png

adb install -r app/build/outputs/apk/androidTest/debug/daya-v*-debug-androidTest.apk
adb shell am instrument -w -r com.vanipy.daya.test/androidx.test.runner.AndroidJUnitRunner \
    | tee ci/shots/instrumented.txt
grep -q 'OK (2 tests)' ci/shots/instrumented.txt
