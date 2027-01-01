// util.js — small shared helpers and the kitty's palette.

const TAU = Math.PI * 2;

function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
function lerp(a, b, t) { return a + (b - a) * t; }
function rand(a, b) { return a + Math.random() * (b - a); }
function easeInOut(p) { return p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; }
function easeOut(p) { return 1 - (1 - p) * (1 - p); }

const COLORS = {
  fur: '#f0a04b',
  furDark: '#c8792a',
  furLight: '#f8c880',
  belly: '#ffedd2',
  earInner: '#f2a0b5',
  pawPad: '#f2a0b5',
  nose: '#e26d5c',
  eye: '#33261d',
  outline: '#8a5a20',
  heart: '#ff5d73',
  zzz: '#9ad1ff',
  tap: '#ffffff',
  dust: '#e9e4dc',
};

// Fur coats for the household (the first cat is the classic ginger tabby). Kittens mix
// their parents' coats (see mixCoats).
const COATS = [
  { name: 'ginger', fur: '#f0a04b', furDark: '#c8792a', furLight: '#f8c880', belly: '#ffedd2', eye: '#33261d' },
  { name: 'grey', fur: '#9aa3ad', furDark: '#6b747e', furLight: '#c9d0d7', belly: '#eef1f4', eye: '#2b3a2a' },
  { name: 'black', fur: '#3b3a40', furDark: '#25242a', furLight: '#5c5b63', belly: '#d8d4cc', eye: '#e3b21f' },
  { name: 'cream', fur: '#ecd3a8', furDark: '#c9a774', furLight: '#f7e8cc', belly: '#fff8ec', eye: '#3a2a1d' },
  { name: 'brown', fur: '#9a6a44', furDark: '#6e4628', furLight: '#c29570', belly: '#f1e2cf', eye: '#2e6b3a' },
];

// A kitten's coat: mostly one parent's, tinted toward the other's.
function mixCoats(a, b) {
  const mix = (c1, c2, t) => {
    const p = (c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const x = p(c1), y = p(c2);
    return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('');
  };
  const [main, other] = Math.random() < 0.5 ? [a, b] : [b, a];
  const t = rand(0.15, 0.4);
  const out = { name: 'kitten' };
  for (const k of ['fur', 'furDark', 'furLight', 'belly']) out[k] = mix(main[k], other[k], t);
  out.eye = Math.random() < 0.5 ? a.eye : b.eye;
  return out;
}
