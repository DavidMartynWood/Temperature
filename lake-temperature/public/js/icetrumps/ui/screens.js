/**
 * IceTrumps screen rendering and flow.
 */

import {
	MODE_CLASSIC,
	MODE_ONE_AND_DONE,
	CLASSIC_ROUND_CAP,
	aiView,
	applyChoice,
	advance,
	deal,
	pileCounts,
	playerTop,
	chooser,
} from "../engine.js";
import { aiChooseCategory, aiThinkTime } from "../ai.js";
import { cardDisplayName } from "../deck.js";
import { createRng } from "../rng.js";
import { renderCard, escapeHtml } from "./card.js";
import { wait, waitSkippable } from "./animate.js";
import { sound, setSoundEnabled, unlockAudio } from "./sound.js";
import {
	loadPrefs,
	savePrefs,
	loadRecord,
	recordOutcome,
	clearAllData,
	saveSession,
	loadSession,
	clearSession,
} from "./settings.js";

const CARD_FORM_URL =
	"https://docs.google.com/forms/d/e/1FAIpQLScH4HMLBXjTUAHpTphrYN6l-smrAkrzLolW4SjISgOBrZySqw/viewform?usp=header";

/**
 * @param {{ root: HTMLElement, live: HTMLElement, deck: object }} ctx
 */
