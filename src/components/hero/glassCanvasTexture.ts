import * as THREE from 'three';

export interface PanelDrawState {
  pillHovered: boolean;
  isPortrait: boolean;
  scaleS: number;
}

export interface NavDrawState {
  hoveredLink: 'photography' | 'reels' | 'about' | 'book' | null;
  scaleS: number;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export interface DomRectBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PanelDomMetrics {
  eyebrow: DomRectBox & { fontSize: number; letterSpacing: number; text: string };
  headline: DomRectBox & { fontSize: number; lineHeight: number; lines: [string, string] };
  subcopy: DomRectBox & { fontSize: number; lineHeight: number; lines: [string, string] };
  pill: DomRectBox & { fontSize: number; label: string };
  footLeft: DomRectBox & { fontSize: number; label: string };
  footRight: DomRectBox & { fontSize: number; label: string };
}

export interface NavDomMetrics {
  brand: DomRectBox & { fontSize: number; label: string };
  links: Array<DomRectBox & { key: 'photography' | 'reels' | 'about'; label: string; fontSize: number }>;
  book: DomRectBox & { fontSize: number; label: string };
}

export interface GlassCanvasTextures {
  panelTexture: THREE.CanvasTexture;
  navTexture: THREE.CanvasTexture;
  drawPanel: (w: number, h: number, dpr: number, state: PanelDrawState) => PanelDomMetrics | null;
  drawNav: (w: number, h: number, dpr: number, state: NavDrawState) => NavDomMetrics | null;
  dispose: () => void;
}

export function createGlassCanvasTextures(
  bgImageUrl: string,
  portraitImageUrl: string,
  maxAnisotropy: number,
  onImagesLoaded: () => void
): GlassCanvasTextures {
  const panelCanvas = document.createElement('canvas');
  const basePanelCanvas = document.createElement('canvas');
  const navCanvas = document.createElement('canvas');

  const panelTexture = new THREE.CanvasTexture(panelCanvas);
  panelTexture.colorSpace = THREE.SRGBColorSpace;
  panelTexture.anisotropy = maxAnisotropy;
  panelTexture.minFilter = THREE.LinearMipmapLinearFilter;
  panelTexture.magFilter = THREE.LinearFilter;

  const navTexture = new THREE.CanvasTexture(navCanvas);
  navTexture.colorSpace = THREE.SRGBColorSpace;
  navTexture.anisotropy = maxAnisotropy;
  navTexture.minFilter = THREE.LinearMipmapLinearFilter;
  navTexture.magFilter = THREE.LinearFilter;

  let bgImg: HTMLImageElement | null = null;
  let portraitImg: HTMLImageElement | null = null;
  let imageVersion = 0;
  let cachedKey = '';

  const loadImg = (url: string, assign: (img: HTMLImageElement) => void) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      assign(img);
      imageVersion += 1;
      onImagesLoaded();
    };
    img.src = url;
  };

  loadImg(bgImageUrl, (img) => {
    bgImg = img;
  });
  loadImg(portraitImageUrl, (img) => {
    portraitImg = img;
  });

  const ensureBasePanelComposite = (
    w: number,
    h: number,
    renderDpr: number,
    pw: number,
    ph: number,
    isPortrait: boolean
  ) => {
    const key = `${pw}x${ph}:${isPortrait ? 1 : 0}:${imageVersion}`;
    if (key === cachedKey) return;
    cachedKey = key;

    basePanelCanvas.width = pw;
    basePanelCanvas.height = ph;
    const bctx = basePanelCanvas.getContext('2d');
    if (!bctx) return;

    bctx.save();
    bctx.scale(renderDpr, renderDpr);
    bctx.clearRect(0, 0, w, h);

    // 1. Draw Preetham's atmospheric crimson backdrop across the shards matching the site theme
    if (bgImg && bgImg.naturalWidth > 0) {
      bctx.save();
      bctx.globalAlpha = 0.88;
      if (isPortrait) {
        const areaTop = h * 0.28;
        const areaH = h - areaTop;
        const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
        const boxAspect = w / Math.max(1, areaH);
        const drawW = boxAspect > imgAspect ? w : areaH * imgAspect;
        const drawH = boxAspect > imgAspect ? w / imgAspect : areaH;
        const dx = w * 0.5 - drawW * 0.72;
        const dy = areaTop + (areaH - drawH) * 0.2;
        bctx.drawImage(bgImg, dx, dy, drawW, drawH);
      } else {
        const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
        const boxAspect = w / Math.max(1, h);
        const drawW = boxAspect > imgAspect ? w : h * imgAspect;
        const drawH = boxAspect > imgAspect ? w / imgAspect : h;
        const dx = w - drawW;
        const dy = (h - drawH) * 0.35;
        bctx.drawImage(bgImg, dx, dy, drawW, drawH);
      }
      bctx.restore();
    }

    // 2. Draw Preetham's cutout portrait clearly on the right shards (or lower-center shards on portrait)
    if (portraitImg && portraitImg.naturalWidth > 0) {
      bctx.save();
      bctx.globalAlpha = 0.98;
      if (isPortrait) {
        const areaTop = h * 0.38;
        const areaH = h - areaTop;
        const imgAspect = portraitImg.naturalWidth / portraitImg.naturalHeight;
        const boxAspect = w / Math.max(1, areaH);
        const drawW = boxAspect > imgAspect ? w : areaH * imgAspect;
        const drawH = boxAspect > imgAspect ? w / imgAspect : areaH;
        const dx = w * 0.5 - drawW * 0.755;
        const dy = areaTop + (areaH - drawH) * 0.08;
        bctx.drawImage(portraitImg, dx, dy, drawW, drawH);
      } else {
        const imgAspect = portraitImg.naturalWidth / portraitImg.naturalHeight;
        const boxAspect = w / Math.max(1, h);
        const drawW = boxAspect > imgAspect ? w : h * imgAspect;
        const drawH = boxAspect > imgAspect ? w / imgAspect : h;
        const dx = w - drawW;
        const dy = (h - drawH) * 0.16;
        bctx.drawImage(portraitImg, dx, dy, drawW, drawH);
      }
      bctx.restore();
    }

    // 3. Light atmospheric readability gradient (keeps crimson glow intact & copy crisp)
    const scrim = isPortrait
      ? bctx.createLinearGradient(0, 0, 0, h * 0.58)
      : bctx.createLinearGradient(0, 0, w * 0.62, 0);
    scrim.addColorStop(0, 'rgba(7, 7, 10, 0.56)');
    scrim.addColorStop(0.55, 'rgba(7, 7, 10, 0.24)');
    scrim.addColorStop(1, 'rgba(7, 7, 10, 0)');
    bctx.fillStyle = scrim;
    bctx.fillRect(0, 0, w, h);

    // Subtle bottom fade so footer labels read cleanly
    const botScrim = bctx.createLinearGradient(0, h * 0.84, 0, h);
    botScrim.addColorStop(0, 'rgba(7, 7, 10, 0)');
    botScrim.addColorStop(1, 'rgba(7, 7, 10, 0.42)');
    bctx.fillStyle = botScrim;
    bctx.fillRect(0, h * 0.84, w, h * 0.16);

    bctx.restore();
  };

  const drawPanel = (
    w: number,
    h: number,
    dpr: number,
    state: PanelDrawState
  ): PanelDomMetrics | null => {
    const renderDpr = Math.min(1.5, Math.max(dpr, 1.25));
    const pw = Math.max(1, Math.round(w * renderDpr));
    const ph = Math.max(1, Math.round(h * renderDpr));

    if (panelCanvas.width !== pw || panelCanvas.height !== ph) {
      panelCanvas.width = pw;
      panelCanvas.height = ph;
    }

    const ctx = panelCanvas.getContext('2d');
    if (!ctx) return null;

    ensureBasePanelComposite(w, h, renderDpr, pw, ph, state.isPortrait);

    ctx.save();
    ctx.clearRect(0, 0, pw, ph);
    ctx.drawImage(basePanelCanvas, 0, 0);
    ctx.scale(renderDpr, renderDpr);

    const S = state.scaleS;
    const SText = state.isPortrait ? Math.max(S, 0.56) : Math.max(S, 0.48);

    // 4. Printed Panel Typography matching exact Facet layout metrics
    const padX = state.isPortrait ? w * 0.075 : w * 0.068;
    const eyebrowY = state.isPortrait ? h * 0.075 : h * 0.135;

    // Eyebrow
    const eyebrowSize = Math.max(9.5, 11 * SText);
    const eyebrowLetterSpacing = eyebrowSize * 0.2;
    ctx.font = `500 ${eyebrowSize}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
    ctx.textBaseline = 'top';
    ctx.textAlign = 'left';
    const eyebrowText = 'VISUAL STORYTELLER · PHOTOGRAPHER · VIDEO EDITOR';
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${eyebrowLetterSpacing.toFixed(2)}px`;
    }
    ctx.fillText(eyebrowText, padX, eyebrowY);
    const eyebrowW = ctx.measureText(eyebrowText).width;

    // Headline: Inter 500, min(7.8% panelW, 20% panelH), tracking -0.045em, leading 0.97, #dcdce0 -> #bdbdc3
    const headlineSize = state.isPortrait
      ? Math.min(w * 0.125, h * 0.095)
      : Math.min(w * 0.078, h * 0.2);
    const lineHeight = headlineSize * 0.97;
    const headY = eyebrowY + eyebrowSize + (state.isPortrait ? 12 : 26 * SText);

    ctx.font = `500 ${headlineSize}px "Inter", system-ui, sans-serif`;
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = `${(-headlineSize * 0.045).toFixed(2)}px`;
    }
    const headGrad = ctx.createLinearGradient(0, headY, 0, headY + lineHeight * 2);
    headGrad.addColorStop(0, '#dcdce0');
    headGrad.addColorStop(1, '#bdbdc3');
    ctx.fillStyle = headGrad;

    const headLines: [string, string] = ['Preetham', 'Kumar.'];
    ctx.fillText(headLines[0], padX, headY);
    ctx.fillText(headLines[1], padX, headY + lineHeight);
    const headW = Math.max(
      ctx.measureText(headLines[0]).width,
      ctx.measureText(headLines[1]).width
    );

    // Two-line subcopy (55% white)
    const subSize = Math.max(12, Math.min(20 * SText, w * 0.036));
    const subLeading = subSize * 1.48;
    const subY = headY + lineHeight * 2 + (state.isPortrait ? 12 : 24 * SText);
    const subLines: [string, string] = [
      'Nature, wildlife, birds, portraits, travel & landscapes.',
      'Cinematic reels and visual storytelling in the browser.',
    ];

    ctx.font = `400 ${subSize}px "Inter", system-ui, sans-serif`;
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '-0.01em';
    }
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fillText(subLines[0], padX, subY);
    ctx.fillText(subLines[1], padX, subY + subLeading);
    const subW = Math.max(
      ctx.measureText(subLines[0]).width,
      ctx.measureText(subLines[1]).width
    );

    // Primary pill ("Explore Work", turns #36d67e green on hover)
    const ctaY = subY + subLeading * 2 + (state.isPortrait ? 14 : 28 * SText);
    const pillW = Math.max(116, 136 * SText);
    const pillH = Math.max(36, 40 * SText);
    drawRoundedRectPath(ctx, padX, ctaY, pillW, pillH, 6);
    ctx.fillStyle = state.pillHovered ? '#36d67e' : '#e6e6eb';
    ctx.fill();

    const ctaFontSize = Math.max(12, 13.5 * SText);
    ctx.font = `500 ${ctaFontSize}px "Inter", system-ui, sans-serif`;
    if ('letterSpacing' in ctx) {
      (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
    }
    ctx.fillStyle = '#07070a';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'center';
    const pillLabel = 'Explore Work';
    ctx.fillText(pillLabel, padX + pillW * 0.5, ctaY + pillH * 0.52);

    // Bottom corner micro-labels (11*S px at 34% white)
    const footSize = Math.max(9.5, 11 * SText);
    const footY = h - (state.isPortrait ? 16 : 26 * SText);
    ctx.font = `500 ${footSize}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    ctx.textBaseline = 'bottom';
    ctx.textAlign = 'left';
    const footLeftLabel = '© Preetham Kumar';
    const footRightLabel = 'Photography · Reels';
    ctx.fillText(footLeftLabel, padX, footY);
    const footLeftW = ctx.measureText(footLeftLabel).width;
    ctx.textAlign = 'right';
    ctx.fillText(footRightLabel, w - padX, footY);
    const footRightW = ctx.measureText(footRightLabel).width;

    ctx.restore();
    panelTexture.needsUpdate = true;

    return {
      eyebrow: {
        x: padX,
        y: eyebrowY,
        w: Math.min(eyebrowW, w - padX * 2),
        h: eyebrowSize * 1.4,
        fontSize: eyebrowSize,
        letterSpacing: eyebrowLetterSpacing,
        text: eyebrowText,
      },
      headline: {
        x: padX,
        y: headY,
        w: headW,
        h: lineHeight * 2,
        fontSize: headlineSize,
        lineHeight,
        lines: headLines,
      },
      subcopy: {
        x: padX,
        y: subY,
        w: Math.min(subW, w - padX * 2),
        h: subLeading * 2,
        fontSize: subSize,
        lineHeight: subLeading,
        lines: subLines,
      },
      pill: {
        x: padX,
        y: ctaY,
        w: pillW,
        h: pillH,
        fontSize: ctaFontSize,
        label: pillLabel,
      },
      footLeft: {
        x: padX,
        y: footY - footSize * 1.3,
        w: footLeftW,
        h: footSize * 1.3,
        fontSize: footSize,
        label: footLeftLabel,
      },
      footRight: {
        x: w - padX - footRightW,
        y: footY - footSize * 1.3,
        w: footRightW,
        h: footSize * 1.3,
        fontSize: footSize,
        label: footRightLabel,
      },
    };
  };

  const drawNav = (
    w: number,
    h: number,
    dpr: number,
    state: NavDrawState
  ): NavDomMetrics | null => {
    const renderDpr = Math.max(dpr, 1.5);
    const nw = Math.max(1, Math.round(w * renderDpr));
    const nh = Math.max(1, Math.round(h * renderDpr));

    if (navCanvas.width !== nw || navCanvas.height !== nh) {
      navCanvas.width = nw;
      navCanvas.height = nh;
    }

    const ctx = navCanvas.getContext('2d');
    if (!ctx) return null;

    ctx.save();
    ctx.scale(renderDpr, renderDpr);
    ctx.clearRect(0, 0, w, h);

    const SText = Math.max(state.scaleS, 0.55);
    const padX = w < 640 ? w * 0.05 : w * 0.036;
    const midY = h * 0.5;
    const markSize = Math.max(14, 18 * SText);

    // Left square glass mark + "Preetham"
    drawRoundedRectPath(
      ctx,
      padX,
      midY - markSize * 0.5,
      markSize,
      markSize,
      Math.max(3, 4 * SText)
    );
    ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
    ctx.fill();

    const brandSize = Math.max(13, 15 * SText);
    ctx.font = `600 ${brandSize}px "Inter", system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const brandX = padX + markSize + Math.max(8, 12 * SText);
    ctx.fillText('Preetham', brandX, midY + 0.5);
    const brandW = ctx.measureText('Preetham').width;

    // Center links ("Photography · Reels · About") hidden on narrow mobile
    const linkMetrics: NavDomMetrics['links'] = [];
    if (w >= 540) {
      const linkSize = Math.max(11.5, 13.5 * SText);
      ctx.font = `500 ${linkSize}px "Inter", system-ui, sans-serif`;
      const items: Array<{ key: 'photography' | 'reels' | 'about'; label: string }> = [
        { key: 'photography', label: 'Photography' },
        { key: 'reels', label: 'Reels' },
        { key: 'about', label: 'About' },
      ];
      const gap = Math.max(20, 36 * SText);
      const widths = items.map((it) => ctx.measureText(it.label).width);
      const totalW = widths.reduce((a, b) => a + b, 0) + gap * (items.length - 1);
      let curX = w * 0.5 - totalW * 0.5;

      items.forEach((it, idx) => {
        ctx.fillStyle =
          state.hoveredLink === it.key
            ? 'rgba(255, 255, 255, 0.96)'
            : 'rgba(255, 255, 255, 0.6)';
        ctx.fillText(it.label, curX, midY + 0.5);
        linkMetrics.push({
          key: it.key,
          label: it.label,
          x: curX - 8,
          y: 0,
          w: widths[idx] + 16,
          h,
          fontSize: linkSize,
        });
        curX += widths[idx] + gap;
      });
    }

    // Right CTA ("Book via DM")
    const rightSize = Math.max(11.5, 13.5 * SText);
    ctx.font = `500 ${rightSize}px "Inter", system-ui, sans-serif`;
    ctx.textAlign = 'right';
    ctx.fillStyle =
      state.hoveredLink === 'book'
        ? 'rgba(255, 255, 255, 0.98)'
        : 'rgba(255, 255, 255, 0.72)';
    const bookLabel = 'Book via DM';
    ctx.fillText(bookLabel, w - padX, midY + 0.5);
    const bookW = ctx.measureText(bookLabel).width;

    ctx.restore();
    navTexture.needsUpdate = true;

    return {
      brand: {
        x: padX,
        y: 0,
        w: markSize + Math.max(8, 12 * SText) + brandW,
        h,
        fontSize: brandSize,
        label: 'Preetham',
      },
      links: linkMetrics,
      book: {
        x: w - padX - bookW - 10,
        y: 0,
        w: bookW + 14,
        h,
        fontSize: rightSize,
        label: bookLabel,
      },
    };
  };

  return {
    panelTexture,
    navTexture,
    drawPanel,
    drawNav,
    dispose: () => {
      panelTexture.dispose();
      navTexture.dispose();
    },
  };
}
