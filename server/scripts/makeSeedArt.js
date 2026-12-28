// Draws the sample product pictures as simple SVG files in uploads/seed.
import { mkdirSync, writeFileSync } from 'node:fs';
const A = '#2563eb'; const B = '#0f2f6b'; const C = '#93c5fd'; const D = '#f59e0b'; const W = '#ffffff'; const G = '#64748b';
const r = (x, y, w, h, f, q = 8) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${q}" fill="${f}"/>`;
const c = (x, y, s, f) => `<circle cx="${x}" cy="${y}" r="${s}" fill="${f}"/>`;
const p = (d, f, s = '') => `<path d="${d}" fill="${f}" ${s}/>`;
const l = (d, s, w) => `<path d="${d}" fill="none" stroke="${s}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const art = {
  headphones: l('M110 230v-20a90 90 0 0 1 180 0v20', B, 18) + r(88, 215, 48, 90, A, 22) + r(264, 215, 48, 90, A, 22) + r(124, 225, 20, 70, C, 10) + r(256, 225, 20, 70, C, 10),
  speaker: r(120, 110, 160, 190, A, 40) + c(200, 225, 50, B) + c(200, 225, 24, C) + c(200, 145, 16, B),
  laptop: r(100, 120, 200, 135, B, 10) + r(111, 131, 178, 113, C, 4) + p('M80 262h240l-14 22H94z', G) + p('M111 244l60-60 40 34 40-46 38 40v32z', A),
  camera: r(90, 150, 220, 135, B, 18) + r(160, 128, 80, 34, B, 8) + c(200, 218, 52, G) + c(200, 218, 40, A) + c(200, 218, 18, C) + r(262, 166, 28, 14, D, 4),
  watch: r(165, 80, 70, 240, B, 18) + r(140, 135, 120, 130, G, 30) + r(150, 145, 100, 110, '#0b1a3a', 24) + l('M200 172v30l20 14', C, 8),
  phone: r(140, 80, 120, 240, B, 22) + r(149, 90, 102, 220, C, 14) + p('M149 250l40-50 30 30 32-42v108a14 14 0 0 1-14 14h-74a14 14 0 0 1-14-14z', A) + c(200, 104, 5, B),
  powerbank: r(140, 100, 120, 200, A, 22) + r(160, 125, 80, 34, B, 6) + [0, 1, 2].map((i) => c(178 + i * 22, 142, 5, C)).join('') + r(180, 284, 40, 8, B, 4),
  cable: l('M130 290c0-90 140-20 140-110s-110-60-110-10', A, 12) + r(116, 280, 28, 44, B, 6) + r(146, 150, 28, 44, B, 6),
  tshirt: p('M150 100l-60 34 22 50 26-12v130h124V172l26 12 22-50-60-34c-12 26-88 26-100 0z', A) + l('M150 100c12 26 88 26 100 0', C, 8),
  jacket: p('M150 95l-56 34 8 150 34 4v22h128v-22l34-4 8-150-56-34-50 26z', B) + l('M200 122v182', C, 6) + l('M138 170h50M212 170h50M138 215h50M212 215h50M138 260h50M212 260h50', A, 5),
  kurta: p('M155 85l-58 32 18 62 26-10-10 150h138l-10-150 26 10 18-62-58-32-45 20z', A) + l('M200 105v70', C, 6) + [0, 1, 2, 3].map((i) => c(155 + i * 30, 295, 6, D)).join(''),
  shoe: p('M80 250c0-50 10-70 20-80 20 22 50 20 66 0 26 34 60 48 110 54 34 4 46 20 46 42z', A) + p('M76 256h248v14a16 16 0 0 1-16 16H92a16 16 0 0 1-16-16z', W, 'stroke="#0f2f6b" stroke-width="5"') + l('M170 190l16-14M190 204l14-16M212 214l10-16', W, 7),
  chair: r(130, 100, 140, 120, A, 26) + r(105, 175, 36, 80, B, 16) + r(259, 175, 36, 80, B, 16) + r(130, 210, 140, 46, C, 12) + l('M135 262l-12 46M265 262l12 46', D, 11),
  lamp: p('M150 90h100l26 80H124z', D) + l('M200 170v130', B, 10) + r(150, 298, 100, 14, B, 7),
  mixer: p('M150 90h100l-12 110h-76z', C, 'stroke="#0f2f6b" stroke-width="6"') + r(146, 76, 108, 20, B, 8) + p('M150 204h100l22 100H128z', A) + c(200, 262, 18, W) + l('M200 262v-12', B, 6),
  kettle: p('M140 150h110l20 140H120z', A) + r(160, 130, 70, 22, B, 8) + l('M262 230c40 0 20-80 54-84', A, 14) + l('M126 170c-50 0-46 90-8 96', B, 14),
  purifier: r(135, 85, 130, 225, W, 26) + `<rect x="135" y="85" width="130" height="225" rx="26" fill="none" stroke="${B}" stroke-width="6"/>` + [0, 1, 2, 3, 4].map((i) => r(158, 190 + i * 20, 84, 8, C, 4)).join('') + c(200, 136, 22, A),
  bottle: r(150, 150, 100, 160, C, 20) + r(178, 112, 44, 40, B, 6) + r(166, 90, 68, 24, B, 8) + r(150, 200, 100, 62, W, 0) + p('M200 210c26 12 22 40 0 44-22-4-26-32 0-44z', A),
  mat: r(100, 190, 190, 70, A, 35) + c(290, 225, 35, B) + c(290, 225, 20, C) + c(290, 225, 7, B) + l('M150 190v70M230 190v70', W, 9),
  ball: c(200, 200, 100, W) + `<circle cx="200" cy="200" r="100" fill="none" stroke="${B}" stroke-width="6"/>` + p('M200 160l38 28-14 44h-48l-14-44z', A) + l('M200 160v-56M238 188l54-18M224 232l34 46M176 232l-34 46M162 188l-54-18', B, 6),
  tea: r(130, 110, 140, 200, B, 10) + r(130, 170, 140, 80, W, 0) + p('M160 230c0-40 40-46 80-46 0 40-34 60-80 46z', A) + r(130, 110, 140, 22, D, 6),
  honey: r(135, 130, 130, 170, D, 26) + r(145, 100, 110, 34, B, 8) + r(135, 185, 130, 62, W, 0) + p('M200 194l20 11v22l-20 11-20-11v-22z', D),
  book: r(125, 85, 150, 225, A, 8) + r(125, 85, 22, 225, B, 6) + r(166, 125, 88, 12, W, 4) + r(166, 147, 60, 10, C, 4) + c(210, 235, 32, D),
};
const dir = new URL('../uploads/seed/', import.meta.url);
mkdirSync(dir, { recursive: true });
for (const [name, body] of Object.entries(art)) {
  writeFileSync(new URL(`${name}-1.svg`, dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#eef4ff"/><ellipse cx="200" cy="322" rx="110" ry="10" fill="#d3e0f7"/>${body}</svg>`);
  writeFileSync(new URL(`${name}-2.svg`, dir), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 400"><rect width="400" height="400" fill="#dbe8ff"/><g transform="translate(-130 -130) scale(1.65)">${body}</g></svg>`);
}
