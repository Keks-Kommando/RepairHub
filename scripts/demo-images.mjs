// Draws the demo data's pictures (#61): simple flat illustrations, no downloads. Writes WebP files
// to static/demo/, which are committed. Needs rsvg-convert and libvips (`vips`) on the PATH.
// Usage: node scripts/demo-images.mjs
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const OUT = 'static/demo';
const W = 800;
const H = 600;

// Backgrounds: a wall and a table top, like a quick phone photo on a desk or workbench.
const scenes = {
	desk: ['#e8e2d6', '#c9b79c', '#b39d7e'],
	bench: ['#d9dde0', '#8d7356', '#76604a'],
	cloth: ['#e9edf2', '#b8c4d2', '#a2b0c0'],
	tiles: ['#eef0ec', '#c4cbc4', '#aeb6ae'],
	floor: ['#ece6dc', '#a88f72', '#927a5f'],
	night: ['#2f3a45', '#56606b', '#474f59']
};

function frame(scene, body, view = `0 0 ${W} ${H}`) {
	const [wall, top, edge] = scenes[scene];
	return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="${view}">
<defs>
<linearGradient id="wall" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${wall}"/><stop offset="1" stop-color="${shade(wall, -12)}"/></linearGradient>
<linearGradient id="top" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${top}"/><stop offset="1" stop-color="${edge}"/></linearGradient>
<radialGradient id="light" cx="0.35" cy="0.25" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="1" stop-color="#000" stop-opacity="0.18"/></radialGradient>
<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#wall)"/>
<rect y="230" width="${W}" height="${H - 230}" fill="url(#top)"/>
${grain(top)}
${body}
<rect width="${W}" height="${H}" fill="url(#light)"/>
</svg>`;
}

/** Darkens (negative) or lightens a hex colour by `amount` per channel. */
function shade(hex, amount) {
	const n = parseInt(hex.slice(1), 16);
	const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.max(0, Math.min(255, v + amount)));
	return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** A few fine lines on the table top (wood grain / fabric), deterministic. */
function grain(color) {
	let out = '';
	for (let i = 0; i < 9; i++) {
		const y = 250 + i * 39 + (i % 3) * 7;
		out += `<path d="M0 ${y} C 200 ${y - 8}, 520 ${y + 10}, 800 ${y - 4}" stroke="${shade(color, -14)}" stroke-width="2" fill="none" opacity="0.45"/>`;
	}
	return out;
}

const shadow = (cx, cy, rx, ry) =>
	`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="#000" opacity="0.28" filter="url(#soft)"/>`;

// ---------------------------------------------------------------------------
// Motifs, each drawn into the 800 × 600 frame.

const motifs = {
	phone: ({ crack = true } = {}) => `
${shadow(400, 470, 150, 26)}
<g transform="rotate(-8 400 330)">
<rect x="290" y="110" width="220" height="400" rx="34" fill="#1d2127"/>
<rect x="302" y="122" width="196" height="376" rx="26" fill="#2b4c6f"/>
<rect x="302" y="122" width="196" height="376" rx="26" fill="url(#light)"/>
<rect x="370" y="132" width="60" height="14" rx="7" fill="#111"/>
${
	crack
		? `<g stroke="#e9f1f8" stroke-width="2.4" fill="none" opacity="0.9" stroke-linecap="round">
<path d="M330 160 l40 38 l-14 44 l46 30 l-8 52"/><path d="M370 198 l58 -20 l40 22"/><path d="M356 242 l-40 22"/>
<path d="M402 272 l60 6 l26 40"/><path d="M394 324 l-50 40 l-20 62"/><path d="M402 272 l20 -46"/></g>`
		: `<g fill="#fff" opacity="0.85"><rect x="326" y="170" width="148" height="18" rx="9"/><rect x="326" y="206" width="104" height="12" rx="6" opacity="0.6"/>
<rect x="326" y="250" width="66" height="66" rx="16" fill="#7fb3e0"/><rect x="408" y="250" width="66" height="66" rx="16" fill="#9bd1a4"/>
<rect x="326" y="332" width="66" height="66" rx="16" fill="#f2c46d"/><rect x="408" y="332" width="66" height="66" rx="16" fill="#e8908a"/></g>`
}
</g>`,

	tablet: () => `
${shadow(400, 480, 230, 26)}
<g transform="rotate(4 400 330)">
<rect x="200" y="150" width="400" height="300" rx="26" fill="#cfd3d8"/>
<rect x="214" y="164" width="372" height="272" rx="14" fill="#151a20"/>
<rect x="214" y="164" width="372" height="272" rx="14" fill="url(#light)"/>
<rect x="596" y="285" width="8" height="30" rx="3" fill="#9aa0a8"/>
</g>
<g transform="translate(560 420) rotate(-20)">
<rect width="160" height="18" rx="9" fill="#f4f4f4"/><rect x="150" y="3" width="40" height="12" rx="3" fill="#bfc4c9"/>
</g>`,

	laptop: () => `
${shadow(400, 500, 270, 26)}
<path d="M170 470 L630 470 L690 510 L110 510 Z" fill="#a9aeb5"/>
<path d="M170 470 L630 470 L640 478 L160 478 Z" fill="#c9cdd2"/>
<g fill="#80868e"><rect x="200" y="482" width="400" height="6" rx="3"/><rect x="220" y="494" width="360" height="6" rx="3"/></g>
<rect x="190" y="160" width="420" height="310" rx="16" fill="#3a3f46"/>
<rect x="204" y="174" width="392" height="282" rx="6" fill="#1b2633"/>
<g fill="#7fb3e0" opacity="0.75"><rect x="226" y="198" width="180" height="14" rx="7"/><rect x="226" y="228" width="300" height="10" rx="5" opacity="0.6"/><rect x="226" y="250" width="260" height="10" rx="5" opacity="0.6"/></g>
<g fill="none" stroke="#f0a35e" stroke-width="5" stroke-linecap="round" opacity="0.9">
<path d="M650 330 q16 -18 0 -36 q-16 -18 0 -36"/><path d="M676 342 q16 -18 0 -36 q-16 -18 0 -36"/></g>`,

	bike: () => `
${shadow(400, 520, 300, 22)}
<g fill="none" stroke="#2a2f36" stroke-width="16"><circle cx="230" cy="400" r="120"/><circle cx="580" cy="400" r="120"/></g>
<g fill="none" stroke="#7c848d" stroke-width="2.5">${spokes(230, 400, 112)}${spokes(580, 400, 112)}</g>
<g stroke="#c0392b" stroke-width="16" stroke-linecap="round" fill="none">
<path d="M230 400 L360 260 L520 260 L580 400"/><path d="M360 260 L420 400 L230 400"/><path d="M420 400 L520 260"/><path d="M520 260 L540 200"/><path d="M345 230 L360 260"/></g>
<path d="M310 222 h70" stroke="#2a2f36" stroke-width="18" stroke-linecap="round"/>
<path d="M520 200 h50 q20 0 20 20" stroke="#2a2f36" stroke-width="10" stroke-linecap="round" fill="none"/>
<circle cx="420" cy="400" r="26" fill="#9aa0a8"/><circle cx="420" cy="400" r="10" fill="#555"/>
<circle cx="230" cy="400" r="12" fill="#999"/><circle cx="580" cy="400" r="12" fill="#999"/>`,

	ebike: () => `
${motifs.bike()}
<rect x="372" y="300" width="120" height="44" rx="12" transform="rotate(-38 432 322)" fill="#2b2f35"/>
<rect x="386" y="306" width="20" height="10" rx="3" transform="rotate(-38 432 322)" fill="#59d38a"/>
<rect x="540" y="176" width="44" height="28" rx="6" fill="#111"/><rect x="546" y="182" width="32" height="16" rx="3" fill="#e05a4f"/>`,

	coffee: () => `
${shadow(400, 520, 210, 24)}
<rect x="250" y="120" width="300" height="390" rx="28" fill="#2f3237"/>
<rect x="250" y="120" width="300" height="120" rx="28" fill="#3d4148"/>
<rect x="290" y="150" width="130" height="60" rx="10" fill="#0f1720"/><rect x="300" y="166" width="80" height="10" rx="5" fill="#7fd3ff"/>
<circle cx="470" cy="180" r="22" fill="#8a9099"/><circle cx="470" cy="180" r="12" fill="#5a6068"/>
<rect x="340" y="270" width="120" height="40" rx="8" fill="#9aa0a8"/><rect x="380" y="310" width="40" height="22" fill="#6b7179"/>
<rect x="270" y="440" width="260" height="40" rx="6" fill="#55595f"/>
<path d="M360 380 h80 v48 q0 18 -18 18 h-44 q-18 0 -18 -18 Z" fill="#f4efe7"/><path d="M440 392 q22 0 22 18 q0 18 -22 18" stroke="#f4efe7" stroke-width="8" fill="none"/>
<g fill="#5aa9e6"><circle cx="470" cy="452" r="7"/><circle cx="492" cy="462" r="5"/><circle cx="455" cy="468" r="4"/></g>`,

	jacket: () => `
<path d="M210 600 L250 300 Q300 250 360 240 L400 270 L440 240 Q500 250 550 300 L590 600 Z" fill="#2c5f8a"/>
<path d="M250 300 L170 560 L230 580 L290 380 Z" fill="#26527a"/><path d="M550 300 L630 560 L570 580 L510 380 Z" fill="#26527a"/>
<path d="M360 240 L400 300 L440 240 L420 220 L380 220 Z" fill="#1d3f60"/>
<rect x="394" y="290" width="12" height="310" fill="#c9ced4"/>
<g fill="#8f979f">${Array.from({ length: 20 }, (_, i) => `<rect x="${i % 2 ? 404 : 388}" y="${296 + i * 15}" width="8" height="7" rx="1"/>`).join('')}</g>
<g transform="rotate(25 470 430)"><rect x="455" y="400" width="28" height="44" rx="6" fill="#aab1b8"/><rect x="462" y="440" width="14" height="30" rx="5" fill="#7d858d"/></g>
<rect x="290" y="420" width="70" height="8" rx="4" fill="#1d3f60"/><rect x="440" y="420" width="70" height="8" rx="4" fill="#1d3f60"/>`,

	jeans: () => `
${shadow(400, 560, 220, 20)}
<path d="M270 120 L530 120 L560 560 L430 560 L400 260 L370 560 L240 560 Z" fill="#3e5f8f"/>
<rect x="270" y="120" width="260" height="34" fill="#34527d"/>
<g fill="none" stroke="#d9a441" stroke-width="3" stroke-dasharray="8 6"><path d="M270 154 H530"/><path d="M300 154 q0 60 60 70"/><path d="M500 154 q0 60 -60 70"/></g>
<path d="M290 380 q20 -12 40 0 q-6 14 -18 18 q-14 -2 -22 -18 Z" fill="#e8e2d6"/>
<g stroke="#bfd0e6" stroke-width="2.5">${Array.from({ length: 6 }, (_, i) => `<path d="M${294 + i * 6} 376 l6 22"/>`).join('')}</g>`,

	boots: () => `
${shadow(300, 520, 150, 20)}${shadow(530, 520, 150, 20)}
${boot(180, 0)}${boot(410, 1)}`,

	chair: () => `
${shadow(400, 540, 220, 22)}
<g fill="#9a6a3f" stroke="#6f4a2a" stroke-width="4">
<rect x="290" y="90" width="22" height="300" rx="6"/><rect x="488" y="90" width="22" height="300" rx="6"/>
<rect x="296" y="120" width="208" height="26" rx="8"/><rect x="296" y="180" width="208" height="20" rx="8"/>
<path d="M270 360 L530 360 L540 392 L260 392 Z"/>
<rect x="276" y="392" width="22" height="150" rx="6"/><rect x="502" y="392" width="22" height="150" rx="6"/>
<rect x="318" y="392" width="18" height="120" rx="6" transform="rotate(9 327 392)"/><rect x="464" y="392" width="18" height="120" rx="6"/>
</g>
<g stroke="#3b2717" stroke-width="3" fill="none"><path d="M330 400 l8 10 l-6 8 l10 12"/></g>`,

	dresser: () => `
${shadow(400, 545, 250, 20)}
<rect x="190" y="150" width="420" height="380" rx="8" fill="#a8774a" stroke="#6f4a2a" stroke-width="5"/>
<g fill="#b98656" stroke="#6f4a2a" stroke-width="4"><rect x="215" y="175" width="370" height="100" rx="6"/><rect x="215" y="290" width="370" height="100" rx="6"/><rect x="230" y="415" width="370" height="100" rx="6" transform="rotate(3 415 465)"/></g>
<g fill="#d8c08a"><circle cx="400" cy="225" r="10"/><circle cx="400" cy="340" r="10"/><circle cx="415" cy="465" r="10"/></g>`,

	guitar: () => `
${shadow(400, 530, 260, 20)}
<g transform="rotate(-28 400 330)">
<rect x="390" y="40" width="40" height="300" rx="6" fill="#5a3a22"/>
<rect x="384" y="18" width="52" height="60" rx="10" fill="#3b2717"/>
<path d="M410 300 C 300 290, 280 380, 330 420 C 260 470, 300 600, 410 590 C 520 600, 560 470, 490 420 C 540 380, 520 290, 410 300 Z" fill="#d79b52" stroke="#8a5a2b" stroke-width="5"/>
<circle cx="410" cy="420" r="34" fill="#3b2717"/>
<rect x="370" y="500" width="80" height="16" rx="4" fill="#3b2717" transform="rotate(-6 410 508)"/>
<g stroke="#eee" stroke-width="1.6">${Array.from({ length: 6 }, (_, i) => `<path d="M${398 + i * 5} 30 L${398 + i * 5} 504"/>`).join('')}</g>
</g>`,

	turntable: () => `
${shadow(400, 500, 280, 24)}
<rect x="150" y="230" width="500" height="260" rx="18" fill="#4a3426"/>
<rect x="150" y="230" width="500" height="240" rx="18" fill="#6b4a33"/>
<circle cx="340" cy="350" r="105" fill="#15171a"/>
<g fill="none" stroke="#2a2d31" stroke-width="2">${[90, 78, 66, 54].map((r) => `<circle cx="340" cy="350" r="${r}"/>`).join('')}</g>
<circle cx="340" cy="350" r="32" fill="#c0392b"/><circle cx="340" cy="350" r="5" fill="#ddd"/>
<circle cx="560" cy="280" r="22" fill="#9aa0a8"/>
<path d="M560 280 L540 420 L470 440" stroke="#c9cdd2" stroke-width="9" fill="none" stroke-linecap="round"/>
<rect x="452" y="430" width="30" height="18" rx="3" fill="#333"/>
<circle cx="600" cy="440" r="12" fill="#c9cdd2"/>`,

	headphones: () => `
${shadow(400, 500, 210, 22)}
<path d="M250 380 C 250 170, 550 170, 550 380" stroke="#2a2f36" stroke-width="30" fill="none" stroke-linecap="round"/>
<rect x="200" y="340" width="110" height="150" rx="40" fill="#3a4048"/><rect x="490" y="340" width="110" height="150" rx="40" fill="#3a4048"/>
<rect x="222" y="362" width="66" height="106" rx="28" fill="#5c646e"/><rect x="512" y="362" width="66" height="106" rx="28" fill="#5c646e"/>`,

	controller: () => `
${shadow(400, 470, 220, 22)}
<path d="M230 250 Q400 210 570 250 Q650 270 660 380 Q665 460 600 470 Q560 470 530 420 L270 420 Q240 470 200 470 Q135 460 140 380 Q150 270 230 250 Z" fill="#f2f3f5" stroke="#c9cdd2" stroke-width="4"/>
<circle cx="320" cy="370" r="36" fill="#2a2f36"/><circle cx="480" cy="370" r="36" fill="#2a2f36"/>
<circle cx="312" cy="362" r="22" fill="#4a5058"/><circle cx="480" cy="370" r="22" fill="#4a5058"/>
<g fill="#9aa0a8"><rect x="225" y="290" width="16" height="48" rx="4"/><rect x="209" y="306" width="48" height="16" rx="4"/></g>
<g><circle cx="575" cy="290" r="11" fill="#6aa9e8"/><circle cx="600" cy="314" r="11" fill="#e8908a"/><circle cx="550" cy="314" r="11" fill="#c39be8"/><circle cx="575" cy="338" r="11" fill="#7fcf9a"/></g>`,

	camera: () => `
${shadow(400, 480, 210, 22)}
<rect x="230" y="230" width="340" height="220" rx="24" fill="#26292e"/>
<rect x="250" y="210" width="80" height="30" rx="8" fill="#3a3f46"/>
<circle cx="400" cy="345" r="86" fill="#3a3f46"/><circle cx="400" cy="345" r="64" fill="#15171a"/>
<circle cx="400" cy="345" r="40" fill="#22354a"/><circle cx="386" cy="331" r="12" fill="#7fb3e0" opacity="0.7"/>
<rect x="500" y="250" width="44" height="22" rx="5" fill="#8a9099"/>`,

	washer: () => `
${shadow(400, 560, 220, 18)}
<rect x="230" y="110" width="340" height="440" rx="18" fill="#f4f5f7" stroke="#c9cdd2" stroke-width="4"/>
<rect x="230" y="110" width="340" height="80" rx="18" fill="#e6e8eb"/>
<rect x="260" y="135" width="90" height="30" rx="6" fill="#cfd3d8"/><circle cx="500" cy="150" r="22" fill="#cfd3d8"/><circle cx="500" cy="150" r="10" fill="#9aa0a8"/>
<circle cx="400" cy="360" r="125" fill="#bfc4c9"/><circle cx="400" cy="360" r="100" fill="#5d7f9e"/>
<path d="M310 390 Q400 330 490 390 L490 420 Q400 470 310 420 Z" fill="#7aa3c6" opacity="0.9"/>
<circle cx="370" cy="320" r="18" fill="#fff" opacity="0.35"/>`,

	vacuum: () => `
${shadow(400, 540, 200, 18)}
<g transform="rotate(-18 400 330)">
<rect x="388" y="90" width="24" height="330" rx="10" fill="#8a9099"/>
<path d="M360 60 h80 v70 h-80 Z" fill="#7a3db8"/><rect x="420" y="96" width="70" height="40" rx="10" fill="#2a2f36"/>
<rect x="330" y="140" width="80" height="140" rx="30" fill="#b89ad6" opacity="0.9"/>
<rect x="300" y="420" width="200" height="54" rx="14" fill="#2a2f36"/><rect x="310" y="462" width="180" height="10" rx="5" fill="#7a3db8"/>
</g>`,

	watch: () => `
${shadow(400, 470, 140, 18)}
<rect x="350" y="80" width="100" height="440" rx="20" fill="#7b4a2a"/>
<g stroke="#5a341c" stroke-width="3">${[130, 170, 430, 470].map((y) => `<path d="M360 ${y} h80"/>`).join('')}</g>
<circle cx="400" cy="300" r="118" fill="#c9cdd2"/><circle cx="400" cy="300" r="100" fill="#f7f5ef"/>
<g stroke="#2a2f36" stroke-width="4">${Array.from({ length: 12 }, (_, i) => {
		const a = (i * Math.PI) / 6;
		return `<path d="M${400 + Math.sin(a) * 82} ${300 - Math.cos(a) * 82} L${400 + Math.sin(a) * 92} ${300 - Math.cos(a) * 92}"/>`;
	}).join('')}</g>
<path d="M400 300 L400 236" stroke="#2a2f36" stroke-width="6" stroke-linecap="round"/><path d="M400 300 L446 322" stroke="#2a2f36" stroke-width="5" stroke-linecap="round"/>
<g stroke="#fff" stroke-width="2" opacity="0.8"><path d="M330 250 l60 22"/><path d="M350 230 l26 60"/></g>
<rect x="514" y="290" width="18" height="22" rx="4" fill="#a9aeb5"/>`,

	backpack: () => `
${shadow(400, 545, 200, 20)}
<path d="M290 200 Q290 120 400 120 Q510 120 510 200 L520 520 Q520 540 500 540 L300 540 Q280 540 280 520 Z" fill="#c25b3c"/>
<path d="M360 130 Q400 80 440 130" stroke="#8c3e27" stroke-width="16" fill="none"/>
<rect x="315" y="330" width="170" height="150" rx="20" fill="#a84a2f"/>
<path d="M320 330 H480" stroke="#c9ced4" stroke-width="8"/>
<g transform="rotate(-30 470 330)"><rect x="460" y="320" width="18" height="30" rx="4" fill="#aab1b8"/></g>
<g stroke="#e8e2d6" stroke-width="3" stroke-dasharray="6 6" opacity="0.7"><path d="M330 340 H470"/></g>`,

	toolbench: () => `
<rect x="80" y="40" width="640" height="190" rx="8" fill="#8b9097"/>
<g fill="#5b6168">${Array.from({ length: 48 }, (_, i) => `<circle cx="${110 + (i % 16) * 38}" cy="${70 + Math.floor(i / 16) * 52}" r="4"/>`).join('')}</g>
<g stroke-linecap="round">
<path d="M150 70 v120" stroke="#c0392b" stroke-width="14"/><path d="M150 190 v22" stroke="#9aa0a8" stroke-width="6"/>
<path d="M230 70 v110" stroke="#2c5f8a" stroke-width="14"/><path d="M230 180 v30" stroke="#9aa0a8" stroke-width="5"/>
<path d="M330 80 l60 100" stroke="#9aa0a8" stroke-width="12"/><circle cx="326" cy="74" r="16" fill="none" stroke="#9aa0a8" stroke-width="9"/>
<path d="M460 70 v120" stroke="#e0a43a" stroke-width="16"/><rect x="440" y="186" width="40" height="22" rx="4" fill="#555"/>
<path d="M560 80 q40 50 0 110" stroke="#3a3f46" stroke-width="10" fill="none"/><path d="M620 80 q-40 50 0 110" stroke="#3a3f46" stroke-width="10" fill="none"/>
</g>
${shadow(400, 470, 220, 20)}
<rect x="250" y="380" width="300" height="90" rx="12" fill="#2a2f36"/><rect x="268" y="398" width="120" height="54" rx="6" fill="#1b2633"/><rect x="280" y="414" width="70" height="10" rx="5" fill="#59d38a"/>
<path d="M430 420 L600 330" stroke="#d1a34a" stroke-width="14" stroke-linecap="round"/><path d="M600 330 l28 -16" stroke="#9aa0a8" stroke-width="5" stroke-linecap="round"/>`
};

function spokes(cx, cy, r) {
	return Array.from({ length: 16 }, (_, i) => {
		const a = (i * Math.PI) / 8;
		return `<path d="M${cx} ${cy} L${(cx + Math.cos(a) * r).toFixed(1)} ${(cy + Math.sin(a) * r).toFixed(1)}"/>`;
	}).join('');
}

function boot(x, flip) {
	const loose = flip
		? `<path d="M${x + 180} 470 q20 30 -10 40" stroke="#2a2f36" stroke-width="6" fill="none"/>`
		: '';
	return `<g>
<path d="M${x + 40} 220 L${x + 120} 220 L${x + 130} 400 Q${x + 210} 410 ${x + 220} 460 L${x + 220} 490 L${x + 30} 490 Z" fill="#7a5233"/>
<path d="M${x + 25} 490 L${x + 225} 490 L${x + 225} ${flip ? 500 : 512} Q${x + 200} ${flip ? 530 : 516} ${x + 25} 516 Z" fill="#2a2f36"/>${loose}
<g stroke="#d9c7a5" stroke-width="5">${[260, 300, 340, 380].map((y) => `<path d="M${x + 60} ${y} L${x + 115} ${y + 6}"/>`).join('')}</g>
<rect x="${x + 36}" y="206" width="90" height="22" rx="8" fill="#5b3b23"/>
</g>`;
}

// ---------------------------------------------------------------------------
// Avatars: a person on a coloured circle, or a shop sign for businesses.

function person({ bg, skin, hair, style, shirt }) {
	const hairShape = {
		short: `<path d="M86 104 Q88 58 128 56 Q170 58 170 104 Q160 80 128 80 Q96 80 86 104 Z" fill="${hair}"/>`,
		long: `<path d="M80 150 Q74 60 128 54 Q182 60 176 150 L164 150 Q166 92 128 86 Q90 92 92 150 Z" fill="${hair}"/>`,
		bun: `<circle cx="128" cy="50" r="22" fill="${hair}"/><path d="M86 104 Q88 62 128 60 Q168 62 170 104 Q160 84 128 84 Q96 84 86 104 Z" fill="${hair}"/>`,
		bald: `<path d="M90 96 Q100 70 128 68 Q156 70 166 96" stroke="${hair}" stroke-width="6" fill="none"/>`,
		cap: `<path d="M84 100 Q86 56 128 54 Q170 56 172 100 Z" fill="${hair}"/><rect x="128" y="92" width="70" height="12" rx="6" fill="${hair}"/>`
	}[style];
	return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
<rect width="256" height="256" fill="${bg}"/>
<path d="M40 256 Q46 186 128 180 Q210 186 216 256 Z" fill="${shirt}"/>
<rect x="112" y="150" width="32" height="36" fill="${shade(skin, -18)}"/>
<ellipse cx="128" cy="112" rx="44" ry="52" fill="${skin}"/>
${hairShape}
<g fill="#2a2f36"><circle cx="112" cy="116" r="4"/><circle cx="144" cy="116" r="4"/></g>
<path d="M114 140 Q128 150 142 140" stroke="#8a4b3a" stroke-width="4" fill="none" stroke-linecap="round"/>
</svg>`;
}

