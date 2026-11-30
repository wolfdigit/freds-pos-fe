import { useEffect, useRef, useState } from 'react';
import { cn } from '@/utils/cn';

interface SpoilerTextProps {
  /** 區分不同資料來源（例如 customerId），切換時自動重置回遮蔽狀態 */
  resetKey?: string | number;
  text: string;
  className?: string;
  /** 揭示後再次點擊是否可重新隱藏，預設 true */
  toggleable?: boolean;
}

interface StarParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  phase: number;
  speed: number;
  /** true = 四芒星亮點, false = 圓形微塵 */
  isSparkle: boolean;
}

function createParticle(width: number, height: number): StarParticle {
  const angle = Math.random() * Math.PI * 2;
  const drift = 0.06 + Math.random() * 0.14;
  const isSparkle = Math.random() < 0.22;
  return {
    x: Math.random() * Math.max(width, 1),
    y: Math.random() * Math.max(height, 1),
    vx: Math.cos(angle) * drift,
    vy: Math.sin(angle) * drift,
    size: isSparkle ? 1.5 + Math.random() * 1.6 : 0.7 + Math.random() * 1.1,
    phase: Math.random() * Math.PI * 2,
    speed: 0.035 + Math.random() * 0.075,
    isSparkle,
  };
}

function readParticleColor(el: HTMLElement): string {
  if (typeof window === 'undefined') return '228, 228, 231';
  const raw = getComputedStyle(el).getPropertyValue('--color-zinc-200').trim();
  const parts = raw.split(/\s+/).filter(Boolean);
  if (parts.length >= 3) {
    return `${parts[0]}, ${parts[1]}, ${parts[2]}`;
  }
  return '228, 228, 231';
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerRadius: number
) {
  const inner = outerRadius * 0.28;
  ctx.beginPath();
  ctx.moveTo(cx, cy - outerRadius);
  ctx.quadraticCurveTo(cx + inner, cy - inner, cx + outerRadius, cy);
  ctx.quadraticCurveTo(cx + inner, cy + inner, cx, cy + outerRadius);
  ctx.quadraticCurveTo(cx - inner, cy + inner, cx - outerRadius, cy);
  ctx.quadraticCurveTo(cx - inner, cy - inner, cx, cy - outerRadius);
  ctx.closePath();
  ctx.fill();
}

/**
 * 仿 Threads / iMessage「防劇透（隱形墨水）」星塵閃爍遮罩文字元件。
 * 預設將文字隱藏於動態閃爍的微粒星點之下，點擊（或按 Enter / Space）即可撥開顯示。
 */
