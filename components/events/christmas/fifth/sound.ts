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

    countdown(n: number) {
        // D 大调。低声部先问，高声部接过来。只排当前这一拍，黑幕停多久都不抢答。
        const [fs4, a4, b4, d5, e5, fs5] = [369.99, 440, 493.88, 587.33, 659.26, 739.99];
        const bar = [
            [fs4, a4], [b4], [d5],
            [fs5, e5], [d5], [a4],
            [a4, b4], [d5], [e5, a4], [d5],
        ][10 - n];
        if (!bar) return;
        const pluck = (hz: number, volume: number, duration: number, delay = 0) => {
            this.sound(hz, hz, volume, duration, delay);
            // 短促的泛音模拟音乐盒簧片，余音只留柔和的基频。
            const overtone = hz * 2.01;
            this.sound(overtone, overtone, volume * .14, .29, delay);
        };
        // 5 只显示 640ms。最后一拍两声部相隔八度，让余音融进第一朵烟花。
        pluck(bar[0], bar[0] > d5 ? .066 : .084, n === 5 ? .55 : n === 1 ? 1.55 : 1.12);
        if (bar[1]) pluck(bar[1], .052, .78, .41);
        if (n === 1) pluck(d5 / 2, .068, 1.7, .09);
    }

    knock() {
        this.sound(450, 270, .35, .13);
        this.sound(1500, 1360, .09, .25);
        this.sound(3200, 400, .6, .08, 0, true);
    }

    pencil(reply: boolean) {
        this.sound(1800, 860, .064, reply ? .61 : .24, 0, true);
        if (reply) {
            this.sound(988, 988, .072, .46);
            this.sound(1318, 1318, .052, .66, .17);
        }
    }

    bloom() {
        this.sound(135, 34, .23, .66);
        this.sound(1800, 76, .76, 1.4, .02, true);
        this.sound(380, 64, .45, 1.65, .21, true);
        for (let i = 0; i < 8; i++) this.sound(5400, 740, .055, .14, .28 + Math.random() * .8, true);
    }
}