function shop({ bg, fg, icon }) {
	const icons = {
		chip: `<rect x="88" y="88" width="80" height="80" rx="10" fill="none" stroke="${fg}" stroke-width="10"/><rect x="110" y="110" width="36" height="36" rx="4" fill="${fg}"/>
<g stroke="${fg}" stroke-width="8" stroke-linecap="round">${[100, 128, 156].map((v) => `<path d="M${v} 70 v12"/><path d="M${v} 174 v12"/><path d="M70 ${v} h12"/><path d="M174 ${v} h12"/>`).join('')}</g>`,
		wheel: `<circle cx="128" cy="128" r="62" fill="none" stroke="${fg}" stroke-width="12"/><circle cx="128" cy="128" r="12" fill="${fg}"/>
<g stroke="${fg}" stroke-width="5">${Array.from({ length: 8 }, (_, i) => {
			const a = (i * Math.PI) / 4;
			return `<path d="M128 128 L${128 + Math.cos(a) * 58} ${128 + Math.sin(a) * 58}"/>`;
		}).join('')}</g>`
	}[icon];
	return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256"><rect width="256" height="256" fill="${bg}"/>${icons}</svg>`;
}

// ---------------------------------------------------------------------------
// The files. Names are what src/lib/server/demo-data/content.ts refers to.

