# Daya for Android

A test build of the small-model pages as an app, so the pages that need a phone's
microphone, camera or motion sensor can be used on a phone rather than hoped at.

Version 0.1.0, package `com.vanipy.daya`, debug-signed. Not the release key.

## What it is

One WebView, the repository's own `docs/` pages inside it, and a bar with back,
`pages`, `models` and the version. The pages are copied into assets at build time
and served untouched: the only change made to a page on its way to the screen is
a `<script>` tag for the shim, so what runs here is what the web version
publishes.

What the app adds on top of the web version:

- **Permissions.** The app asks for the microphone and the camera itself, the
  first time a page wants them, and hands the answer to the page.
- **Motion from the phone's own sensors.** The WebView's `devicemotion` event is
  not used: the accelerometer, the linear acceleration and the gyroscope are read
  at the game rate and pushed into the page about fifty times a second, in the
  shape the page already listens for. On a phone without a linear-acceleration
  sensor, gravity is estimated with a low-pass filter and subtracted.
- **Models in the app's own store.** A page never writes its model into the
  browser cache. The shim asks the app, the app answers with a file under
  `filesDir/models`, and the page fetches it from the app's local host. That is
  what makes every megabyte listable and deletable.
- **A size before a download.** The first time a page wants its model, a sheet
  says what it is, how big it is and how much room the phone has, and nothing is
  fetched until Download is tapped. When free space is within 200 MB of the
  download, the sheet warns instead of starting and offers the models screen.
- **A models screen.** Every model with its name, size, the date it was fetched
  and the page that uses it; total space used and free space; delete one, or
  delete all behind a confirm. It says plainly that deleting only means
  downloading again. Pages whose model is stored are marked `downloaded` on the
  pages list, so nothing refetches 63 MB unannounced.

Nothing is bundled but the pages: the APK holds no model and no runtime. The
JavaScript libraries the demos import (onnxruntime-web, transformers.js,
MediaPipe tasks-vision) still come from their CDNs on first use, and the WebView's
HTTP cache keeps them; that is code, not models, and it is what keeps the APK
small. Offline, every page opens and reads; a page whose library has never been
loaded cannot run its demo until it has been online once.

## Build

    cd android && ./gradlew assembleDebug

Needs a JDK 17 and an Android SDK with `platforms/android-35`; Gradle and the
Android Gradle Plugin come in through the wrapper. The build produces
`android/app/build/outputs/apk/debug/daya-v0.1.0-debug.apk`. A release APK is
signed with the app's own key when `DAYA_KEYSTORE_FILE`, `DAYA_STORE_PASSWORD`,
`DAYA_KEY_ALIAS` and `DAYA_KEY_PASSWORD` are set, and left unsigned otherwise.

The assets are made during the build: `docs/*.html`, `*.css` and `*.js` are copied
in unchanged, and `assets-src/` supplies the shim, the models list and the models
screen. Nothing is committed twice, so the pages inside the APK are the pages the
web version publishes.

## Checks

    sh tools/check-android.sh

Format (`spotlessCheck`, google-java-format), the unit tests under JaCoCo with the
same 100% line-and-branch gate the Python tools have, Android Lint, and the debug
and instrumented-test APKs. The emulator workflow runs that same list and then
installs the app on a device for the smoke test, because the microphone prompt,
the sensors and the downloads are things only a phone can settle.

## Why Gradle, when the build was a shell script

The build was aapt2, javac, d8, zipalign and apksigner in `android/build.sh`,
chosen to keep the APK small: no Gradle, no AndroidX, no dependency downloads. It
did that, and it also had nowhere to put a test, a coverage gate or a lint run, so
the Android code was the only code here with no checks.

The conversion costs nothing in size, measured rather than assumed: the hand build
produced a 154,946-byte APK, and the Gradle release build signed with the same
debug key produces 155,092 bytes, 146 bytes more. That difference is the manifest
and two metadata files AGP adds, against a dex 444 bytes smaller. The unsigned
release APK is 144,709 bytes, smaller than the hand build because the signing
block is most of what separates them. Nothing was added to the app: no AndroidX,
no dependencies, and the pages are still almost all of it.

## The models list

`assets-src/models.json` is generated, never hand-edited:

    python3 tools/make_models_manifest.py

It reads each file's size from the server with a HEAD, so the number the app shows
before a download is the number the server will send. A URL that has moved makes
the generator fail rather than write a guessed size. The generated file is
committed, so a build needs no network.

## The icon

    python3 tools/make_icon.py 0.1.0

One 192 px rounded square at `res/drawable/ic_launcher.png`, version strip across
the bottom, DejaVu Sans Bold, following the family rules in
`patuh/conventions.json` (`icon_family`).

The generator needs that font; it reads `PATUH_FONT` first, so point it at
patuh's own copy rather than keeping a second one here:

    PATUH_FONT=/path/to/patuh/fonts/DejaVuSans-Bold.ttf python3 tools/make_icon.py 0.1.0

## What a phone still has to show

Built and inspected, not yet run on a phone. These are the parts only a device
can settle: whether the microphone and camera prompts appear and are answered
correctly, whether the motion page's four states (still, picked up, held,
thrown) actually separate on a real accelerometer, whether the downloads finish
on a mobile connection, and how the pages perform on a mid-range phone.
