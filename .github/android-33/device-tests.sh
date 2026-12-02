set -euo pipefail
cd packages
pkg=com.aetheros.simulator
run_case() {
  adb shell am force-stop "$pkg"
  adb shell am instrument -w -r -e class "com.aetheros.qa.$1" "$pkg.test/androidx.test.runner.AndroidJUnitRunner" | tee result.log
  grep -Fq 'OK (1 test)' result.log
}
adb shell wm size 720x1280
adb shell wm density 280
adb shell svc wifi disable
adb shell svc data disable
adb install SullyOS-Android-v3.5.32.apk
adb install -r SullyOS-Android-v3.5.33.apk
adb shell dumpsys package "$pkg" | grep -F 'versionCode=30533'
adb uninstall "$pkg"
adb install qa-3.5.32.apk
adb install qa-tests.apk
adb shell pm grant "$pkg" android.permission.POST_NOTIFICATIONS
run_case 'ChannelDataTest#roundTrip'
adb install -r qa-3.5.33.apk
adb shell pm grant "$pkg" android.permission.RECORD_AUDIO
for test in 'ChannelDataTest#readAfterRestart' 'ChannelDataTest#roundTrip' 'SharedOfflineTest#offlineModels' 'SharedOfflineTest#coldCanary' 'NativeInputTest#microphoneAndClock' 'NativeReleaseTest#deviceAndVideo'; do
  run_case "$test"
done
