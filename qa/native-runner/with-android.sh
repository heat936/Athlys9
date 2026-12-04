#!/usr/bin/env bash
# Boot the emulator, run the supplied QA command, then release the emulator.
set -euo pipefail
sdk="${ANDROID_HOME:?}"
image='system-images;android-34;google_apis;x86_64'
export PATH="$sdk/platform-tools:$sdk/emulator:$sdk/cmdline-tools/latest/bin:$PATH"
export ANDROID_USER_HOME="$RUNNER_TEMP/qa-android-home"
export ANDROID_AVD_HOME="$RUNNER_TEMP/qa-android-avds"
export ANDROID_SERIAL=emulator-5554
mkdir -p "$ANDROID_USER_HOME" "$ANDROID_AVD_HOME"
if [[ ! -w /dev/kvm ]]; then
  sudo chgrp "$(id -gn)" /dev/kvm
  sudo chmod g+rw /dev/kvm
fi
emulator -accel-check
sdkmanager 'emulator' 'platform-tools' "$image" > "$RUNNER_TEMP/qa-sdk.log" 2>&1 || { tail -12 "$RUNNER_TEMP/qa-sdk.log"; exit 1; }
avdmanager create avd --force -n runtime -k "$image" --device pixel_6 <<<no > "$RUNNER_TEMP/qa-avd.log" 2>&1 || { tail -12 "$RUNNER_TEMP/qa-avd.log"; exit 1; }
emulator -list-avds | grep -Fx runtime
config="$ANDROID_AVD_HOME/runtime.avd/config.ini"
sed -i '/^disk.dataPartition.size[[:space:]]*=/d' "$config"
echo 'disk.dataPartition.size=1536M' >> "$config"
df -h "$ANDROID_AVD_HOME"
adb start-server
log="$RUNNER_TEMP/qa-emulator-boot.log"
emulator -avd runtime -port 5554 -accel on -gpu software -no-window -no-audio -no-snapshot -no-boot-anim -camera-back none -cores 2 -memory 2048 -partition-size 1536 > "$log" 2>&1 &
emulator_pid=$!
trap 'adb -s "$ANDROID_SERIAL" emu kill >/dev/null 2>&1 || true' EXIT
boot_error() {
  echo 'Emulator could not boot.'
  grep -Ei 'panic|error|fatal|not enough|not found|gpu|disk|emulator version|invalid|qt|warning' "$log" | tail -25 | cut -c1-220 || true
  return 1
}
ready=0
for ((i=0; i<120; i++)); do
  if ! kill -0 "$emulator_pid" 2>/dev/null; then boot_error; fi
  if [[ "$(timeout 3 adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r' || true)" == 1 ]]; then
    ready=1
    break
  fi
  sleep 2
done
if [[ "$ready" != 1 ]]; then boot_error; fi
[[ "$(adb shell getprop ro.build.version.sdk | tr -d '\r')" == 34 ]]
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
echo 'Android 14 booted with hardware acceleration.'
"$@"
