// Created on user interaction only. Each sound has its own short envelope.
export class WindowSound {
    private ctx?: AudioContext;
    private noise?: AudioBuffer;
    private out?: GainNode;

    unlock() {
        try {
            if (!this.ctx) {
                const Audio = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
                if (!Audio) return;
                const c = this.ctx = new Audio();
                this.out = c.createGain();
                this.out.gain.value = .34;
                this.out.connect(c.destination);
                this.noise = c.createBuffer(1, c.sampleRate, c.sampleRate);
                const samples = this.noise.getChannelData(0);
                for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
            }
            if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
        } catch { /* Audio is optional in embedded browsers. */ }
    }

    close() {
        const c = this.ctx;
        this.ctx = undefined;
        this.noise = undefined;
        this.out = undefined;
        if (c && c.state !== 'closed') void c.close().catch(() => {});
    }

    private sound(from: number, to: number, volume: number, duration: number, delay = 0, noise = false) {
        const c = this.ctx;
        if (!c || !this.out || !this.noise || c.state !== 'running' || document.hidden) return;
        const at = c.currentTime + delay, end = at + duration;
        const gain = c.createGain();
        gain.gain.setValueAtTime(0, at);
        gain.gain.linearRampToValueAtTime(volume, at + .008);
        gain.gain.exponentialRampToValueAtTime(.0001, end);
        gain.connect(this.out);
        if (noise) {
            const src = c.createBufferSource(), filter = c.createBiquadFilter();
            src.buffer = this.noise;
            src.loop = true;
            filter.type = 'lowpass';
            filter.frequency.setValueAtTime(from, at);
            filter.frequency.exponentialRampToValueAtTime(to, end);
            src.connect(filter).connect(gain);
            src.start(at);
            src.stop(end);
        } else {
            const osc = c.createOscillator();
            osc.frequency.setValueAtTime(from, at);
            osc.frequency.exponentialRampToValueAtTime(to, end);
            osc.connect(gain);
            osc.start(at);
            osc.stop(end);
        }
    }

    countdown(n: 10 | 7 | 4 | 2) {
        const c = this.ctx, out = this.out;
        if (!c || !out || c.state !== 'running' || document.hidden) return;
        // Each voicing breathes across several numbers. Fall silent before the blackout.
        const [duration, ...notes] = {
            10: [4.1, 146.83, 220, 329.63, 277.18],
            7:  [3.5, 196, 293.66, 246.94, 220],
            4:  [2.9, 196, 246.94, 293.66, 369.99],
            2:  [3.2, 146.83, 220, 329.63, 293.66],
        }[n];
        const start = c.currentTime;
        notes.forEach((hz, i) => {
            const voice = c.createOscillator(), level = c.createGain();
            const offset = [0, .21, .47, .81][i];
            const peak = [.034, .024, .018, .014][i];
            const curve = Float32Array.from({ length: 64 }, (_, j) => peak * Math.sin(Math.PI * j / 63) ** 2);
            voice.frequency.value = hz;
            level.gain.setValueCurveAtTime(curve, start + offset, duration - offset);
            voice.connect(level).connect(out);
            voice.start(start + offset);
            voice.stop(start + duration);
        });
    }

    knock() {
        this.sound(358, 218, .11, .16);
        this.sound(688, 602, .026, .24);
        this.sound(1460, 440, .14, .12, 0, true);
    }

    pencil(reply: boolean) {
        this.sound(1800, 860, .064, reply ? .61 : .24, 0, true);
        if (reply) {
            this.sound(988, 988, .072, .46);
            this.sound(1318, 1318, .052, .66, .17);
        }
    }

    bloom() {
        this.sound(135, 34, .13, .66);
        this.sound(1400, 76, .35, 1.4, .02, true);
        this.sound(380, 64, .21, 1.65, .21, true);
        for (let i = 0; i < 8; i++) this.sound(4300, 740, .032, .14, .28 + Math.random() * .8, true);
    }
}