const zoom = (x, y, w) => `${x} ${y} ${w} ${(w * 3) / 4}`;

const photos = {
	'phone-cracked': frame('desk', motifs.phone()),
	'phone-cracked-detail': frame('desk', motifs.phone(), zoom(260, 120, 320)),
	'phone-repaired': frame('cloth', motifs.phone({ crack: false })),
	tablet: frame('desk', motifs.tablet()),
	laptop: frame('desk', motifs.laptop()),
	'laptop-bench': frame('bench', motifs.laptop()),
	bike: frame('floor', motifs.bike()),
	'bike-detail': frame('floor', motifs.bike(), zoom(100, 260, 300)),
	ebike: frame('floor', motifs.ebike()),
	'ebike-display': frame('floor', motifs.ebike(), zoom(470, 140, 200)),
	coffee: frame('tiles', motifs.coffee()),
	'coffee-detail': frame('tiles', motifs.coffee(), zoom(320, 340, 220)),
	jacket: frame('cloth', motifs.jacket()),
	'jacket-detail': frame('cloth', motifs.jacket(), zoom(360, 340, 200)),
	jeans: frame('cloth', motifs.jeans()),
	boots: frame('floor', motifs.boots()),
	'boots-detail': frame('floor', motifs.boots(), zoom(380, 380, 280)),
	chair: frame('floor', motifs.chair()),
	dresser: frame('floor', motifs.dresser()),
	guitar: frame('cloth', motifs.guitar()),
	turntable: frame('desk', motifs.turntable()),
	headphones: frame('desk', motifs.headphones()),
	controller: frame('desk', motifs.controller()),
	camera: frame('desk', motifs.camera()),
	washer: frame('tiles', motifs.washer()),
	vacuum: frame('tiles', motifs.vacuum()),
	watch: frame('cloth', motifs.watch()),
	'watch-detail': frame('cloth', motifs.watch(), zoom(290, 190, 220)),
	backpack: frame('floor', motifs.backpack()),
	workshop: frame('bench', motifs.toolbench()),
	'bike-workshop': frame('bench', motifs.bike()),
	'coffee-workshop': frame('bench', motifs.coffee()),
	'chair-workshop': frame('bench', motifs.chair()),
	'turntable-workshop': frame('night', motifs.turntable())
};

