/**
 * Seedable mulberry32 PRNG for replayable deals and AI choices.
 * Pure; no Math.random.
 */

/**
 * @param {number} seed
 * @param {number} [state] saved internal counter, so a resumed game continues the same sequence
 */
export function createRng(seed, state) {
	let t = (state == null ? seed : state) >>> 0;
	const next = () => {
		t += 0x6d2b79f5;
		let r = Math.imul(t ^ (t >>> 15), 1 | t);
		r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
		return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
	};
	return {
		seed: seed >>> 0,
		/** Internal counter after every draw so far. */
		getState() {
			return t >>> 0;
		},
		/** Uniform [0, 1). */
		random: next,
		/** Inclusive integer range. */
		int(min, max) {
			return min + Math.floor(next() * (max - min + 1));
		},
		/** Pick one element uniformly. */
		pick(arr) {
			if (!arr.length) throw new Error("rng.pick: empty array");
			return arr[Math.floor(next() * arr.length)];
		},
		/** Weighted pick; weights same length as arr. */
		pickWeighted(arr, weights) {
			if (arr.length !== weights.length) throw new Error("rng.pickWeighted: length mismatch");
			const total = weights.reduce((a, b) => a + b, 0);
			let roll = next() * total;
			for (let i = 0; i < arr.length; i++) {
				roll -= weights[i];
				if (roll < 0) return arr[i];
			}
			return arr[arr.length - 1];
		},
		/** Fisher–Yates shuffle; returns new array. */
		shuffle(arr) {
			const out = arr.slice();
			for (let i = out.length - 1; i > 0; i--) {
				const j = Math.floor(next() * (i + 1));
				[out[i], out[j]] = [out[j], out[i]];
			}
			return out;
		},
		between(minMs, maxMs) {
			return minMs + next() * (maxMs - minMs);
		},
	};
}
