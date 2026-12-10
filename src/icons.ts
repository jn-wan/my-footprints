// Simple line icons for each place type (24×24, drawn with the current text colour).
// Each entry is a list of SVG path strings; "c:x,y,r" draws a circle.
export const TYPE_ICONS: Record<string, string[]> = {
  Sight: ['M4 8h3l2-3h6l2 3h3v11H4z', 'c:12,13,3.5'],
  Restaurant: ['M5 3v5a2 2 0 0 0 4 0V3', 'M7 3v18', 'M17 21V3c-2 1.5-3 4-3 7s1 4 3 4'],
  'Café': ['M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z', 'M16 11h1.5a2.5 2.5 0 0 1 0 5H16', 'M8 3c-1 1 1 2 0 3', 'M12 3c-1 1 1 2 0 3'],
  Show: ['M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4z', 'M15 7v2', 'M15 11v2', 'M15 15v2'],
  Bar: ['M5 4h14l-7 8z', 'M12 12v8', 'M8 20h8', 'M8 7h8'],
  Market: ['M3 10h18l-2 10H5z', 'M8 10l3-6', 'M16 10l-3-6', 'M9 14v3', 'M15 14v3'],
  Museum: ['M3 9l9-5 9 5', 'M5 10v8', 'M9.5 10v8', 'M14.5 10v8', 'M19 10v8', 'M3 21h18', 'M4 18h16'],
  Park: ['M12 3l-5 8h3l-4 6h12l-4-6h3z', 'M12 17v4'],
  Other: ['M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z', 'c:12,9.5,2.5'],
};

export function iconSvg(type: string, size = 22) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) {
    svg.setAttribute(k, String(v));
  }
  for (const d of TYPE_ICONS[type] || TYPE_ICONS.Other) {
    if (d.startsWith('c:')) {
      const [cx, cy, r] = d.slice(2).split(',');
      const c = document.createElementNS(NS, 'circle');
      c.setAttribute('cx', cx); c.setAttribute('cy', cy); c.setAttribute('r', r);
      svg.append(c);
    } else {
      const p = document.createElementNS(NS, 'path');
      p.setAttribute('d', d);
      svg.append(p);
    }
  }
  return svg;
}
