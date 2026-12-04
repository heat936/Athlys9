#!/usr/bin/env bash
set -euo pipefail
root="$RUNNER_TEMP/athlys-install-check"
sdk="${ANDROID_HOME:?}"
image='system-images;android-34;google_apis;x86_64'
export PATH="$sdk/platform-tools:$sdk/emulator:$sdk/cmdline-tools/latest/bin:$PATH"
stage='SDK and emulator setup'
trap 'echo "Android check failed during $stage." >&2' ERR
trap 'adb emu kill >/dev/null 2>&1 || true' EXIT
if [[ ! -w /dev/kvm ]]; then
  sudo chgrp "$(id -gn)" /dev/kvm
  sudo chmod g+rw /dev/kvm
fi
sdkmanager 'platform-tools' 'emulator' "$image" >"$root/sdk.log" 2>&1
avdmanager create avd --force -n installation -k "$image" --device pixel_6 <<<no >"$root/avd.log" 2>&1
stage='emulator boot'
emulator -avd installation -no-window -no-audio -no-snapshot -no-boot-anim -gpu swiftshader_indirect -cores 2 -memory 2048 >"$root/emulator.log" 2>&1 &
timeout 240 adb wait-for-device >"$root/adb.log" 2>&1
for ((i=0; i<120; i++)); do
  [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" != 1 ]] || break
  sleep 2
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell input keyevent KEYCODE_WAKEUP >/dev/null
adb shell wm dismiss-keyguard >/dev/null
stage='package installation'
aapt=$(find "$sdk/build-tools" -type f -name aapt | sort -V | tail -1)
[[ -x "$aapt" ]]
"$aapt" dump badging "$root/package.apk" >"$root/badging.log" 2>&1
package=$(sed -n "s/^package: name='\([^']*\)'.*/\1/p" "$root/badging.log")
[[ "$package" =~ ^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$ ]]
adb install -r -t "$root/package.apk" >"$root/install.log" 2>&1
grep -qx 'Success' "$root/install.log"
adb shell cmd package resolve-activity --brief -a android.intent.action.MAIN -c android.intent.category.LAUNCHER "$package" >"$root/activity.log"
component=$(tail -1 "$root/activity.log" | tr -d '\r')
[[ "$component" == "$package/"* ]]
echo 'APK installed. The launcher activity resolved.'

check_launch() {
  adb shell am start -W -n "$component" >"$root/start.log" 2>&1
  grep -Eq '^Status: ok[[:space:]]*$' "$root/start.log"
  sleep 8
  adb shell pidof "$package" >"$root/pid.log"
  [[ -s "$root/pid.log" ]]
  adb shell dumpsys activity activities >"$root/activities.log"
  grep -E 'topResumedActivity|mResumedActivity|ResumedActivity' "$root/activities.log" | grep -F "$package/" >/dev/null
}
stage='first launch'
check_launch
echo 'First launch passed with the application in the foreground.'
stage='offline cold launch'
adb shell cmd connectivity airplane-mode enable >/dev/null
adb shell svc wifi disable >/dev/null
adb shell svc data disable >/dev/null
[[ "$(adb shell settings get global airplane_mode_on | tr -d '\r')" == 1 ]]
adb shell am force-stop "$package"
check_launch
echo 'Offline cold launch passed with the application in the foreground.'
