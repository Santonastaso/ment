import React, { useId, useState } from 'react';

// The mesh illustrates a brain, not member counts. Each pair gives the
// inner and outer extent of one hemisphere at a horizontal slice.
const slices = [
  [74, 78], [31, 128], [18, 161], [13, 191], [9, 204], [10, 230],
  [7, 246], [8, 249], [5, 269], [9, 274], [8, 272], [6, 286],
  [9, 289], [6, 284], [5, 272], [8, 275], [9, 267], [6, 244],
  [9, 240], [7, 224], [12, 205], [15, 174], [24, 167], [48, 146], [94, 99],
];

function makeMesh() {
  // Deterministic jitter keeps the geometry stable across renders and locales.
  let seed = 37;
  function random() {
    seed = seed * 16807 % 2147483647;
    return seed / 2147483647;
  }

  const groups = Array.from({ length: 4 }, () => ({ links: '', dots: '' }));
  for (const side of [-1, 1]) {
    let previous = [];
    for (const [row, [inner, outer]] of slices.entries()) {
      const count = Math.max(1, Math.round((outer - inner) / 24));
      const points = [];
      for (let i = 0; i <= count; i++) {
        const x = Math.round(310 + side * (inner + (outer - inner) * i / count + (random() - .5) * (i && i !== count ? 17 : 6)));
        const y = Math.round(20 + row * 20 + (random() - .5) * 13);
        const group = groups[(side > 0 ? 1 : 0) + (y > 260 ? 2 : 0)];
        const radius = random() > .87 ? 3.5 : 1.6;
        group.dots += 'M' + (x - radius) + ',' + y + 'a' + radius + ',' + radius + ' 0 1 0 ' + 2 * radius + ',0a' + radius + ',' + radius + ' 0 1 0 -' + 2 * radius + ',0';
        const nearby = previous.filter(p => Math.abs(x - p.x) < 32);
        if (i > 0) nearby.push(points[i - 1]);
        for (const p of nearby) group.links += 'M' + x + ',' + y + 'L' + p.x + ',' + p.y;
        points.push({ x, y });
      }
      previous = points;
    }
  }
  return groups;
}

const mesh = makeMesh();

export default function SkillNetwork({ people, choose, t }) {
  const [active, setActive] = useState(null);
  const id = useId();
  return (
    <div className="skill-network" data-active={active !== null}>
      <svg viewBox="0 0 620 520" aria-hidden="true">
        {mesh.map(({ links, dots }, index) => (
          <g key={index} id={id + index} className="network-base" data-lit={active === index}>
            <path className="network-links" d={links} />
            <path className="network-nodes" d={dots} />
          </g>
        ))}
        {active !== null && (
          <g className="network-highlight" key={active}>
            <clipPath id={id + 'wave'}>
              <circle className="network-wave" cx={active % 2 ? 450 : 170} cy={active > 1 ? 335 : 135} r="250" />
            </clipPath>
            <use href={'#' + id + active} clipPath={'url(#' + id + 'wave)'} />
          </g>
        )}
        <path className="network-bridge" d="M230 174Q310 246 390 174M204 290Q310 350 416 290M260 248Q310 207 360 248" />
      </svg>
      {people.map((person, index) => (
        <a className={'network-person ' + person.face} key={person.face} href="#match"
          onPointerEnter={() => setActive(index)} onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(index)} onBlur={() => setActive(null)}
          onClick={() => choose(person)}>
          <span className="ment-face" aria-hidden="true" />
          <strong>{t(person.topic)}</strong>
          <span className="sr-only">{person.name}</span>
        </a>
      ))}
    </div>
  );
}