export function createApp(ctx) {
	const { root, live, deck } = ctx;
	let prefs = loadPrefs();
	setSoundEnabled(prefs.sound);

	/** @type {any} */
	let state = null;
	let rng = null;
	let skipFn = null;
	let screen = "landing";
	let compact = typeof window !== "undefined" && window.innerHeight < 700;

	function syncMotion() {
		root.classList.toggle("it-reduce-motion", !!prefs.reduceMotion);
		const scale = prefs.reduceMotion ? 0 : prefs.quickMode ? 0.5 : 1;
		root.style.setProperty("--it-flight", scale === 0 ? "1ms" : `${Math.round(450 * scale)}ms`);
		root.style.setProperty("--it-flip", scale === 0 ? "1ms" : `${Math.round(700 * scale)}ms`);
		root.style.setProperty("--it-toss", scale === 0 ? "1ms" : `${Math.round(1400 * scale)}ms`);
	}
	syncMotion();

	function announce(msg) {
		live.textContent = msg;
	}

	function setSkip(fn) {
		skipFn = fn;
		const btn = root.querySelector("[data-action=skip]");
		if (btn) btn.hidden = !fn;
	}

	async function pause(ms) {
		const { promise, skip } = waitSkippable(ms, prefs);
		setSkip(() => skip());
		await promise;
		setSkip(null);
	}

	function persist() {
		if (state && !state.over && rng) {
			saveSession({
				state,
				seed: rng.seed,
				rngState: rng.getState(),
				prefs: { mode: prefs.mode, level: prefs.level },
			});
		} else {
			clearSession();
		}
	}

	function scrollCardsIntoView() {
		const table = root.querySelector(".it-table");
		if (!table) return;
		const prompt = root.querySelector(".it-round .it-prompt");
		const bar = root.querySelector(".it-nextbar:not([hidden])");
		const anchor = bar ? table : prompt || table;
		const water = document.querySelector(".water-bar")?.offsetHeight ?? 36;
		const offset = water + (bar ? bar.offsetHeight + 8 : 0);
		const top = anchor.getBoundingClientRect().top + window.scrollY - offset;
		window.scrollTo({
			top: Math.max(0, top),
			behavior: prefs.reduceMotion ? "auto" : "smooth",
		});
	}

	function mount(node, { scrollToCards = false } = {}) {
		root.replaceChildren(node);
		const focusable =
			root.querySelector("[data-autofocus]:not([hidden])") ||
			[...root.querySelectorAll("button, .it-primary")].find(
				(el) => !el.hidden && !el.closest(".it-bar") && !el.classList.contains("it-next-spacer"),
			);
		focusable?.focus?.({ preventScroll: true });
		if (scrollToCards) requestAnimationFrame(() => scrollCardsIntoView());
	}

	function shell(title, body, { showSkip = false, tools = true, back = false, help = true, settings = true } = {}) {
		const wrap = document.createElement("div");
		wrap.className = "it-shell";
		wrap.innerHTML = `
			<header class="it-bar">
				${title ? `<p class="it-bar-title">${escapeHtml(title)}</p>` : ""}
				<div class="it-bar-tools">
					${back ? `<button type="button" class="it-btn it-btn-ghost it-back" data-action="back"><span class="it-back-mark" aria-hidden="true">←</span>Back</button>` : ""}
					${showSkip ? `<button type="button" class="it-btn it-btn-ghost" data-action="skip" hidden>Skip</button>` : ""}
					${tools && help ? `<button type="button" class="it-btn it-btn-ghost" data-action="help" aria-label="Help">?</button>` : ""}
					${tools && settings ? `<button type="button" class="it-btn it-btn-ghost" data-action="settings" aria-label="Settings">Settings</button>` : ""}
				</div>
			</header>
			<div class="it-body"></div>
		`;
		wrap.querySelector(".it-body").append(body);
		if (!title && !showSkip && !tools && !back) wrap.querySelector(".it-bar").remove();
		wrap.addEventListener("click", (e) => {
			const t = e.target.closest("[data-action]");
			if (!t) return;
			const action = t.dataset.action;
			if (action === "skip") skipFn?.();
			if (action === "back") showLanding();
			if (action === "help") showHowToPlay();
			if (action === "settings") showSettings();
			if (action === "leave") confirmLeave();
		});
		return wrap;
	}

	function statusBarEl(st) {
		const c = pileCounts(st);
		const el = document.createElement("div");
		el.className = "it-status";
		const roundLabel =
			st.mode === MODE_ONE_AND_DONE
				? `Round ${Math.min(st.round, 9)} of 9`
				: `Round ${st.round}${st.round <= CLASSIC_ROUND_CAP ? ` of ${CLASSIC_ROUND_CAP}` : ""}`;
		const oneAndDone = st.mode === MODE_ONE_AND_DONE;
		const youMain = oneAndDone ? c.playerScore : c.playerHand;
		const themMain = oneAndDone ? c.computerScore : c.computerHand;
		const youSub = oneAndDone ? `${c.playerHand} still to play` : "cards in hand";
		const themSub = oneAndDone ? `${c.computerHand} still to play` : "cards in hand";
		const scoreCaption = oneAndDone ? "cards won" : "cards held";
		const toss =
			st.firstChooser === "player" ? "You go first" : "Ice Warrior goes first";
		el.innerHTML = `
			<div class="it-status-top">
				<p class="it-round-label">${roundLabel}</p>
				<p class="it-toss">${toss}</p>
			</div>
			<div class="it-scores">
				<div class="it-score it-score--you">
					<span>You</span>
					<b class="it-score-num">${youMain}</b>
					<span class="it-score-caption">${scoreCaption}</span>
					<span class="it-score-sub">${youSub}</span>
				</div>
				<div class="it-score it-score--them">
					<span>Ice Warrior</span>
					<b class="it-score-num">${themMain}</b>
					<span class="it-score-caption">${scoreCaption}</span>
					<span class="it-score-sub">${themSub}</span>
				</div>
				${c.middle ? `<div class="it-score it-score--middle"><span>In the middle</span><b class="it-score-num">${c.middle}</b></div>` : ""}
			</div>
		`;
		return el;
	}

	function makeTurnBar(text, { pulse = false } = {}) {
		const bar = document.createElement("div");
		bar.className = "it-nextbar";
		const banner = document.createElement("div");
		banner.className = "it-banner it-banner--plain";
		const prompt = document.createElement("p");
		prompt.className = pulse ? "it-prompt it-pulse" : "it-prompt";
		prompt.textContent = text;
		banner.append(prompt);
		const button = document.createElement("button");
		button.type = "button";
		button.className = "it-btn it-btn-pill it-primary it-next-spacer";
		button.tabIndex = -1;
		button.setAttribute("aria-hidden", "true");
		button.textContent = "Next round";
		bar.append(banner, button);
		return { bar, banner, prompt, button };
	}

	function seat(cardNode, you) {
		const wrap = document.createElement("div");
		wrap.className = you ? "it-seat it-seat--you" : "it-seat it-seat--them";
		const tag = document.createElement("p");
		tag.className = "it-seat-label";
		tag.textContent = you ? "Your card" : "Ice Warrior's card";
		wrap.append(tag, cardNode);
		return wrap;
	}

	function showLanding() {
		screen = "landing";
		const body = document.createElement("div");
		body.className = "it-landing";
		const rec = loadRecord();
		body.innerHTML = `
			<div class="it-hero-copy">
				<p class="it-kicker">The Ice Warriors card game</p>
				<h1 class="it-title">IceTrumps</h1>
				<p class="it-lede">Play against the computer with the real swimmer cards. Phone-friendly, no sign-up.</p>
				<div class="it-actions">
					<button type="button" class="it-btn it-btn-pill it-primary" data-autofocus data-go="setup">Play</button>
					<button type="button" class="it-btn it-btn-pill" data-go="gallery">Meet the cards</button>
					<button type="button" class="it-btn it-btn-pill" data-go="howto">How to play</button>
					<button type="button" class="it-btn it-btn-pill" data-go="settings">Settings</button>
				</div>
				<p class="it-consent">Cards are shown with each member's permission. <button type="button" class="it-link" data-go="takedown">Take my card down</button></p>
				<p class="it-record">Your record on this device: ${rec.wins} won · ${rec.losses} lost · ${rec.draws} even</p>
				<p class="it-actions">
					<a class="it-btn it-btn-pill" href="${CARD_FORM_URL}" target="_blank" rel="noopener noreferrer">Get your own card</a>
				</p>
			</div>
		`;

		const session = loadSession();
		if (session?.state && !session.state.over) {
			const resume = document.createElement("p");
			resume.className = "it-resume";
			resume.innerHTML = `<button type="button" class="it-btn it-btn-pill" data-go="resume">Carry on with your game?</button>`;
			body.querySelector(".it-actions").after(resume);
		}

		body.addEventListener("click", async (e) => {
			const t = e.target.closest("[data-go]");
			if (!t) return;
			await unlockAudio();
			const go = t.dataset.go;
			if (go === "setup") showSetup();
			else if (go === "gallery") showGallery();
			else if (go === "howto") showHowToPlay();
			else if (go === "settings") showSettings();
			else if (go === "takedown") showTakeDown();
			else if (go === "resume") resumeGame(session);
		});

		mount(shell("", body, { tools: false }));
		announce("IceTrumps. Play against the computer, or meet the cards.");
	}

	function showSetup() {
		screen = "setup";
		const body = document.createElement("div");
		body.className = "it-setup stack";
		body.innerHTML = `
			<h2 class="it-h2">Choose mode and opponent</h2>
			<p class="it-lede">A coin toss decides who picks the first category.</p>
			<fieldset class="it-choice-set">
				<legend>Mode</legend>
				<div class="it-choice-grid it-choice-grid--2">
					<label class="it-choice">
						<input type="radio" name="mode" value="one-and-done" ${prefs.mode !== MODE_CLASSIC ? "checked" : ""} />
						<span class="it-choice-name">One-and-done</span>
						<span class="it-choice-note">Default. Nine rounds, and each card is played once.</span>
					</label>
					<label class="it-choice">
						<input type="radio" name="mode" value="classic" ${prefs.mode === MODE_CLASSIC ? "checked" : ""} />
						<span class="it-choice-name">Classic</span>
						<span class="it-choice-note">Play until one player has every card. Stops at 40 rounds.</span>
					</label>
				</div>
			</fieldset>
			<fieldset class="it-choice-set">
				<legend>Difficulty</legend>
				<div class="it-choice-grid it-choice-grid--3">
					<label class="it-choice">
						<input type="radio" name="level" value="paddler" ${prefs.level === "paddler" ? "checked" : ""} />
						<span class="it-choice-name">Paddler</span>
						<span class="it-choice-note">Friendly. Sometimes a dull pick.</span>
					</label>
					<label class="it-choice">
						<input type="radio" name="level" value="swimmer" ${prefs.level === "swimmer" || !prefs.level ? "checked" : ""} />
						<span class="it-choice-name">Swimmer</span>
						<span class="it-choice-note">A fair fight for a casual game.</span>
					</label>
					<label class="it-choice">
						<input type="radio" name="level" value="ice-warrior" ${prefs.level === "ice-warrior" ? "checked" : ""} />
						<span class="it-choice-name">Ice Warrior</span>
						<span class="it-choice-note">Knows the deck and plays the best category.</span>
					</label>
				</div>
			</fieldset>
			<div class="it-toggles">
				<label class="it-toggle"><input type="checkbox" name="reduceMotion" ${prefs.reduceMotion ? "checked" : ""} /> Reduce motion</label>
				<label class="it-toggle"><input type="checkbox" name="sound" ${prefs.sound ? "checked" : ""} /> Sound</label>
			</div>
			<div class="it-actions">
				<button type="button" class="it-btn it-btn-pill it-primary" data-autofocus data-go="deal">Deal</button>
				<button type="button" class="it-btn it-btn-pill" data-go="back"><span class="it-back-mark" aria-hidden="true">←</span>Back</button>
				<button type="button" class="it-btn it-btn-pill" data-go="settings">Settings</button>
			</div>
		`;
		body.addEventListener("click", async (e) => {
			const t = e.target.closest("[data-go]");
			if (!t) return;
			if (t.dataset.go === "back") return showLanding();
			if (t.dataset.go === "settings") return showSettings();
			if (t.dataset.go === "deal") {
				const mode = body.querySelector('input[name="mode"]:checked')?.value || MODE_ONE_AND_DONE;
				const level = body.querySelector('input[name="level"]:checked')?.value || "swimmer";
				prefs = {
					...prefs,
					mode,
					level,
					reduceMotion: body.querySelector('input[name="reduceMotion"]').checked,
					sound: body.querySelector('input[name="sound"]').checked,
				};
				savePrefs(prefs);
				setSoundEnabled(prefs.sound);
				syncMotion();
				await unlockAudio();
				startDeal();
			}
		});
		mount(shell("", body, { tools: false }));
		announce("Choose One-and-done or Classic, then a difficulty, then Deal.");
	}

	function flyDealCard(stage, fromEl, toEl, index) {
		const card = document.createElement("img");
		card.className = "it-fly-card";
		card.src = deck.back;
		card.alt = "";
		const stageBox = stage.getBoundingClientRect();
		const from = fromEl.getBoundingClientRect();
		const to = toEl.getBoundingClientRect();
		const width = 72;
		card.style.left = `${from.left - stageBox.left + from.width / 2 - width / 2}px`;
		card.style.top = `${from.top - stageBox.top + 8}px`;
		stage.append(card);
		const dx = to.left + to.width / 2 - (from.left + from.width / 2);
		const dy = to.top + 16 - (from.top + 8);
		const tilt = index % 2 === 0 ? 7 : -7;
		requestAnimationFrame(() => {
			card.style.transform = `translate(${dx}px, ${dy}px) rotate(${tilt}deg)`;
			card.style.opacity = "0";
		});
		const remove = () => card.remove();
		card.addEventListener("transitionend", remove, { once: true });
		setTimeout(remove, prefs.quickMode ? 400 : 700);
	}

	async function startDeal(seed) {
		screen = "dealing";
		if (seed == null) {
			const fromQuery = Number(new URLSearchParams(location.search).get("seed"));
			seed = Number.isFinite(fromQuery) && fromQuery > 0 ? fromQuery >>> 0 : (Date.now() ^ ((Math.random() * 1e9) | 0)) >>> 0;
		}
		rng = createRng(seed);
		state = deal(deck, rng, { mode: prefs.mode, level: prefs.level });
		state.phase = "dealing";

		const body = document.createElement("div");
		body.className = "it-deal";
		body.innerHTML = `
			<p class="it-prompt" data-role="prompt">Dealing…</p>
			<div class="it-deal-stage">
				<div class="it-stack it-stack-player" data-count="0"><span>You</span></div>
				<div class="it-deck-centre"><img src="${deck.back}" alt="" width="120" height="194" /></div>
				<div class="it-stack it-stack-computer" data-count="0"><span>Ice Warrior</span></div>
			</div>
			<div class="it-cointoss" hidden>
				<div class="it-coin-spin" aria-hidden="true">
					<div class="it-coin-inner">
						<span class="it-coin-face it-coin-face--you">You</span>
						<span class="it-coin-face it-coin-face--them">Ice Warrior</span>
					</div>
				</div>
				<p class="it-cointoss-result"></p>
			</div>
		`;
		mount(shell("The deal", body, { showSkip: true }));

		const total = state.playerHand.length + state.computerHand.length;
		const playerStack = body.querySelector(".it-stack-player");
		const computerStack = body.querySelector(".it-stack-computer");
		const centre = body.querySelector(".it-deck-centre");
		const stage = body.querySelector(".it-deal-stage");
		let p = 0;
		let c = 0;
		let skipped = false;
		setSkip(() => {
			skipped = true;
		});

		for (let i = 0; i < total && !skipped; i++) {
			const toPlayer = i % 2 === 0;
			if (toPlayer) {
				p += 1;
				playerStack.dataset.count = String(p);
			} else {
				c += 1;
				computerStack.dataset.count = String(c);
			}
			if (!prefs.reduceMotion) flyDealCard(stage, centre, toPlayer ? playerStack : computerStack, i);
			sound.deal();
			const gap = waitSkippable(70, prefs);
			setSkip(() => {
				skipped = true;
				gap.skip();
			});
			await gap.promise;
		}
		if (skipped) stage.querySelectorAll(".it-fly-card").forEach((el) => el.remove());
		playerStack.dataset.count = String(state.playerHand.length);
		computerStack.dataset.count = String(state.computerHand.length);

		const youFirst = state.firstChooser === "player";
		const goesFirst = youFirst ? "You go first" : "Ice Warrior goes first";
		const toss = body.querySelector(".it-cointoss");
		toss.hidden = false;
		toss.classList.add(youFirst ? "is-you" : "is-them");
		toss.querySelector(".it-cointoss-result").textContent = goesFirst;
		const prompt = body.querySelector("[data-role=prompt]");
		if (prompt) prompt.textContent = "Coin toss";
		announce(goesFirst);
		await pause(2200);

		state.phase = "choosing";
		persist();
		await runRoundLoop();
	}

	async function resumeGame(session) {
		state = session.state;
		rng = createRng(session.seed || 1, session.rngState);
		prefs = { ...prefs, ...(session.prefs || {}) };
		savePrefs(prefs);
		setSoundEnabled(prefs.sound);
		syncMotion();
		if (state.phase === "dealing") state.phase = "choosing";
		if (state.phase === "compare" && state.lastResult) {
			await revealAndCompare();
			if (state.over) {
				persist();
				showGameOver();
				return;
			}
			state = advance(state);
			persist();
		}
		await runRoundLoop();
	}

	async function runRoundLoop() {
		while (state && !state.over) {
			if (state.phase !== "choosing") state.phase = "choosing";
			persist();
			if (chooser(state) === "player") {
				await playerChooseScreen();
			} else {
				await computerChooseScreen();
			}
			persist();
			if (state.over) break;
			await revealAndCompare();
			if (state.over) break;
			state = advance(state);
			persist();
		}
		persist();
		showGameOver();
	}

	function playerChooseScreen() {
		return new Promise((resolve) => {
			screen = "choosing-player";
			const card = playerTop(state);
			const body = document.createElement("div");
			body.className = "it-round";
			body.append(statusBarEl(state));
			body.append(makeTurnBar("Your turn. Pick a category on your card.").bar);

			const table = document.createElement("div");
			table.className = "it-table";
			const opp = renderCard({
				card: null,
				categories: deck.categories,
				backUrl: deck.back,
				face: "back",
				className: "it-card--small",
			});
			const mine = renderCard({
				card,
				categories: deck.categories,
				backUrl: deck.back,
				face: "front",
				interactive: true,
				compact,
				className: "it-card--hero",
				onChoose: (key) => {
					state = applyChoice(state, key);
					resolve();
				},
			});
			table.append(seat(mine, true), seat(opp, false));
			body.append(table);

			const leave = document.createElement("button");
			leave.type = "button";
			leave.className = "it-btn it-btn-ghost";
			leave.textContent = "Leave game";
			leave.addEventListener("click", () => confirmLeave());
			body.append(leave);

			mount(shell("Your round", body, { showSkip: false }), { scrollToCards: true });
			const categoryButtons = [...root.querySelectorAll("button.it-pick, button.it-stat")].filter((btn) => {
				const style = getComputedStyle(btn);
				return style.display !== "none" && style.visibility !== "hidden" && style.pointerEvents !== "none";
			});
			categoryButtons.forEach((btn, index) => {
				btn.addEventListener("keydown", (event) => {
					if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(event.key)) return;
					event.preventDefault();
					const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : -1;
					const next = categoryButtons[(index + step + categoryButtons.length) % categoryButtons.length];
					next.focus();
				});
			});
			announce(
				`Round ${state.round}. Your card is ${cardDisplayName(card)}. It is your choice.`,
			);
		});
	}

	async function computerChooseScreen() {
		screen = "choosing-computer";
		const card = playerTop(state);
		const body = document.createElement("div");
		body.className = "it-round";
		body.append(statusBarEl(state));
		const { bar: turnBar, prompt } = makeTurnBar("Ice Warrior's turn. They choose the category, not you.", { pulse: true });
		body.append(turnBar);

		const table = document.createElement("div");
		table.className = "it-table";
		const yours = renderCard({
			card,
			categories: deck.categories,
			backUrl: deck.back,
			compact,
			className: "it-card--hero",
		});
		table.append(
			seat(yours, true),
			seat(
				renderCard({
					card: null,
					categories: deck.categories,
					backUrl: deck.back,
					face: "back",
					className: "it-card--small",
				}),
				false,
			),
		);
		body.append(table);
		mount(shell("Ice Warrior's turn", body, { showSkip: true }), { scrollToCards: true });
		announce(`Round ${state.round}. Your card is ${cardDisplayName(card)}. Ice Warrior is choosing.`);

		const think = aiThinkTime(rng);
		await pause(think);

		const view = aiView(state);
		const key = aiChooseCategory(view, state.level, rng);
		const cat = deck.categories.find((c) => c.key === key);
		const lowest = cat.direction === "lower" ? ", lowest wins" : "";
		prompt.classList.remove("it-pulse");
		prompt.textContent = `Ice Warrior picks ${cat.label}${lowest} on their card.`;
		announce(prompt.textContent);

		const yourSeat = table.querySelector(".it-seat--you");
		yourSeat.replaceChildren(
			yourSeat.querySelector(".it-seat-label"),
			renderCard({
				card,
				categories: deck.categories,
				backUrl: deck.back,
				compact,
				selectedKey: key,
				className: "it-card--hero",
			}),
		);
		await pause(600);
		state = applyChoice(state, key);
	}

	async function revealAndCompare() {
		screen = "reveal";
		const result = state.lastResult;
		const body = document.createElement("div");
		body.className = "it-round";
		body.append(statusBarEl(state));

		const picker = state.chooser === "player" ? "You chose" : "Ice Warrior chose";
		const { bar: nextBar, banner, button: nextBtn } = makeTurnBar(`${picker} ${result.category.label}.`);

		const table = document.createElement("div");
		table.className = "it-table it-table--compare";

		const youWin = result.winner === "player";
		const theyWin = result.winner === "computer";
		const draw = result.winner === "tie";

		const oppCard = renderCard({
			card: result.computerCard,
			categories: deck.categories,
			backUrl: deck.back,
			highlightKey: result.categoryKey,
			highlightResult: theyWin ? "win" : draw ? "draw" : "lose",
			className: "it-card--compare",
		});
		const myCard = renderCard({
			card: result.playerCard,
			categories: deck.categories,
			backUrl: deck.back,
			highlightKey: result.categoryKey,
			highlightResult: youWin ? "win" : draw ? "draw" : "lose",
			className: "it-card--compare",
		});

		const oppWrap = document.createElement("div");
		oppWrap.className = "it-flipper";
		const inner = document.createElement("div");
		inner.className = "it-flip-inner";
		const back = renderCard({
			card: null,
			categories: deck.categories,
			backUrl: deck.back,
			face: "back",
			className: "it-card--compare it-flip-face it-flip-back",
		});
		oppCard.classList.add("it-flip-face", "it-flip-front");
		oppCard.setAttribute("inert", "");
		oppCard.setAttribute("aria-hidden", "true");
		inner.append(back, oppCard);
		oppWrap.append(inner);
		table.append(seat(myCard, true), seat(oppWrap, false));

		body.append(nextBar, table);

		mount(shell("Reveal", body, { showSkip: true }), { scrollToCards: true });
		sound.flip();
		requestAnimationFrame(() => inner.classList.add("is-flipped"));
		await pause(prefs.reduceMotion ? 150 : 700);
		oppCard.removeAttribute("inert");
		oppCard.removeAttribute("aria-hidden");

		let verdict = "Draw";
		if (youWin) verdict = "You win";
		else if (theyWin) verdict = "Ice Warrior wins";
		banner.classList.remove("it-banner--plain");
		banner.dataset.result = result.winner;
		banner.innerHTML = `<strong>${verdict}</strong><span>${escapeHtml(result.category.label)}: you ${result.playerValue} · Ice Warrior ${result.computerValue}</span>`;
		nextBtn.classList.remove("it-next-spacer");
		nextBtn.removeAttribute("aria-hidden");
		nextBtn.tabIndex = 0;
		nextBtn.focus({ preventScroll: true });
		requestAnimationFrame(() => scrollCardsIntoView());
		if (youWin) sound.win();
		else if (theyWin) sound.lose();
		else sound.draw();

		const counts = pileCounts(state);
		announce(
			`${verdict} the round. Score piles: you ${counts.playerScore}, Ice Warrior ${counts.computerScore}.`,
		);

		await new Promise((resolve) => {
			let settled = false;
			const done = () => {
				if (settled) return;
				settled = true;
				resolve();
			};
			nextBtn.addEventListener("click", done);
			if (prefs.autoAdvance) {
				pause(2500).then(done);
			}
		});

		// Collect message
		screen = "collect";
		banner.className = "it-banner it-banner--plain";
		delete banner.dataset.result;
		if (draw) {
			banner.textContent = "Draw. Cards stay in the middle for the next winner.";
		} else if (state.mode === MODE_ONE_AND_DONE) {
			banner.textContent = youWin ? "Cards go to your score pile." : "Cards go to Ice Warrior's score pile.";
		} else {
			banner.textContent = youWin ? "Cards go under your hand." : "Cards go under Ice Warrior's hand.";
		}
		await pause(450);
	}

	function showGameOver() {
		screen = "over";
		clearSession();
		if (state?.outcome) recordOutcome(state.level, state.outcome);
		const rec = loadRecord();
		const counts = pileCounts(state);
		const body = document.createElement("div");
		body.className = "it-over";

		let headline = "Honours even";
		if (state.outcome === "player") headline = "You win";
		else if (state.outcome === "computer") headline = "Ice Warrior wins";

		const oneAndDone = state.mode === MODE_ONE_AND_DONE;
		const youMain = oneAndDone ? counts.playerScore : counts.playerHand;
		const themMain = oneAndDone ? counts.computerScore : counts.computerHand;
		const scoreCaption = oneAndDone ? "cards won" : "cards held";
		const youWin = state.outcome === "player";
		const theyWin = state.outcome === "computer";
		let note = "";
		if (oneAndDone && counts.middle) {
			note = `${counts.middle} left in the middle.`;
		} else if (!oneAndDone && state.round > CLASSIC_ROUND_CAP) {
			note = `Time called at ${CLASSIC_ROUND_CAP} rounds.`;
		} else if (!oneAndDone) {
			note = `Finished in ${Math.min(state.round - 1, CLASSIC_ROUND_CAP)} rounds.`;
		}

		body.innerHTML = `
			<p class="it-kicker">Game over</p>
			<h2 class="it-h2">${escapeHtml(headline)}</h2>
			<div class="it-scores">
				<div class="it-score it-score--you${youWin ? " is-winner" : ""}">
					<span>You</span>
					<b class="it-score-num">${youMain}</b>
					<span class="it-score-caption">${scoreCaption}</span>
				</div>
				<div class="it-score it-score--them${theyWin ? " is-winner" : ""}">
					<span>Ice Warrior</span>
					<b class="it-score-num">${themMain}</b>
					<span class="it-score-caption">${scoreCaption}</span>
				</div>
			</div>
			${note ? `<p class="it-over-note">${escapeHtml(note)}</p>` : ""}
			<p class="it-record">On this device: ${rec.wins} won · ${rec.losses} lost · ${rec.draws} even</p>
			<div class="it-actions">
				<button type="button" class="it-btn it-btn-pill it-primary" data-autofocus data-go="again">Play again</button>
				<button type="button" class="it-btn it-btn-pill" data-go="gallery">Meet the cards</button>
				<button type="button" class="it-btn it-btn-pill" data-go="home">Home</button>
			</div>
		`;
		body.addEventListener("click", (e) => {
			const t = e.target.closest("[data-go]");
			if (!t) return;
			if (t.dataset.go === "again") showSetup();
			else if (t.dataset.go === "gallery") showGallery();
			else showLanding();
		});
		mount(shell("", body, { tools: false }));
		sound.over();
		announce(`${headline}. ${scoreCaption}: you ${youMain}, Ice Warrior ${themMain}.`);
	}

	function showHowToPlay() {
		const body = document.createElement("div");
		body.className = "it-prose";
		body.innerHTML = `
			<h2 class="it-h2">How to play</h2>
			<p><strong>One-and-done</strong> is the default online mode: 9 rounds, each card played once, won cards go to a score pile.</p>
			<p><strong>Classic</strong> is the original game: the winner puts both cards under their hand and play continues until one player holds every card, or until a 40-round cap.</p>
			<ol>
				<li>Cards are dealt evenly. You only see your top card.</li>
				<li>The chooser picks a category. Higher wins, except <strong>Coldest swim</strong>, <strong>Post-swim shiver</strong> and <strong>Faffing</strong> where <strong>lowest wins</strong>.</li>
				<li>Ties go to a middle pile; the same player chooses again. The next winner takes the middle too.</li>
			</ol>
			<p>Post-swim shiver and Faffing are self-scored and playful, not measured.</p>
			<button type="button" class="it-rules-open" aria-label="Enlarge the rules card">
				<img src="${deck.rulesCard}" alt="" class="it-rules-img" width="366" height="590" />
			</button>
		`;
		body.querySelector(".it-rules-open").addEventListener("click", () => {
			openImageLightbox(deck.rulesCard, "IceTrumps rules card");
		});
		mount(shell("", body, { back: true, help: false }));
		announce("How to play IceTrumps. One-and-done is the default. Coldest swim, Post-swim shiver and Faffing are lowest wins.");
	}

	function showGallery() {
		const body = document.createElement("div");
		body.className = "it-gallery";
		body.innerHTML = `
			<h2 class="it-h2">Meet the cards</h2>
			<div class="it-gallery-lead">
				<p class="it-lede">Tap a card to enlarge.</p>
				<p class="it-actions"><a class="it-btn it-btn-pill" href="${CARD_FORM_URL}" target="_blank" rel="noopener noreferrer">Get your own card</a></p>
			</div>
		`;
		const grid = document.createElement("div");
		grid.className = "it-gallery-grid";
		for (const card of deck.cards) {
			const btn = document.createElement("button");
			btn.type = "button";
			btn.className = "it-gallery-item";
			btn.setAttribute("aria-label", card.alt || cardDisplayName(card));
			btn.innerHTML = `<img src="${card.image}" alt="" loading="lazy" width="180" height="290" />`;
			btn.addEventListener("click", () => openImageLightbox(card.image, card.alt || cardDisplayName(card)));
			grid.append(btn);
		}
		body.append(grid);
		mount(shell("", body, { back: true }));
		announce(`Meet the cards. ${deck.cards.length} cards in the ${deck.season} deck.`);
	}

	function openImageLightbox(src, label) {
		const overlay = document.createElement("div");
		overlay.className = "it-lightbox";
		overlay.setAttribute("role", "dialog");
		overlay.setAttribute("aria-modal", "true");
		overlay.setAttribute("aria-label", label);
		const img = document.createElement("img");
		img.className = "it-lightbox-img";
		img.src = src;
		img.alt = label;
		const close = document.createElement("button");
		close.type = "button";
		close.className = "it-btn it-btn-pill it-primary";
		close.textContent = "Close";
		overlay.append(img, close);
		const onKey = (e) => {
			if (e.key === "Escape") cleanup();
		};
		const cleanup = () => {
			overlay.remove();
			document.removeEventListener("keydown", onKey);
		};
		close.addEventListener("click", cleanup);
		overlay.addEventListener("click", (e) => {
			if (e.target === overlay) cleanup();
		});
		document.addEventListener("keydown", onKey);
		root.append(overlay);
		close.focus();
	}

	function showTakeDown() {
		const body = document.createElement("div");
		body.className = "it-prose";
		body.innerHTML = `
			<h2 class="it-h2">Take my card down</h2>
			<p>If you want your card removed from the website game, email <a href="mailto:hello@icewarriors.org.uk">hello@icewarriors.org.uk</a>. No reason needed. We aim to respond within a few days.</p>
			<p>Removing a card from the live site is quick. Copies may still exist in public git history or screenshots others have taken.</p>
		`;
		mount(shell("", body, { back: true }));
	}

	function showSettings() {
		const body = document.createElement("div");
		body.className = "it-setup";
		body.innerHTML = `
			<h2 class="it-h2">Settings</h2>
			<label class="it-check"><input type="checkbox" name="sound" ${prefs.sound ? "checked" : ""} /> Sound</label>
			<label class="it-check"><input type="checkbox" name="reduceMotion" ${prefs.reduceMotion ? "checked" : ""} /> Reduce motion</label>
			<label class="it-check"><input type="checkbox" name="quickMode" ${prefs.quickMode ? "checked" : ""} /> Quick mode (shorter animations)</label>
			<label class="it-check"><input type="checkbox" name="autoAdvance" ${prefs.autoAdvance ? "checked" : ""} /> Auto-advance after compare</label>
			<div class="it-actions">
				<button type="button" class="it-btn it-btn-pill it-primary" data-autofocus data-go="save">Save</button>
				<button type="button" class="it-btn it-btn-pill" data-go="clear">Clear my data</button>
			</div>
		`;
		body.addEventListener("click", async (e) => {
			const t = e.target.closest("[data-go]");
			if (!t) return;
			if (t.dataset.go === "clear") {
				clearAllData();
				prefs = loadPrefs();
				setSoundEnabled(false);
				syncMotion();
				announce("Cleared IceTrumps data on this device.");
				showLanding();
				return;
			}
			if (t.dataset.go === "save") {
				prefs = {
					...prefs,
					sound: body.querySelector('input[name="sound"]').checked,
					reduceMotion: body.querySelector('input[name="reduceMotion"]').checked,
					quickMode: body.querySelector('input[name="quickMode"]').checked,
					autoAdvance: body.querySelector('input[name="autoAdvance"]').checked,
				};
				savePrefs(prefs);
				setSoundEnabled(prefs.sound);
				syncMotion();
				if (prefs.sound) await unlockAudio();
			}
			showLanding();
		});
		mount(shell("", body, { back: true, settings: false }));
	}

	function confirmLeave() {
		if (!state || state.over) {
			showLanding();
			return;
		}
		const ok = window.confirm("Leave this game?");
		if (ok) {
			clearSession();
			state = null;
			showLanding();
		}
	}

	function onResize() {
		compact = window.innerHeight < 700;
	}

	window.addEventListener("resize", onResize);

	return {
		start() {
			showLanding();
		},
	};
}
