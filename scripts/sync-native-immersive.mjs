import fs from 'node:fs';
import path from 'node:path';

const root = fs.realpathSync(process.argv[2]);
const config = JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8'));
if (config.appId !== 'com.aetheros.simulator') throw new Error('Unexpected Capacitor application ID');

const dir = fs.realpathSync(path.join(root, 'android/app/src/main/java/com/aetheros/simulator'));
const activity = fs.realpathSync(path.join(dir, 'MainActivity.java'));
const helper = path.join(dir, 'ImmersiveSystemBars.java');
for (const target of [activity, fs.existsSync(helper) ? fs.realpathSync(helper) : helper]) {
    if (!target.startsWith(root + path.sep)) throw new Error('Immersive mode target is outside the wrapper');
}
const source = fs.readFileSync(activity, 'utf8');
const call = 'ImmersiveSystemBars.install(this);';
const sites = [...source.matchAll(/^([ \t]*)super\.onCreate\([^;\n]*\);/gm)];
if (sites.length !== 1) throw new Error('Expected one MainActivity super.onCreate call');
fs.copyFileSync(new URL('../native/android/immersive/main/java/com/aetheros/simulator/ImmersiveSystemBars.java', import.meta.url), helper);
if (!source.includes(call)) {
    const newline = source.includes('\r\n') ? '\r\n' : '\n';
    fs.writeFileSync(activity, source.replace(sites[0][0], sites[0][0] + newline + sites[0][1] + call));
}
