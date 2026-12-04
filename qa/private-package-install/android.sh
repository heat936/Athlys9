#!/usr/bin/env bash
set -euo pipefail
root="$RUNNER_TEMP/athlys-install-check"
sdk="${ANDROID_HOME:?}"
stage='package installation'
trap 'echo "Android check failed during $stage." >&2' ERR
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