export function SpoilerText({ resetKey, text, className, toggleable = true }: SpoilerTextProps) {
  const [revealed, setRevealed] = useState(false);
  const containerRef = useRef<HTMLSpanElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  // 當切換不同會員（resetKey）或文字內容改變時，重新回到防劇透遮蔽狀態
  useEffect(() => {
    setRevealed(false);
  }, [resetKey, text]);

  useEffect(() => {
    if (revealed) return;
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) {
      return;
    }

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let width = 0;
    let height = 0;
    let particles: StarParticle[] = [];
    let rgb = readParticleColor(container);

    const syncSizeAndParticles = () => {
      const rect = container.getBoundingClientRect();
      const nextWidth = Math.max(Math.ceil(rect.width), 24);
      const nextHeight = Math.max(Math.ceil(rect.height), 18);
      if (nextWidth === width && nextHeight === height && particles.length > 0) return;

      width = nextWidth;
      height = nextHeight;
      const dpr = typeof window !== 'undefined' ? Math.min(window.devicePixelRatio || 1, 2) : 1;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      rgb = readParticleColor(container);
      // 依面積決定星塵數量，維持像 Threads 防劇透一樣細密閃爍的質感
      const targetCount = Math.min(Math.max(Math.round((width * height) / 26), 28), 320);
      particles = Array.from({ length: targetCount }, () => createParticle(width, height));
    };

    const renderFrame = (advance: boolean) => {
      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        if (advance) {
          p.phase += p.speed;
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < -2) p.x = width + 2;
          else if (p.x > width + 2) p.x = -2;
          if (p.y < -2) p.y = height + 2;
          else if (p.y > height + 2) p.y = -2;
        }

        const wave = (Math.sin(p.phase) + 1) * 0.5; // 0 ~ 1
        // 讓亮點有明顯閃爍對比（部分微光、部分閃耀）
        const alpha = 0.14 + Math.pow(wave, 1.7) * 0.82;

        ctx.fillStyle = `rgba(${rgb}, ${alpha.toFixed(3)})`;
        if (p.isSparkle && wave > 0.55) {
          drawFourPointStar(ctx, p.x, p.y, p.size * (0.85 + wave * 0.55));
        } else {
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * (0.75 + wave * 0.35), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    };

    syncSizeAndParticles();
    renderFrame(false);

    let rafId = 0;
    let lastTick = 0;
    const tick = (now: number) => {
      // 控制在約 30fps 更新，兼顧絲滑星光閃爍感與 POS 長時間開啟的低耗能
      if (now - lastTick >= 32) {
        lastTick = now;
        renderFrame(true);
      }
      rafId = window.requestAnimationFrame(tick);
    };

    if (!prefersReducedMotion && typeof window !== 'undefined') {
      rafId = window.requestAnimationFrame(tick);
    }

    let resizeObserver: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      resizeObserver = new ResizeObserver(() => {
        syncSizeAndParticles();
        renderFrame(false);
      });
      resizeObserver.observe(container);
    }

    // 監聽深淺主題切換（html.light / html.dark），即時更新星塵顏色
    let themeObserver: MutationObserver | null = null;
    if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined') {
      themeObserver = new MutationObserver(() => {
        rgb = readParticleColor(container);
        renderFrame(false);
      });
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ['class'],
      });
    }

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      resizeObserver?.disconnect();
      themeObserver?.disconnect();
    };
  }, [revealed, text]);

  const handleActivate = () => {
    if (!revealed) {
      setRevealed(true);
    } else if (toggleable) {
      // 若使用者正在反白選取並複製備註文字，不觸發隱藏切換
      const selection = typeof window !== 'undefined' ? window.getSelection() : null;
      if (selection && selection.toString().length > 0) {
        return;
      }
      setRevealed(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLSpanElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleActivate();
    }
  };

  return (
    <span
      ref={containerRef}
      role="button"
      tabIndex={0}
      aria-expanded={revealed}
      aria-label={revealed ? '偏好與備註內容（點擊可重新隱藏）' : '防劇透隱藏內容，點擊顯示偏好與備註'}
      title={revealed ? (toggleable ? '點擊隱藏備註' : undefined) : '點擊顯示內容'}
      onClick={handleActivate}
      onKeyDown={handleKeyDown}
      data-spoiler-revealed={revealed ? 'true' : 'false'}
      className={cn(
        'relative inline-block max-w-full rounded px-1 -mx-1 py-0.5 -my-0.5 transition-colors duration-200 focus:outline-none focus-visible:ring-1 focus-visible:ring-cyan-400',
        revealed
          ? cn('select-text', toggleable && 'cursor-pointer hover:bg-zinc-800/40')
          : 'cursor-pointer select-none bg-zinc-800/65 hover:bg-zinc-700/65',
        className
      )}
    >
      <span
        aria-hidden={!revealed}
        className={cn(
          'block transition-all duration-300 ease-out',
          revealed
            ? 'opacity-100 blur-0 scale-100'
            : 'opacity-0 blur-[6px] scale-[0.99] pointer-events-none select-none'
        )}
      >
        {text}
      </span>

      {!revealed && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          data-testid="spoiler-star-canvas"
          className="pointer-events-none absolute inset-0 h-full w-full rounded"
        />
      )}
    </span>
  );
}
