import { useEffect, useRef } from 'react';

interface MetalSpark {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  vx: number;
  vy: number;
  life: number;
  decay: number;
  gravity: number;
  width: number;
}

interface ScratchMark {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  life: number;
}

export function CustomCursor() {
  const pointerRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<number | null>(null);
  const trailCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (
      !window.matchMedia('(pointer: fine)').matches ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }

    const pointerEl = pointerRef.current;
    const canvas = trailCanvasRef.current;
    if (!pointerEl || !canvas) return;

    const context = canvas.getContext('2d');
    if (!context) return;

    document.documentElement.classList.add('has-cinematic-cursor');

    const resizeCanvas = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(window.innerWidth * ratio);
      canvas.height = Math.floor(window.innerHeight * ratio);
      canvas.style.width = `${window.innerWidth}px`;
      canvas.style.height = `${window.innerHeight}px`;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    resizeCanvas();
    window.addEventListener('resize', resizeCanvas, { passive: true });

    let mouseX = -100;
    let mouseY = -100;
    let visible = false;
    let interactive = false;
    let lastPointerX: number | null = null;
    let lastPointerY: number | null = null;
    let tabHidden = document.hidden;

    const sparks: MetalSpark[] = [];
    const scratches: ScratchMark[] = [];

    const spawnScratchSparks = (
      x: number,
      y: number,
      dx: number,
      dy: number,
      distance: number
    ) => {
      const moveAngle = Math.atan2(dy, dx);
      // Sparks eject backward/tangentially off the scratch angle
      const ejectBase = moveAngle + Math.PI;
      const count = Math.min(4, Math.max(1, Math.floor(distance / 6)));

      for (let i = 0; i < count; i += 1) {
        if (sparks.length >= 55) sparks.shift();
        const spread = (Math.random() - 0.5) * 1.15;
        const angle = ejectBase + spread;
        const speed =
          1.6 + Math.min(8.5, distance * 0.28) * (0.45 + Math.random() * 0.8);

        sparks.push({
          x,
          y,
          prevX: x,
          prevY: y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.55 - Math.random() * 0.7,
          life: 0.85 + Math.random() * 0.15,
          decay: 0.032 + Math.random() * 0.03,
          gravity: 0.2 + Math.random() * 0.14,
          width: 0.75 + Math.random() * 0.75,
        });
      }
    };

    const render = () => {
      if (!tabHidden) {
        pointerEl.style.transform = `translate3d(${mouseX - 2}px, ${mouseY - 2}px, 0)`;

        if (sparks.length > 0 || scratches.length > 0) {
          context.clearRect(0, 0, window.innerWidth, window.innerHeight);
          context.globalCompositeOperation = 'lighter';
          context.lineCap = 'round';

          // Hot scratch streaks right under the cursor tip
          for (let i = scratches.length - 1; i >= 0; i -= 1) {
            const s = scratches[i];
            s.life *= 0.72;
            if (s.life < 0.04) {
              scratches.splice(i, 1);
              continue;
            }
            context.beginPath();
            context.moveTo(s.x1, s.y1);
            context.lineTo(s.x2, s.y2);
            context.lineWidth = 1.1;
            context.strokeStyle = `rgba(255, 224, 150, ${s.life * 0.52})`;
            context.stroke();
          }

          // Flying metallic sparks with gravity, drag, and heat-to-amber cooling
          for (let i = sparks.length - 1; i >= 0; i -= 1) {
            const p = sparks[i];
            p.prevX = p.x;
            p.prevY = p.y;
            p.vx *= 0.955;
            p.vy = p.vy * 0.955 + p.gravity;
            p.x += p.vx;
            p.y += p.vy;
            p.life -= p.decay;

            if (p.life <= 0.03) {
              sparks.splice(i, 1);
              continue;
            }

            // Outer warm ember halo (fast additive stroke without expensive shadowBlur)
            context.beginPath();
            context.moveTo(p.prevX, p.prevY);
            context.lineTo(p.x, p.y);
            context.lineWidth = p.width * 2.5;
            context.strokeStyle = `rgba(255, 110, 24, ${p.life * 0.34})`;
            context.stroke();

            // Hot spark core (white-gold while fresh, cooling to bright orange)
            context.beginPath();
            context.moveTo(p.prevX, p.prevY);
            context.lineTo(p.x, p.y);
            context.lineWidth = p.width;
            context.strokeStyle =
              p.life > 0.55
                ? `rgba(255, 246, 214, ${p.life * 0.95})`
                : `rgba(255, 158, 48, ${p.life * 0.9})`;
            context.stroke();
          }

          context.globalCompositeOperation = 'source-over';
        } else {
          context.clearRect(0, 0, window.innerWidth, window.innerHeight);
        }
      }

      frameRef.current = window.requestAnimationFrame(render);
    };

    const handlePointerMove = (event: PointerEvent) => {
      mouseX = event.clientX;
      mouseY = event.clientY;

      const target = event.target as HTMLElement | null;
      const nextInteractive = Boolean(
        target?.closest(
          'a, button, [role="button"], input, textarea, select, .project-card-item'
        )
      );

      if (lastPointerX !== null && lastPointerY !== null) {
        const dx = mouseX - lastPointerX;
        const dy = mouseY - lastPointerY;
        const distance = Math.hypot(dx, dy);

        if (distance > 1.8) {
          if (scratches.length >= 16) scratches.shift();
          scratches.push({
            x1: lastPointerX,
            y1: lastPointerY,
            x2: mouseX,
            y2: mouseY,
            life: 1,
          });
          spawnScratchSparks(mouseX, mouseY, dx, dy, distance);
        }
      }

      lastPointerX = mouseX;
      lastPointerY = mouseY;

      if (nextInteractive !== interactive) {
        interactive = nextInteractive;
        pointerEl.classList.toggle('cursor-pointer-active', interactive);
      }

      if (!visible) {
        visible = true;
        pointerEl.classList.add('cursor-visible');
        canvas.classList.add('cursor-visible');
      }
    };

    const handlePointerLeave = () => {
      visible = false;
      lastPointerX = null;
      lastPointerY = null;
      pointerEl.classList.remove('cursor-visible');
      canvas.classList.remove('cursor-visible');
    };

    const handlePointerDown = () => {
      pointerEl.classList.add('cursor-pointer-pressed');
      // Compact metal-strike spark burst from pointer tip
      for (let i = 0; i < 9; i += 1) {
        if (sparks.length >= 55) sparks.shift();
        const angle = (i / 9) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
        const speed = 2.0 + Math.random() * 3.4;
        sparks.push({
          x: mouseX,
          y: mouseY,
          prevX: mouseX,
          prevY: mouseY,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 0.9,
          life: 0.78 + Math.random() * 0.2,
          decay: 0.042 + Math.random() * 0.025,
          gravity: 0.22,
          width: 0.75 + Math.random() * 0.65,
        });
      }
    };

    const handlePointerUp = () => {
      pointerEl.classList.remove('cursor-pointer-pressed');
    };

    const handleVisibility = () => {
      tabHidden = document.hidden;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', handlePointerLeave);
    window.addEventListener('pointerdown', handlePointerDown, { passive: true });
    window.addEventListener('pointerup', handlePointerUp, { passive: true });
    document.addEventListener('visibilitychange', handleVisibility);
    frameRef.current = window.requestAnimationFrame(render);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      document.documentElement.removeEventListener('mouseleave', handlePointerLeave);
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointerup', handlePointerUp);
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('resize', resizeCanvas);
      document.documentElement.classList.remove('has-cinematic-cursor');
      if (frameRef.current !== null) {
        window.cancelAnimationFrame(frameRef.current);
      }
    };
  }, []);

  return (
    <>
      <canvas ref={trailCanvasRef} aria-hidden="true" className="cinematic-cursor-trail" />
      <div ref={pointerRef} aria-hidden="true" className="cinematic-cursor-pointer">
        <svg
          width="24"
          height="24"
          viewBox="0 0 24 24"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="block h-6 w-6"
        >
          <path
            d="M2.5 2.5L2.5 19.5L7.1 14.9L10.3 21.3L12.7 20.1L9.5 13.7L16.2 13.7L2.5 2.5Z"
            fill="#050507"
            stroke="#FFFFFF"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    </>
  );
}
