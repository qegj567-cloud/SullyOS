import { afterEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { syncNativeDesktopPet } from './sync-native-desktop-pet.mjs';

const roots: string[] = [];
afterEach(() => {
    for (const root of roots.splice(0)) {
        if (path.dirname(root) !== path.resolve(os.tmpdir()) || !path.basename(root).startsWith('sully-pet-test-'))
            throw new Error('Unexpected test path');
        fs.rmSync(root, { recursive: true, force: true });
    }
});

function fixture(isolated = false) {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sully-pet-test-'));
    roots.push(root);
    const app = path.join(root, 'android/app');
    const main = path.join(app, 'src/main');
    const java = path.join(main, 'java/com/aetheros/simulator');
    const activity = path.join(java, 'MainActivity.java');
    const manifest = path.join(main, 'AndroidManifest.xml');
    const gradle = path.join(app, 'build.gradle');
    const config = path.join(isolated ? path.join(main, 'assets') : root, 'capacitor.config.json');
    fs.mkdirSync(path.dirname(config), { recursive: true });
    fs.mkdirSync(java, { recursive: true });
    const appId = isolated ? 'com.aetheros.simulator.petqa' : 'com.aetheros.simulator';
    fs.writeFileSync(config, JSON.stringify({ appId }));
    fs.writeFileSync(gradle, 'android { defaultConfig { applicationId "' + appId + '" } }\n');
    fs.writeFileSync(manifest, [
        '<manifest xmlns:android="http://schemas.android.com/apk/res/android">',
        '    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />',
        '    <application android:label="keep">',
        '        <service android:name=".ExistingPush" android:exported="false" />',
        '    </application>',
        '</manifest>',
    ].join('\n'));
    const lifecycle = isolated ? [
        '    protected void onCreate(Bundle state) {',
        '        registerPlugin(SystemAlarmPlugin.class);',
        '        super.onCreate(state);',
        '        ImmersiveSystemBars.install(this);',
        '    }',
    ] : [];
    fs.writeFileSync(activity, ['package com.aetheros.simulator;', 'public class MainActivity extends BridgeActivity {', ...lifecycle, '}'].join('\n'));
    return { root, config, activity, manifest, gradle, java, appId };
}

const read = (file: string) => fs.readFileSync(file, 'utf8');

it.each([true, false])('integrates a private overlay service exactly once (isolated build %s)', isolated => {
    const f = fixture(isolated);
    syncNativeDesktopPet(f.root);
    const files = [f.manifest, f.activity, f.gradle, f.config];
    const [manifest, activity, gradle, config] = files.map(read);
    expect(manifest).toContain('android:name=".ExistingPush"');
    expect(manifest.match(/android\.permission\.FOREGROUND_SERVICE"/g)).toHaveLength(1);
    expect(manifest).toContain('android.permission.SYSTEM_ALERT_WINDOW');
    expect(manifest).toContain('android.permission.FOREGROUND_SERVICE_SPECIAL_USE');
    expect(manifest).not.toMatch(/android\.permission\.(?:READ_MEDIA_IMAGES|READ_EXTERNAL_STORAGE|MANAGE_EXTERNAL_STORAGE|FOREGROUND_SERVICE_MEDIA_PROJECTION)/);
    expect(manifest).toContain('android:name="com.aetheros.simulator.DesktopPetService"');
    expect(manifest).toContain('android:exported="false" android:stopWithTask="true" android:foregroundServiceType="specialUse"');
    expect(manifest).toContain('android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE');
    expect(manifest.match(/<activity android:name="com\.aetheros\.simulator\.DesktopPetPhotoActivity"/g)).toHaveLength(1);
    expect(manifest).toContain('android:exported="false" android:taskAffinity="" android:excludeFromRecents="true"');
    expect(manifest).toContain('@android:style/Theme.Translucent.NoTitleBar');
    expect(activity).toMatch(/registerPlugin\(DesktopPetPlugin\.class\);\s+super\.onCreate/);
    if (isolated) {
        expect(activity).toContain('registerPlugin(SystemAlarmPlugin.class)');
        expect(activity).toContain('ImmersiveSystemBars.install(this)');
    }
    expect(gradle).toContain(f.appId);
    expect(gradle).toContain('androidx.webkit:webkit:');
    expect(JSON.parse(config).appId).toBe(f.appId);
    for (const name of ['DesktopPetPlugin.java', 'DesktopPetService.java', 'DesktopPetPlayer.java', 'DesktopPetScreenshots.java', 'DesktopPetPhotoActivity.java'])
        expect(read(path.join(f.java, name))).toBe(read(path.resolve('native/android/desktop-pet', name)));
    syncNativeDesktopPet(f.root);
    expect(files.map(read)).toEqual([manifest, activity, gradle, config]);
});

it.each(['activity', 'config', 'manifest'] as const)('refuses unsafe %s before writing native code', field => {
    const f = fixture(true);
    const bad = {
        activity: read(f.activity).replace('super.onCreate(state);', 'customLifecycle();'),
        config: '{"appId":"other.app"}',
        manifest: read(f.manifest).replace('.ExistingPush', '.DesktopPetService'),
    };
    fs.writeFileSync(f[field], bad[field]);
    const files = [f.activity, f.manifest, f.gradle];
    const before = files.map(read);
    expect(() => syncNativeDesktopPet(f.root)).toThrow();
    expect(files.map(read)).toEqual(before);
    expect(fs.readdirSync(f.java)).toEqual(['MainActivity.java']);
});

it('refuses an existing exported photo activity rather than exposing a second entry point', () => {
    const f = fixture(true);
    const existing = read(f.manifest).replace('</application>', '<activity android:name=".DesktopPetPhotoActivity" android:exported="true" /></application>');
    fs.writeFileSync(f.manifest, existing);
    expect(() => syncNativeDesktopPet(f.root)).toThrow(/DesktopPetPhotoActivity/);
    expect(read(f.manifest)).toBe(existing);
    expect(fs.readdirSync(f.java)).toEqual(['MainActivity.java']);
});
