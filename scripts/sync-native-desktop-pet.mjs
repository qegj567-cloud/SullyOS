import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const namespace = 'com.aetheros.simulator';
const photoPicker = [
    '        <activity android:name="com.aetheros.simulator.DesktopPetPhotoActivity"',
    '            android:exported="false" android:taskAffinity="" android:excludeFromRecents="true"',
    '            android:theme="@android:style/Theme.Translucent.NoTitleBar" />',
].join('\n');
const service = [
    '        <service android:name="com.aetheros.simulator.DesktopPetService"',
    '            android:exported="false" android:stopWithTask="true" android:foregroundServiceType="specialUse">',
    '            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"',
    '                android:value="User-started floating desktop pet shown while the app is in the background" />',
    '        </service>',
].join('\n');

function patchManifest(xml) {
    if (!/<manifest\b[^>]*>/.test(xml) || !/<\/manifest>/.test(xml) || !/<\/application>/.test(xml))
        throw new Error('Unrecognized Android manifest');
    const permissions = ['SYSTEM_ALERT_WINDOW', 'FOREGROUND_SERVICE', 'FOREGROUND_SERVICE_SPECIAL_USE'];
    const missing = permissions.filter(name => !new RegExp('<uses-permission\\b[^>]*android:name\\s*=\\s*["\']android\\.permission\\.' + name + '["\']').test(xml));
    if (missing.length) {
        const tags = missing.map(name => '    <uses-permission android:name="android.permission.' + name + '" />');
        xml = xml.replace(/(<manifest\b[^>]*>)/, '$1\n' + tags.join('\n'));
    }
    if (!xml.replace(/\r\n/g, '\n').includes(service)) {
        if (/<service\b[^>]*android:name\s*=\s*["'][^"']*DesktopPetService["']/.test(xml))
            throw new Error('Review the existing DesktopPetService declaration before syncing');
        xml = xml.replace(/([ \t]*<\/application>)/, service + '\n$1');
    }
    if (!xml.replace(/\r\n/g, '\n').includes(photoPicker)) {
        if (/<activity\b[^>]*android:name\s*=\s*["'][^"']*DesktopPetPhotoActivity["']/.test(xml))
            throw new Error('Review the existing DesktopPetPhotoActivity declaration before syncing');
        xml = xml.replace(/([ \t]*<\/application>)/, photoPicker + '\n$1');
    }
    return xml;
}

function registerPlugin(activity) {
    if (!/^\s*package\s+com\.aetheros\.simulator\s*;/m.test(activity))
        throw new Error('Unexpected MainActivity package');
    const calls = [...activity.matchAll(/^([ \t]*)super\.onCreate\([^;\n]*\);/gm)];
    const existing = activity.match(/^[ \t]*registerPlugin\(\s*DesktopPetPlugin\.class\s*\);/m);
    if (calls.length === 1 && !existing)
        return activity.replace(calls[0][0], calls[0][1] + 'registerPlugin(DesktopPetPlugin.class);\n' + calls[0][0]);
    if (calls.length === 1 && existing && existing.index < calls[0].index) return activity;
    if (!existing && !/\bonCreate\s*\(/.test(activity) && /class\s+MainActivity\s+extends\s+BridgeActivity\s*\{/.test(activity))
        return activity.replace(/(class\s+MainActivity\s+extends\s+BridgeActivity\s*\{)/,
            '$1\n    @Override\n    protected void onCreate(android.os.Bundle state) {\n        registerPlugin(DesktopPetPlugin.class);\n        super.onCreate(state);\n    }\n');
    throw new Error('Register DesktopPetPlugin.class before super.onCreate in MainActivity');
}

export function syncNativeDesktopPet(wrapperRoot) {
    const root = fs.realpathSync(wrapperRoot);
    const inside = relative => {
        const target = path.join(root, relative);
        const resolved = fs.existsSync(target) ? fs.realpathSync(target) : path.join(fs.realpathSync(path.dirname(target)), path.basename(target));
        if (!resolved.startsWith(root + path.sep)) throw new Error('Desktop pet target is outside the wrapper');
        return resolved;
    };
    const main = 'android/app/src/main/';
    const java = main + 'java/com/aetheros/simulator/';
    // An isolated test build can contain just the already-synced Android project.
    const config = inside(fs.existsSync(path.join(root, 'capacitor.config.json')) ? 'capacitor.config.json' : main + 'assets/capacitor.config.json');
    const { appId } = JSON.parse(fs.readFileSync(config, 'utf8').replace(/^\uFEFF/, ''));
    if (appId !== namespace && appId !== namespace + '.petqa') throw new Error('Unexpected Capacitor application ID');

    const manifestFile = inside(main + 'AndroidManifest.xml');
    const activityFile = inside(java + 'MainActivity.java');
    const gradleFile = inside('android/app/build.gradle');
    const manifest = patchManifest(fs.readFileSync(manifestFile, 'utf8'));
    const activity = registerPlugin(fs.readFileSync(activityFile, 'utf8'));
    let gradle = fs.readFileSync(gradleFile, 'utf8');
    // Capacitor keeps WebKit as an implementation dependency. The app needs its own feature check.
    if (!gradle.includes('androidx.webkit:webkit:'))
        gradle += '\ndependencies { implementation "androidx.webkit:webkit:$rootProject.ext.androidxWebkitVersion" }\n';
    const sources = ['DesktopPetPlugin.java', 'DesktopPetService.java', 'DesktopPetPlayer.java', 'DesktopPetScreenshots.java', 'DesktopPetPhotoActivity.java'].map(name => [
        inside(java + name), fs.readFileSync(new URL('../native/android/desktop-pet/' + name, import.meta.url)),
    ]);
    for (const [file, source] of sources) fs.writeFileSync(file, source);
    fs.writeFileSync(manifestFile, manifest);
    fs.writeFileSync(activityFile, activity);
    fs.writeFileSync(gradleFile, gradle);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    if (!process.argv[2]) throw new Error('Pass the existing Capacitor wrapper directory');
    syncNativeDesktopPet(process.argv[2]);
    console.log('DesktopPet plugin and overlay service are ready. Rebuild the APK.');
}