const avatars = {
	'avatar-lena': person({
		bg: '#f2c46d',
		skin: '#f1c7a5',
		hair: '#6b3e1f',
		style: 'long',
		shirt: '#2c5f8a'
	}),
	'avatar-max': person({
		bg: '#9bd1a4',
		skin: '#e9b993',
		hair: '#2a2f36',
		style: 'short',
		shirt: '#c0392b'
	}),
	'avatar-katharina': person({
		bg: '#c39be8',
		skin: '#f6d2b8',
		hair: '#d9a441',
		style: 'bun',
		shirt: '#3e5f8f'
	}),
	'avatar-paul': person({
		bg: '#7fb3e0',
		skin: '#d9a27c',
		hair: '#3b2717',
		style: 'cap',
		shirt: '#2f3237'
	}),
	'avatar-sophie': person({
		bg: '#e8908a',
		skin: '#c68a64',
		hair: '#1d1d1d',
		style: 'long',
		shirt: '#f4efe7'
	}),
	'avatar-tobias': person({
		bg: '#b8c4d2',
		skin: '#f1c7a5',
		hair: '#a0522d',
		style: 'short',
		shirt: '#4a7a3d'
	}),
	'avatar-theresa': person({
		bg: '#f4b6c2',
		skin: '#f6d2b8',
		hair: '#8a5a2b',
		style: 'bun',
		shirt: '#7a3db8'
	}),
	'avatar-florian': person({
		bg: '#a6d8d4',
		skin: '#e9b993',
		hair: '#5a341c',
		style: 'short',
		shirt: '#2a2f36'
	}),
	'avatar-jakob': person({
		bg: '#e6c79c',
		skin: '#f1c7a5',
		hair: '#9aa0a8',
		style: 'bald',
		shirt: '#7b4a2a'
	}),
	'avatar-elias': person({
		bg: '#8fa3bf',
		skin: '#c68a64',
		hair: '#1d1d1d',
		style: 'cap',
		shirt: '#e0a43a'
	}),
	'avatar-chiemgau-elektronik': shop({ bg: '#1f6f5c', fg: '#e9f5f1', icon: 'chip' }),
	'avatar-radwerk': shop({ bg: '#c0392b', fg: '#fbeee6', icon: 'wheel' })
};

const tmp = mkdtempSync(join(tmpdir(), 'demo-images-'));
mkdirSync(OUT, { recursive: true });
try {
	for (const [name, svg] of Object.entries({ ...photos, ...avatars })) {
		const svgPath = join(tmp, `${name}.svg`);
		const pngPath = join(tmp, `${name}.png`);
		writeFileSync(svgPath, svg);
		execFileSync('rsvg-convert', ['-o', pngPath, svgPath]);
		// No alpha channel and no metadata, so the files are the same on every run.
		execFileSync(
			'vips',
			['webpsave', pngPath, join(OUT, `${name}.webp`), '--Q', '72', '--keep', 'none'],
			{ stdio: ['ignore', 'ignore', 'ignore'] }
		);
	}
} finally {
	rmSync(tmp, { recursive: true, force: true });
}
console.log(`Wrote ${Object.keys(photos).length + Object.keys(avatars).length} images to ${OUT}/`);
