import { escapeHtml, escapeAttr } from '../utils/dom.js';

/**
 * Générateur de couvertures éditoriales (SVG inline).
 *
 * Les données de démonstration n'ont pas de visuels officiels : on génère
 * des couvertures graphiques uniques, déterministes et 100 % hors-ligne,
 * dans la direction artistique « archive éditoriale ».
 *
 * Si un comic possède un champ `cover` (chemin local ou data URL), l'image
 * est affichée en priorité ; en cas d'échec de chargement, la couverture
 * générée sert de repli automatique.
 */

const TEMPLATES = ['orbit', 'rays', 'columns', 'halftone', 'split', 'grid'];

let coverSequence = 0;

function hashString(value) {
  let hash = 0;
  for (let i = 0; i < value.length; i += 1) {
    hash = (hash * 31 + value.charCodeAt(i)) >>> 0;
  }
  return hash;
}

function pickTemplate(comic) {
  if (TEMPLATES.includes(comic.cover_template)) return comic.cover_template;
  return TEMPLATES[hashString(comic.id || comic.title_fr || 'comic') % TEMPLATES.length];
}

/** Découpe le titre en lignes lisibles pour la composition de couverture. */
export function wrapCoverTitle(raw, maxChars = 14, maxLines = 3) {
  const words = String(raw || '')
    .toUpperCase()
    .replace(/[—–]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  if (!words.length) return ['SANS TITRE'];

  const lines = [];
  let line = '';
  let truncated = false;

  outer: for (const word of words) {
    const chunks = [];
    let rest = word;
    while (rest.length > maxChars) {
      chunks.push(rest.slice(0, maxChars));
      rest = rest.slice(maxChars);
    }
    if (rest) chunks.push(rest);

    for (const chunk of chunks) {
      const candidate = line ? `${line} ${chunk}` : chunk;
      if (candidate.length <= maxChars) {
        line = candidate;
      } else {
        if (line) lines.push(line);
        line = chunk;
      }
      if (lines.length >= maxLines) {
        truncated = true;
        break outer;
      }
    }
  }

  if (!truncated && line) lines.push(line);

  if (truncated) {
    const last = lines[maxLines - 1] || '';
    lines[maxLines - 1] = `${last.slice(0, Math.max(1, maxChars - 1)).trimEnd()}…`;
    return lines.slice(0, maxLines);
  }

  return lines.slice(0, maxLines);
}

/* ------------------------------------------------------------------ */
/* Motifs graphiques des couvertures                                   */
/* ------------------------------------------------------------------ */

function artOrbit(p, pal) {
  return `
    <g>
      <circle cx="260" cy="212" r="128" fill="none" stroke="${pal.accent}" stroke-opacity=".26" stroke-width="1.2"/>
      <circle cx="260" cy="212" r="96" fill="none" stroke="${pal.accent2}" stroke-opacity=".38" stroke-width="1" stroke-dasharray="2 7"/>
      <circle cx="260" cy="212" r="64" fill="url(#${p}-accent)"/>
      <circle cx="260" cy="212" r="64" fill="${pal.deep}" opacity=".18"/>
      <ellipse cx="260" cy="212" rx="152" ry="34" fill="none" stroke="#F4EFE6" stroke-opacity=".55" stroke-width="1.6" transform="rotate(-24 260 212)"/>
      <circle cx="132" cy="272" r="6" fill="${pal.accent2}"/>
      <circle cx="96" cy="140" r="2.4" fill="#F4EFE6" opacity=".7"/>
      <circle cx="336" cy="116" r="2.8" fill="#F4EFE6" opacity=".6"/>
      <circle cx="176" cy="108" r="2" fill="${pal.accent2}"/>
      <path d="M28 334 H148" stroke="${pal.accent}" stroke-width="2.4" stroke-opacity=".8"/>
      <path d="M28 344 H92" stroke="#F4EFE6" stroke-width="1" stroke-opacity=".35"/>
    </g>`;
}

function artRays(p, pal) {
  const cx = 200;
  const cy = 372;
  const wedges = [];
  const count = 22;
  const step = Math.PI / count;
  for (let i = 0; i < count; i += 1) {
    const a1 = Math.PI + i * step;
    const a2 = a1 + step;
    const x1 = (cx + Math.cos(a1) * 460).toFixed(1);
    const y1 = (cy + Math.sin(a1) * 460).toFixed(1);
    const x2 = (cx + Math.cos(a2) * 460).toFixed(1);
    const y2 = (cy + Math.sin(a2) * 460).toFixed(1);
    const fill = i % 2 === 0 ? pal.accent : pal.accent2;
    const opacity = i % 2 === 0 ? 0.22 : 0.11;
    wedges.push(`<path d="M${cx} ${cy} L${x1} ${y1} L${x2} ${y2} Z" fill="${fill}" opacity="${opacity}"/>`);
  }
  return `
    <g clip-path="url(#${p}-clip-art)">
      ${wedges.join('')}
      <rect x="0" y="352" width="400" height="40" fill="#06080C" opacity=".55"/>
      <circle cx="200" cy="292" r="72" fill="#070A10" fill-opacity=".72" stroke="#F4EFE6" stroke-opacity=".8" stroke-width="1.4"/>
      <circle cx="200" cy="292" r="34" fill="url(#${p}-accent)"/>
      <circle cx="200" cy="292" r="104" fill="none" stroke="${pal.accent}" stroke-opacity=".5" stroke-width="1"/>
      <circle cx="292" cy="222" r="5" fill="${pal.accent2}"/>
      <circle cx="114" cy="248" r="3" fill="#F4EFE6" opacity=".8"/>
    </g>`;
}

function artColumns(p, pal) {
  const bars = [
    { x: 42, y: 228, h: 132, fill: pal.accent, o: 0.28 },
    { x: 102, y: 162, h: 198, fill: pal.accent, o: 0.55 },
    { x: 162, y: 104, h: 256, fill: `url(#${p}-accent)`, o: 1 },
    { x: 222, y: 178, h: 182, fill: pal.accent2, o: 0.62 },
    { x: 282, y: 242, h: 118, fill: pal.accent, o: 0.32 }
  ];
  return `
    <g>
      <circle cx="258" cy="190" r="104" fill="none" stroke="${pal.accent2}" stroke-opacity=".32" stroke-width="1.2"/>
      ${bars
        .map(
          (b) =>
            `<rect x="${b.x}" y="${b.y}" width="46" height="${b.h}" rx="23" fill="${b.fill}" opacity="${b.o}"/>`
        )
        .join('')}
      <line x1="330" y1="88" x2="330" y2="360" stroke="#F4EFE6" stroke-opacity=".28" stroke-width="1"/>
      <circle cx="330" cy="112" r="6" fill="${pal.accent2}"/>
      <rect x="28" y="350" width="344" height="10" fill="url(#${p}-dots)" opacity=".55"/>
    </g>`;
}

function artHalftone(p, pal) {
  return `
    <g>
      <circle cx="270" cy="214" r="118" fill="${pal.accent2}" opacity=".34"/>
      <circle cx="250" cy="196" r="118" fill="${pal.accent}"/>
      <circle cx="250" cy="196" r="118" fill="url(#${p}-dots-dark)" opacity=".8"/>
      <circle cx="250" cy="196" r="144" fill="none" stroke="#F4EFE6" stroke-opacity=".28" stroke-width="1" stroke-dasharray="2 9"/>
      <rect x="28" y="306" width="196" height="3" fill="#F4EFE6" opacity=".78"/>
      <rect x="236" y="306" width="136" height="3" fill="${pal.accent2}" opacity=".85"/>
      <rect x="86" y="122" width="18" height="18" fill="none" stroke="${pal.accent2}" stroke-width="1.4" transform="rotate(45 95 131)"/>
      <circle cx="330" cy="320" r="3" fill="#F4EFE6" opacity=".8"/>
    </g>`;
}

function artSplit(p, pal) {
  return `
    <g clip-path="url(#${p}-clip-art)">
      <polygon points="0,340 0,108 150,108 252,340" fill="url(#${p}-accent)" opacity=".86"/>
      <polygon points="150,108 330,108 400,262 400,340 252,340" fill="${pal.accent2}" opacity=".34"/>
      <polygon points="252,340 400,262 400,340" fill="#F4EFE6" opacity=".12"/>
      <polygon points="150,108 206,108 308,340 252,340" fill="#06080C" opacity=".35"/>
      <circle cx="300" cy="172" r="58" fill="none" stroke="#F4EFE6" stroke-opacity=".68" stroke-width="1.4"/>
      <circle cx="300" cy="172" r="22" fill="#07090E" stroke="${pal.accent2}" stroke-width="1.4"/>
      <rect x="40" y="286" width="86" height="8" fill="url(#${p}-dots)" opacity=".8"/>
    </g>`;
}

function artGrid(p, pal) {
  const variants = [
    'fill', 'outline', 'dots', 'soft',
    'outline', 'fill2', 'diag', 'fill',
    'dots', 'soft', 'outline', 'fill2'
  ];
  const size = 68;
  const gap = 12;
  const startX = 46;
  const startY = 96;
  const cells = [];
  variants.forEach((variant, index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    const x = startX + col * (size + gap);
    const y = startY + row * (size + gap);
    if (variant === 'fill') {
      cells.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="8" fill="url(#${p}-accent)"/>`);
    } else if (variant === 'fill2') {
      cells.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="8" fill="${pal.accent2}" opacity=".62"/>`);
    } else if (variant === 'outline') {
      cells.push(`<rect x="${x + 0.75}" y="${y + 0.75}" width="${size - 1.5}" height="${size - 1.5}" rx="8" fill="none" stroke="#F4EFE6" stroke-opacity=".42" stroke-width="1.5"/>`);
    } else if (variant === 'dots') {
      cells.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="8" fill="url(#${p}-dots)" opacity=".7"/>`);
    } else if (variant === 'soft') {
      cells.push(`<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="8" fill="${pal.accent}" opacity=".16"/>`);
    } else if (variant === 'diag') {
      cells.push(`<polygon points="${x},${y + size} ${x},${y + 14} ${x + 14},${y} ${x + size},${y} ${x + size},${y + size}" fill="${pal.accent}" opacity=".45"/>`);
      cells.push(`<circle cx="${x + size / 2}" cy="${y + size / 2}" r="15" fill="#07090E" stroke="#F4EFE6" stroke-opacity=".6" stroke-width="1.3"/>`);
    }
  });
  return `
    <g clip-path="url(#${p}-clip-art)">
      ${cells.join('')}
      <circle cx="322" cy="330" r="30" fill="#07090E" opacity=".82"/>
      <circle cx="322" cy="330" r="30" fill="none" stroke="${pal.accent}" stroke-width="1.5"/>
      <circle cx="322" cy="330" r="9" fill="${pal.accent2}"/>
    </g>`;
}

const ART_BUILDERS = {
  orbit: artOrbit,
  rays: artRays,
  columns: artColumns,
  halftone: artHalftone,
  split: artSplit,
  grid: artGrid
};

/* ------------------------------------------------------------------ */
/* Composition complète                                                */
/* ------------------------------------------------------------------ */

function resolvePalette(comic, categories) {
  const list = Array.isArray(categories)
    ? categories
    : categories instanceof Map
      ? [...categories.values()]
      : categories?.categories || [];

  const category =
    list.find((item) => (comic.categories || []).includes(item.id)) ||
    list[0] || {
      accent: '#FF6A3D',
      accent_secondary: '#F5C542',
      deep: '#1B0D09',
      short_name: 'Marvel'
    };

  return {
    accent: category.accent || '#FF6A3D',
    accent2: category.accent_secondary || '#F5C542',
    deep: category.deep || '#1B0D09',
    shortName: category.short_name || category.name || 'Marvel'
  };
}

function buildSvg(comic, categories) {
  const pal = resolvePalette(comic, categories);
  const template = pickTemplate(comic);
  const p = `cv${++coverSequence}`;
  const drawArt = ART_BUILDERS[template] || artOrbit;

  const rawTitle = comic.cover_title || comic.title_fr || 'Sans titre';
  const lines = wrapCoverTitle(rawTitle, 14, 3);
  const subtitle = comic.cover_subtitle ? String(comic.cover_subtitle) : '';

  const longest = Math.max(...lines.map((line) => line.length), 1);
  let fontSize = Math.floor(344 / (longest * 0.62));
  fontSize = Math.max(28, Math.min(56, fontSize));
  if (lines.length >= 3) fontSize = Math.min(fontSize, 40);

  const lineHeight = Math.round(fontSize * 1.02);
  const hasSubtitle = Boolean(subtitle);
  const titleBottom = hasSubtitle ? 486 : 504;
  const firstBaseline = titleBottom - (lines.length - 1) * lineHeight;
  const eyebrowY = Math.max(374, firstBaseline - Math.round(fontSize * 0.98) - 16);

  const eyebrow = String(comic.author?.[0] || pal.shortName || 'MARVEL ARCHIVE').toUpperCase();
  const statusMark =
    comic.data_status === 'local'
      ? 'LOCAL'
      : comic.data_status === 'verified'
        ? 'ARCHIVE'
        : comic.data_status === 'shared'
          ? 'PARTAGÉ'
          : 'DÉMO';
  const year = Number.isFinite(Number(comic.original_year)) && Number(comic.original_year) > 0 ? String(comic.original_year) : 'À VÉRIFIER';
  const footerLeft = comic.edition_type === 'french_edition' ? 'ÉDITION FRANÇAISE · À VÉRIFIER' : `${pal.shortName.toUpperCase()} · ${year}`;
  const orderLabel = comic.in_reading_path !== false && Number.isFinite(Number(comic.reading_order))
    ? `REPÈRE ${comic.reading_order}`
    : 'HORS PARCOURS';

  const titleSvg = lines
    .map((line, index) => {
      const y = firstBaseline + index * lineHeight;
      return `<text x="28" y="${y}" font-family="Inter, sans-serif" font-weight="700" font-size="${fontSize}" fill="#F4EFE6" letter-spacing="-1">${escapeHtml(line)}</text>`;
    })
    .join('');

  const subtitleSvg = hasSubtitle
    ? `<text x="30" y="${titleBottom + 25}" font-family="Inter, sans-serif" font-weight="600" font-size="17" letter-spacing="0.2" fill="#F4EFE6" fill-opacity=".78">${escapeHtml(subtitle)}</text>`
    : '';

  return `
  <svg viewBox="0 0 400 600" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${p}-bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${pal.deep}"/>
        <stop offset="0.55" stop-color="#0A0D14"/>
        <stop offset="1" stop-color="#06080C"/>
      </linearGradient>
      <radialGradient id="${p}-glow" cx="0.76" cy="0.2" r="0.82">
        <stop offset="0" stop-color="${pal.accent}" stop-opacity=".5"/>
        <stop offset="0.55" stop-color="${pal.accent}" stop-opacity=".08"/>
        <stop offset="1" stop-color="${pal.accent}" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="${p}-accent" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stop-color="${pal.accent}"/>
        <stop offset="1" stop-color="${pal.accent2}"/>
      </linearGradient>
      <pattern id="${p}-dots" width="9" height="9" patternUnits="userSpaceOnUse">
        <circle cx="2.2" cy="2.2" r="1.35" fill="${pal.accent}"/>
      </pattern>
      <pattern id="${p}-dots-dark" width="9" height="9" patternUnits="userSpaceOnUse">
        <circle cx="2.2" cy="2.2" r="1.5" fill="#07090E"/>
      </pattern>
      <clipPath id="${p}-clip-art">
        <rect x="0" y="58" width="400" height="306"/>
      </clipPath>
      <linearGradient id="${p}-scrim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#06080C" stop-opacity="0"/>
        <stop offset="0.5" stop-color="#06080C" stop-opacity=".7"/>
        <stop offset="1" stop-color="#06080C" stop-opacity=".97"/>
      </linearGradient>
    </defs>

    <rect width="400" height="600" fill="url(#${p}-bg)"/>
    <rect width="400" height="600" fill="url(#${p}-glow)"/>
    <text x="384" y="342" text-anchor="end" font-family="Inter, sans-serif" font-weight="800" font-size="190" letter-spacing="-8" fill="#FFFFFF" fill-opacity=".045">${escapeHtml(String(comic.reading_order ?? '—'))}</text>
    ${drawArt(p, pal)}
    <rect y="270" width="400" height="330" fill="url(#${p}-scrim)"/>

    <!-- Bandeau supérieur -->
    <text x="28" y="36" font-family="Inter, sans-serif" font-weight="700" font-size="9.5" letter-spacing="2.6" fill="#F1F4F9" fill-opacity=".74">MARVEL ARCHIVE</text>
    <text x="372" y="36" text-anchor="end" font-family="Inter, sans-serif" font-weight="800" font-size="9.5" letter-spacing="2.6" fill="${pal.accent2}">${statusMark}</text>
    <line x1="28" y1="48" x2="372" y2="48" stroke="#FFFFFF" stroke-opacity=".14" stroke-width="1"/>

    <!-- Bloc titre -->
    <text x="29" y="${eyebrowY}" font-family="Inter, sans-serif" font-weight="800" font-size="10.5" letter-spacing="2.8" fill="${pal.accent2}">${escapeHtml(eyebrow)}</text>
    ${titleSvg}
    ${subtitleSvg}

    <!-- Pied de couverture -->
    <line x1="28" y1="532" x2="372" y2="532" stroke="#FFFFFF" stroke-opacity=".14" stroke-width="1"/>
    <text x="28" y="553" font-family="Inter, sans-serif" font-weight="700" font-size="8.5" letter-spacing="1.8" fill="#F1F4F9" fill-opacity=".62">${escapeHtml(footerLeft)}</text>
    <text x="372" y="553" text-anchor="end" font-family="Inter, sans-serif" font-weight="700" font-size="8.5" letter-spacing="1.8" fill="#F1F4F9" fill-opacity=".42">${escapeHtml(orderLabel)}</text>
  </svg>`;
}

/**
 * Retourne le markup de couverture d'un comic.
 * @param {object} comic
 * @param {object|Array} stateOrCategories - état applicatif ou liste de catégories
 * @param {{ size?: 'card'|'hero'|'thumb', className?: string }} options
 */
export function renderCover(comic, stateOrCategories, { size = 'card', className = '' } = {}) {
  const categories = Array.isArray(stateOrCategories)
    ? stateOrCategories
    : stateOrCategories?.categories || [];
  const coverPath = String(comic.cover || '').trim();
  const alt = `Couverture de ${comic.title_fr}`;
  const extra = className ? ` ${className}` : '';

  if (coverPath) {
    const fallback = buildSvg(comic, categories);
    return `<div class="cover cover--${size}${extra}" data-cover-wrap="${escapeAttr(comic.id)}">
      <img class="cover__img js-cover-img" src="${escapeAttr(coverPath)}" alt="${escapeAttr(alt)}" loading="lazy" decoding="async" data-cover-id="${escapeAttr(comic.id)}">
      <div class="cover__fallback" hidden>${fallback}</div>
    </div>`;
  }

  return `<div class="cover cover--${size} cover--generated${extra}" role="img" aria-label="${escapeAttr(alt)}">${buildSvg(comic, categories)}</div>`;
}
