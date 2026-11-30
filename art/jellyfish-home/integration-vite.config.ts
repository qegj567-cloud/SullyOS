import {defineConfig, mergeConfig} from 'vite';
import config from '../../vite.config';
export default defineConfig(env => mergeConfig(config(env), {optimizeDeps:{entries:['test/fixtures/home3d.html']}}));
