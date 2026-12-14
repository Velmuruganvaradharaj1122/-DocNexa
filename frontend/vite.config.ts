import {readFileSync} from 'node:fs';
import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';

const portConfig = readFileSync(new URL('../port.config', import.meta.url), 'utf8');

function getPort(name: string): number {
    const matches = portConfig.match(new RegExp(`^\\s*${name}\\s*=\\s*(\\d+)\\s*$`, 'gm'));
    if (!matches || matches.length !== 1) {
        throw new Error(`Expected exactly one ${name} entry in port.config`);
    }

    const port = Number(matches[0].split('=')[1].trim());
    if (!Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`${name} in port.config must be between 1 and 65535`);
    }
    return port;
}

const frontendPort = getPort('front_end_port');
const backendPort = getPort('back_end_port');
const backendUrl = `http://127.0.0.1:${backendPort}`;

export default defineConfig({
    plugins: [react()],
    server: {
        port: frontendPort,
        strictPort: true,
        proxy: {
            '/api': {target: backendUrl, changeOrigin: false},
            '/admin': {target: backendUrl, changeOrigin: false},
            '/static': {target: backendUrl, changeOrigin: false},
        },
    },
});
