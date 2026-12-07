/**
 * Animation helpers. Uses transform/opacity only. Honours reduce motion + quick mode.
 */

export function durationScale(prefs) {
	if (prefs.reduceMotion) return 0;
	if (prefs.quickMode) return 0.5;
	return 1;
}

export function wait(ms, prefs) {
	const scale = durationScale(prefs);
	if (scale === 0) return Promise.resolve();
	return new Promise((resolve) => setTimeout(resolve, ms * scale));
}

/**
 * Wait that can be skipped via AbortSignal or a skip callback registration.
 * @returns {{ promise: Promise<void>, skip: () => void }}
 */
export function waitSkippable(ms, prefs) {
	const scale = durationScale(prefs);
	if (scale === 0) {
		return { promise: Promise.resolve(), skip() {} };
	}
	let done = false;
	let timer;
	let resolveFn;
	const promise = new Promise((resolve) => {
		resolveFn = () => {
			if (done) return;
			done = true;
			clearTimeout(timer);
			resolve();
		};
		timer = setTimeout(resolveFn, ms * scale);
	});
	return { promise, skip: () => resolveFn() };
}

export function prefersReducedMotion() {
	return typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
}
