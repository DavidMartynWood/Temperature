/**
 * Optional Web Audio beeps. Muted by default; only after a user gesture.
 */

let ctx = null;
let enabled = false;
let unlocked = false;

export function setSoundEnabled(on) {
	enabled = !!on;
}

export function isSoundEnabled() {
	return enabled;
}

function ensureCtx() {
	if (!ctx) {
		const AC = window.AudioContext || window.webkitAudioContext;
		if (!AC) return null;
		ctx = new AC();
	}
	return ctx;
}

export async function unlockAudio() {
	const c = ensureCtx();
	if (!c) return;
	if (c.state === "suspended") await c.resume();
	unlocked = true;
}

function tone(freq, duration, type = "sine", gain = 0.04) {
	if (!enabled || !unlocked) return;
	const c = ensureCtx();
	if (!c) return;
	const now = c.currentTime;
	const osc = c.createOscillator();
	const g = c.createGain();
	osc.type = type;
	osc.frequency.value = freq;
	g.gain.value = gain;
	g.gain.exponentialRampToValueAtTime(0.001, now + duration);
	osc.connect(g);
	g.connect(c.destination);
	osc.start(now);
	osc.stop(now + duration);
}

export const sound = {
	deal() {
		tone(420, 0.05, "triangle", 0.03);
	},
	flip() {
		tone(520, 0.08, "sine", 0.04);
	},
	win() {
		tone(660, 0.12, "sine", 0.05);
		setTimeout(() => tone(880, 0.15, "sine", 0.04), 80);
	},
	lose() {
		tone(220, 0.18, "triangle", 0.04);
	},
	draw() {
		tone(400, 0.08, "square", 0.025);
	},
	over() {
		tone(523, 0.1);
		setTimeout(() => tone(659, 0.1), 100);
		setTimeout(() => tone(784, 0.2), 200);
	},
};
