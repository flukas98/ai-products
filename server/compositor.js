// Builds the final slide: AI background + REAL product photo + REAL logo + brand typography.
// Compositing the original product/logo files keeps packaging and labels 100% accurate,
// which free image models cannot guarantee.
import sharp from 'sharp';

export const SIZES = {
  feed: { width: 1080, height: 1350 },  // 4:5 image / carousel
  tall: { width: 1080, height: 1920 },  // 9:16 story / reel
};
export const sizeFor = (format) => (format === 'story' || format === 'reel' ? SIZES.tall : SIZES.feed);

const FONT = "'Montserrat', 'Segoe UI', 'Helvetica Neue', Arial, sans-serif";

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' }[c]));
const isHex = (c) => typeof c === 'string' && /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.test(c.trim());
const hex = (c, d) => (isHex(c) ? c.trim() : d);

function luminance(h) {
  let x = h.replace('#', '');
  if (x.length === 3) x = x.split('').map((c) => c + c).join('');
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
const textOn = (bg) => (luminance(bg) > 0.45 ? '#111111' : '#ffffff');

function wrap(text, maxChars) {
  const words = String(text || '').trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > maxChars && line) { lines.push(line); line = w; }
    else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

export function brandPalette(colors = {}) {
  const dark = hex(colors.dark, '#0b0f19');
  const accent = hex(colors.accent, hex(colors.primary, '#f97316'));
  return { primary: hex(colors.primary, '#1f2937'), dark, accent, accentText: textOn(accent), light: hex(colors.light, '#ffffff') };
}

async function productLayer(productPath, boxW, boxH) {
  const meta = await sharp(productPath).metadata();
  const hasAlpha = !!meta.hasAlpha;
  if (hasAlpha) {
    let img;
    try {
      // trim transparent margins so the product sits tight in its box
      img = await sharp(await sharp(productPath).trim({ threshold: 1 }).png().toBuffer()).resize(boxW, boxH, { fit: 'inside' }).png().toBuffer();
    } catch {
      img = await sharp(productPath).resize(boxW, boxH, { fit: 'inside' }).png().toBuffer();
    }
    const { width, height } = await sharp(img).metadata();
    const shadow = await sharp(img).ensureAlpha().linear([0, 0, 0, 0.45], [0, 0, 0, 0]).blur(22).png().toBuffer();
    return { width, height, parts: [{ input: shadow, dx: 0, dy: 28 }, { input: img, dx: 0, dy: 0 }] };
  }
  // Opaque photo: present it on a clean rounded card so it looks intentional.
  const pad = 28;
  const img = await sharp(productPath).resize(boxW - pad * 2, boxH - pad * 2, { fit: 'inside' }).png().toBuffer();
  const { width: iw, height: ih } = await sharp(img).metadata();
  const cw = iw + pad * 2, ch = ih + pad * 2;
  const card = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="36" fill="#ffffff"/></svg>`);
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${iw}" height="${ih}"><rect width="${iw}" height="${ih}" rx="18" fill="#fff"/></svg>`);
  const rounded = await sharp(img).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const cardImg = await sharp(card).composite([{ input: rounded, left: pad, top: pad }]).png().toBuffer();
  const shadowSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}"><rect width="${cw}" height="${ch}" rx="36" fill="#000" fill-opacity="0.35"/></svg>`);
  const shadow = await sharp(shadowSvg).blur(24).png().toBuffer();
  return { width: cw, height: ch, parts: [{ input: shadow, dx: 0, dy: 26 }, { input: cardImg, dx: 0, dy: 0 }] };
}

async function logoLayer(logoPath, maxW, maxH) {
  const img = await sharp(logoPath).resize(maxW, maxH, { fit: 'inside' }).png().toBuffer();
  const { width, height } = await sharp(img).metadata();
  const px = 22, py = 16;
  const w = width + px * 2, h = height + py * 2;
  const pill = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${Math.min(h / 2, 28)}" fill="#ffffff" fill-opacity="0.92"/></svg>`);
  return sharp(pill).composite([{ input: img, left: px, top: py }]).png().toBuffer();
}

/**
 * Compose one slide.
 * @returns {Promise<{bgLayer:Buffer, overlay:Buffer, final:Buffer}>} bg+product layer, text/logo overlay (transparent), and the flattened PNG
 */
