/**
 * Illustrated SVG portraits for story characters, with mood expressions.
 */
import { CHARACTERS, CharId, Mood } from '../data/story';

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  r = Math.max(0, Math.min(255, Math.round(r * (1 + amt))));
  g = Math.max(0, Math.min(255, Math.round(g * (1 + amt))));
  b = Math.max(0, Math.min(255, Math.round(b * (1 + amt))));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

export function portraitSVG(id: CharId, mood: Mood = 'neutral', bg = true): string {
  const c = CHARACTERS[id];
  const p = c.portrait;
  const skin = p.skin;
  const skinD = shade(skin, -0.12);
  const hair = p.hair;
  const hairD = shade(hair, -0.2);
  const shirt = p.shirt;
  const old = p.age === 'old';
  // body & head
  let s = '';
  if (bg) s += `<defs><radialGradient id="bg-${id}" cx="50%" cy="40%" r="70%"><stop offset="0" stop-color="${shade(c.color, 0.35)}"/><stop offset="1" stop-color="${c.color}"/></radialGradient></defs><rect width="200" height="220" rx="28" fill="url(#bg-${id})"/>`;
  // shoulders
  s += `<path d="M22 222c4-48 36-70 78-70s74 22 78 70z" fill="${shirt}"/>`;
  s += `<path d="M70 156c8 14 52 14 60 0l-8 26H78z" fill="${shade(shirt, -0.15)}"/>`;
  // neck
  s += `<path d="M84 128h32v32c-6 8-26 8-32 0z" fill="${skinD}"/>`;
  // back hair (long styles)
  if (p.hairStyle === 'long') s += `<path d="M48 80c0-40 104-40 104 0v70c-10 10-20 12-26 8V96H74v62c-6 4-16 2-26-8z" fill="${hairD}"/>`;
  if (p.hairStyle === 'bun') s += `<circle cx="100" cy="34" r="18" fill="${hair}"/>`;
  // ears
  s += `<ellipse cx="57" cy="98" rx="8" ry="11" fill="${skinD}"/><ellipse cx="143" cy="98" rx="8" ry="11" fill="${skinD}"/>`;
  // face
  s += `<path d="M58 82c0-30 18-46 42-46s42 16 42 46v18c0 26-18 44-42 44s-42-18-42-44z" fill="${skin}"/>`;
  s += `<ellipse cx="76" cy="112" rx="9" ry="6" fill="#ff8a8a" opacity=".28"/><ellipse cx="124" cy="112" rx="9" ry="6" fill="#ff8a8a" opacity=".28"/>`;
  if (old) s += `<path d="M66 96c4 2 6 2 9 0M125 96c3 2 5 2 9 0M84 126c5 3 27 3 32 0" stroke="${skinD}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`;
  // eyes by mood
  const eyeY = 96;
  const ex = [82, 118];
  const brows: Record<Mood, string> = {
    neutral: 'M72 82l18 0M110 82l18 0',
    happy: 'M72 82q9-5 18 0M110 82q9-5 18 0',
    sad: 'M72 80l18 4M110 84l18-4',
    angry: 'M72 78l18 6M110 84l18-6',
    smug: 'M72 82l18 -2M110 79l18 4',
    surprised: 'M72 76q9-6 18 0M110 76q9-6 18 0',
  };
  for (const x of ex) {
    if (mood === 'happy') s += `<path d="M${x - 7} ${eyeY + 2}q7-8 14 0" stroke="#2a1a10" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
    else if (mood === 'smug') s += `<path d="M${x - 7} ${eyeY}h14" stroke="#2a1a10" stroke-width="3.2" stroke-linecap="round"/><circle cx="${x + 2}" cy="${eyeY + 2}" r="3" fill="${p.eyes}"/>`;
    else {
      const r = mood === 'surprised' ? 7 : 6;
      s += `<ellipse cx="${x}" cy="${eyeY}" rx="${r}" ry="${r + 1}" fill="#fff"/><circle cx="${x + 1}" cy="${eyeY + 1}" r="${r - 2.2}" fill="${p.eyes}"/><circle cx="${x + 1}" cy="${eyeY + 1}" r="2" fill="#111"/><circle cx="${x + 2.5}" cy="${eyeY - 1}" r="1.4" fill="#fff"/>`;
    }
  }
  s += `<path d="${brows[mood]}" stroke="${old ? '#bbb' : hairD}" stroke-width="4" fill="none" stroke-linecap="round"/>`;
  // nose
  s += `<path d="M100 100q-5 12 0 14" stroke="${skinD}" stroke-width="2.6" fill="none" stroke-linecap="round"/>`;
  // mouth
  const mouths: Record<Mood, string> = {
    neutral: `<path d="M88 124q12 6 24 0" stroke="#7a2a2a" stroke-width="3.2" fill="none" stroke-linecap="round"/>`,
    happy: `<path d="M84 120q16 20 32 0z" fill="#7a2a2a"/><path d="M88 121q12 6 24 0" fill="#fff"/>`,
    sad: `<path d="M88 128q12-8 24 0" stroke="#7a2a2a" stroke-width="3.2" fill="none" stroke-linecap="round"/>`,
    angry: `<path d="M86 127q14-6 28 0" stroke="#7a2a2a" stroke-width="3.6" fill="none" stroke-linecap="round"/>`,
    smug: `<path d="M88 125q14 4 26-6" stroke="#7a2a2a" stroke-width="3.2" fill="none" stroke-linecap="round"/>`,
    surprised: `<ellipse cx="100" cy="126" rx="7" ry="9" fill="#7a2a2a"/>`,
  };
  s += mouths[mood];
  if (p.beard) s += `<path d="M64 110c4 30 20 38 36 38s32-8 36-38c-8 14-20 18-36 18s-28-4-36-18z" fill="${hair}"/>`;
  // front hair by style
  switch (p.hairStyle) {
    case 'bun':
      s += `<path d="M56 86c-2-34 18-52 44-52s46 18 44 52c-6-18-22-28-44-28s-38 10-44 28z" fill="${hair}"/>`;
      break;
    case 'bob':
      s += `<path d="M52 108c-6-50 14-74 48-74s54 24 48 74c-4-6-6-16-6-26-12 2-28-6-36-18-10 14-30 22-48 18 0 10-2 20-6 26z" fill="${hair}"/>`;
      break;
    case 'curly':
      for (let i = 0; i < 11; i++) {
        const a = Math.PI + (i / 10) * Math.PI;
        s += `<circle cx="${100 + Math.cos(a) * 42}" cy="${74 + Math.sin(a) * 34}" r="15" fill="${hair}"/>`;
      }
      s += `<circle cx="100" cy="46" r="18" fill="${hair}"/>`;
      break;
    case 'slick':
      s += `<path d="M56 86c-4-34 16-52 46-52 28 0 46 16 42 50-4-14-14-22-26-24-20-2-40 4-62 26z" fill="${hair}"/><path d="M80 44q30-6 52 14" stroke="${shade(hair, 0.4)}" stroke-width="3" fill="none"/>`;
      break;
    case 'long':
      s += `<path d="M56 92c-4-38 16-58 44-58s48 20 44 58c-8-22-22-32-44-36-22 4-36 14-44 36z" fill="${hair}"/>`;
      break;
    default:
      s += `<path d="M58 84c-2-32 16-48 42-48s44 16 42 48c-10-14-26-20-42-20s-32 6-42 20z" fill="${hair}"/>`;
  }
  // accessories
  switch (p.accessory) {
    case 'glasses':
      s += `<g fill="none" stroke="#2a2a2a" stroke-width="3"><circle cx="82" cy="97" r="11"/><circle cx="118" cy="97" r="11"/><path d="M93 96h14M71 94l-12-3M129 94l12-3"/></g>`;
      break;
    case 'hardhat':
      s += `<path d="M50 74c0-28 22-44 50-44s50 16 50 44z" fill="#ffc72a"/><path d="M44 74h112v8H44z" fill="#e8a810"/><path d="M96 32h8v42h-8z" fill="#e8b01a"/>`;
      break;
    case 'tie':
      s += `<path d="M94 156h12l4 8-6 40h-8l-6-40z" fill="#c8283a"/><path d="M70 152l30 14 30-14-6 20-24-6-24 6z" fill="#f2f2f2"/>`;
      break;
    case 'pearls':
      for (let i = 0; i < 9; i++) {
        const a = Math.PI * 0.15 + (i / 8) * Math.PI * 0.7;
        s += `<circle cx="${100 - Math.cos(a) * 26}" cy="${150 + Math.sin(a) * 14}" r="4" fill="#fffaf0" stroke="#d8d0c0"/>`;
      }
      break;
    case 'sash':
      s += `<path d="M52 176l90 40 12-14-90-40z" fill="#f2c94c"/><circle cx="96" cy="190" r="8" fill="#e8a810"/>`;
      break;
  }
  return `<svg viewBox="0 0 200 220" xmlns="http://www.w3.org/2000/svg">${s}</svg>`;
}
