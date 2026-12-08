/**
 * Playable card: the printed PNG, with transparent hit areas over each stat.
 * Positions are percentages of the 732×1181 print.
 */

import { cardDisplayName } from "../deck.js";

const HITS = {
	coldest_swim: { top: 57.92, left: 4.92, width: 90.16, height: 3.98 },
	longest_swim: { top: 61.98, left: 4.92, width: 90.16, height: 3.98 },
	swims_season: { top: 66.05, left: 4.92, width: 90.16, height: 3.98 },
	events: { top: 70.11, left: 4.92, width: 90.16, height: 3.98 },
	volunteer: { top: 74.17, left: 4.92, width: 90.16, height: 3.98 },
	never_too_cold: { top: 78.24, left: 4.92, width: 90.16, height: 3.98 },
	shiver: { top: 83.15, left: 4.92, width: 44.13, height: 7.28 },
	faff: { top: 83.15, left: 50.96, width: 43.99, height: 7.28 },
};

/**
 * @param {object} opts
 * @param {object|null} opts.card
 * @param {object[]} opts.categories
 * @param {string} opts.backUrl
 * @param {"front"|"back"} [opts.face]
 * @param {boolean} [opts.interactive]
 * @param {string|null} [opts.selectedKey]
 * @param {string|null} [opts.highlightKey]
 * @param {"win"|"lose"|"draw"|null} [opts.highlightResult]
 * @param {boolean} [opts.compact]
 * @param {string} [opts.className]
 * @param {(key: string) => void} [opts.onChoose]
 */
export function renderCard(opts) {
	const {
		card,
		categories,
		backUrl,
		face = "front",
		interactive = false,
		selectedKey = null,
		highlightKey = null,
		highlightResult = null,
		className = "",
		onChoose,
	} = opts;

	const el = document.createElement("article");
	el.className = `it-card ${className}`.trim();
	el.dataset.face = face;

	if (face === "back" || !card) {
		el.classList.add("it-card--back");
		el.setAttribute("aria-hidden", "true");
		el.innerHTML = `<div class="it-card-back"><img src="${backUrl}" alt="" width="732" height="1181" decoding="async" /></div>`;
		return el;
	}

	el.classList.add("it-card--print");
	const name = cardDisplayName(card);
	const num = String(card.no).padStart(2, "0");
	const label = card.alt || `Card ${num}, ${name}`;
	el.setAttribute("aria-label", label);

	const img = document.createElement("img");
	img.className = "it-card-print";
	img.src = card.image;
	img.alt = label;
	img.width = 732;
	img.height = 1181;
	img.decoding = "async";
	el.append(img);

	const phone = window.matchMedia("(max-width: 700px)").matches;
	for (const cat of categories) {
		const box = HITS[cat.key];
		if (!box) continue;
		const value = card.display[cat.key] ?? "–";
		const lowest = cat.direction === "lower";
		const isHighlight = highlightKey === cat.key;
		const isSelected = selectedKey === cat.key;
		const hit = document.createElement(interactive ? "button" : "div");
		if (interactive) hit.type = "button";
		hit.className = [
			"it-stat",
			"it-hit",
			isSelected ? "is-selected" : "",
			isHighlight && highlightResult === "win" ? "is-win" : "",
			isHighlight && highlightResult === "lose" ? "is-lose" : "",
			isHighlight && highlightResult === "draw" ? "is-draw" : "",
		]
			.filter(Boolean)
			.join(" ");
		hit.dataset.category = cat.key;
		hit.style.top = `${box.top}%`;
		hit.style.left = `${box.left}%`;
		hit.style.width = `${box.width}%`;
		hit.style.height = `${box.height}%`;
		const spoken = `${cat.label}, ${value}${cat.unit ? ` ${cat.unit}` : ""}${lowest ? ", lowest wins" : ""}`;
		if (interactive) {
			hit.setAttribute("aria-label", spoken);
			if (phone) {
				hit.tabIndex = -1;
				hit.setAttribute("aria-hidden", "true");
			}
			hit.addEventListener("click", () => onChoose?.(cat.key));
		} else if (isHighlight || isSelected) {
			hit.setAttribute("aria-hidden", "true");
		} else {
			hit.hidden = true;
		}
		el.append(hit);
	}

	if (!interactive) return el;

	const stack = document.createElement("div");
	stack.className = "it-card-stack";
	const picks = document.createElement("div");
	picks.className = "it-picks";
	picks.setAttribute("role", "group");
	picks.setAttribute("aria-label", "Choose a category");
	for (const cat of categories) {
		const value = card.display[cat.key] ?? "–";
		const lowest = cat.direction === "lower";
		const btn = document.createElement("button");
		btn.type = "button";
		btn.className = "it-pick";
		btn.dataset.category = cat.key;
		const unit = !cat.unit ? "" : cat.unit.startsWith("/") ? cat.unit : ` ${cat.unit}`;
		btn.setAttribute(
			"aria-label",
			`${cat.label}, ${value}${unit}${lowest ? ", lowest wins" : ""}`,
		);
		btn.innerHTML = `<span class="it-pick-name">${escapeHtml(cat.label)}${lowest ? '<span class="it-pick-note">Lowest wins</span>' : ""}</span><span class="it-pick-value">${escapeHtml(String(value))}${escapeHtml(unit)}</span>`;
		btn.addEventListener("click", () => onChoose?.(cat.key));
		picks.append(btn);
	}
	stack.append(picks, el);
	return stack;
}

export function escapeHtml(s) {
	return String(s)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;");
}