export async function composeSlide({ background, format, slide, colors, logoPath, productPath, index, total, placement }) {
  const { width: W, height: H } = sizeFor(format);
  const tall = H > W * 1.5;
  const pal = brandPalette(colors);
  const pad = 72;
  const safeTop = tall ? 180 : pad;      // keep clear of Instagram story/reel UI
  const safeBottom = tall ? 300 : pad;
  const layout = slide.layout || 'full-bleed';

  // ---- background + product
  const bg = await sharp(background).resize(W, H, { fit: 'cover', position: 'attention' }).png().toBuffer();
  const bgComposites = [];
  if (productPath && placement === 'overlay' && layout === 'hero-product') {
    const boxW = Math.round(W * 0.66);
    const boxH = Math.round(H * (tall ? 0.36 : 0.4));
    const prod = await productLayer(productPath, boxW, boxH);
    const left = Math.round((W - prod.width) / 2);
    const top = Math.round(safeTop + (tall ? 90 : 70));
    for (const p of prod.parts) bgComposites.push({ input: p.input, left: left + p.dx, top: top + p.dy });
  }
  const bgLayer = bgComposites.length ? await sharp(bg).composite(bgComposites).png().toBuffer() : bg;

  // ---- text block (measured from the bottom up)
  const textFocus = layout === 'text-focus';
  const hSize = Math.round((tall ? 88 : 76) * (textFocus ? 1.12 : 1));
  const sSize = tall ? 40 : 36;
  const hLines = wrap(slide.headline, Math.floor((W - pad * 2) / (hSize * 0.58)));
  const sLines = wrap(slide.subtext, Math.floor((W - pad * 2) / (sSize * 0.52)));
  const cta = (slide.cta || '').trim();
  const ctaH = cta ? 76 : 0;
  const blockH = 14 + 28 + hLines.length * hSize * 1.08 + (sLines.length ? 24 + sLines.length * sSize * 1.3 : 0) + (cta ? 36 + ctaH : 0);
  let y = textFocus ? Math.round((H - blockH) / 2 + (tall ? 40 : 30)) : Math.round(H - safeBottom - blockH);

  const svg = [];
  svg.push(`<defs><linearGradient id="scrim" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="${pal.dark}" stop-opacity="0"/>
    <stop offset="0.45" stop-color="${pal.dark}" stop-opacity="0.35"/>
    <stop offset="1" stop-color="${pal.dark}" stop-opacity="0.92"/></linearGradient></defs>`);
  if (textFocus) svg.push(`<rect width="${W}" height="${H}" fill="${pal.dark}" fill-opacity="0.5"/>`);
  const scrimTop = Math.max(0, y - 260);
  svg.push(`<rect x="0" y="${scrimTop}" width="${W}" height="${H - scrimTop}" fill="url(#scrim)"/>`);

  svg.push(`<rect x="${pad}" y="${y}" width="84" height="10" rx="5" fill="${pal.accent}"/>`);
  y += 14 + 28;
  for (const line of hLines) {
    y += hSize;
    svg.push(`<text x="${pad}" y="${y}" font-family="${FONT}" font-weight="800" font-size="${hSize}" fill="#ffffff" letter-spacing="-1">${esc(line)}</text>`);
    y += hSize * 0.08;
  }
  if (sLines.length) {
    y += 24;
    for (const line of sLines) {
      y += sSize;
      svg.push(`<text x="${pad}" y="${y}" font-family="${FONT}" font-weight="500" font-size="${sSize}" fill="#ffffff" fill-opacity="0.92">${esc(line)}</text>`);
      y += sSize * 0.3;
    }
  }
  if (cta) {
    y += 36;
    const ctaW = Math.min(W - pad * 2, Math.round(cta.length * 19 + 80));
    svg.push(`<rect x="${pad}" y="${y}" width="${ctaW}" height="${ctaH}" rx="${ctaH / 2}" fill="${pal.accent}"/>`);
    svg.push(`<text x="${pad + ctaW / 2}" y="${y + ctaH / 2 + 12}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="34" fill="${pal.accentText}">${esc(cta)}</text>`);
  }
  if (total > 1) {
    const label = `${index + 1}/${total}`;
    svg.push(`<rect x="${W - pad - 110}" y="${safeTop}" width="110" height="56" rx="28" fill="#000" fill-opacity="0.45"/>`);
    svg.push(`<text x="${W - pad - 55}" y="${safeTop + 38}" text-anchor="middle" font-family="${FONT}" font-weight="700" font-size="28" fill="#fff">${label}</text>`);
  }
  const textSvg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">${svg.join('')}</svg>`);

  const overlayParts = [{ input: textSvg, left: 0, top: 0 }];
  if (logoPath) overlayParts.push({ input: await logoLayer(logoPath, 230, 84), left: pad, top: safeTop });
  const overlay = await sharp({ create: { width: W, height: H, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite(overlayParts).png().toBuffer();

  const final = await sharp(bgLayer).composite([{ input: overlay }]).png().toBuffer();
  return { bgLayer, overlay, final };
}
