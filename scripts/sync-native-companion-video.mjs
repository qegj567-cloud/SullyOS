import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function syncCompanionVideo(wrapperRoot) {
    const root = fs.realpathSync(wrapperRoot);
    if (JSON.parse(fs.readFileSync(path.join(root, 'capacitor.config.json'), 'utf8')).appId !== 'com.aetheros.simulator')
        throw new Error('Unexpected Capacitor application ID');
    const app = path.join(root, 'android/app');
    const java = path.join(app, 'src/main/java/com/aetheros/simulator');
    const activity = path.join(java, 'MainActivity.java'), gradle = path.join(app, 'build.gradle');
    const plugin = path.join(java, 'CompanionVideoPlugin.java');
    for (const file of [activity, gradle, plugin]) {
        const resolved = fs.existsSync(file) ? fs.realpathSync(file) : path.join(fs.realpathSync(path.dirname(file)), path.basename(file));
        if (!resolved.startsWith(root + path.sep)) throw new Error('Companion video target is outside the wrapper');
    }
    let source = fs.readFileSync(activity, 'utf8'), build = fs.readFileSync(gradle, 'utf8');
    if (!source.includes('registerPlugin(CompanionVideoPlugin.class)')) {
        const calls = [...source.matchAll(/^([ \t]*)super\.onCreate\([^;\n]*\);/gm)];
        if (calls.length !== 1) throw new Error('Register CompanionVideoPlugin.class before super.onCreate in MainActivity');
        source = source.replace(calls[0][0], calls[0][1] + 'registerPlugin(CompanionVideoPlugin.class);\n' + calls[0][0]);
    }
    const dependencies = ['media3-common', 'media3-transformer'].filter(name => !build.includes('androidx.media3:' + name + ':'));
    if (dependencies.length) build += '\n// Local WebM to H.264 MP4 for Companion camera clips.\ndependencies {\n' +
        dependencies.map(name => '    implementation "androidx.media3:' + name + ':1.3.1"').join('\n') + '\n}\n';
    fs.copyFileSync(new URL('../native/android/companion-video/main/java/com/aetheros/simulator/CompanionVideoPlugin.java', import.meta.url), plugin);
    fs.writeFileSync(activity, source);
    fs.writeFileSync(gradle, build);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) syncCompanionVideo(process.argv[2]);
