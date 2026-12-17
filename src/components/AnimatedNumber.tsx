import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  computeFastForwardDuration,
  easeFastForward,
  formatFastForwardFrame,
  formatNumericSegment,
  parseFastForwardNumber,
  type NumberCountupSpeed,
} from '../lib/animatedNumber';

interface AnimatedNumberProps {
  value: number;
  prefix?: string;
  suffix?: string;
  decimals?: number;
  useGrouping?: boolean;
  isIndianGrouping?: boolean;
  durationMs?: number;
  speed?: NumberCountupSpeed;
  className?: string;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function isGlobalCountupEnabled(): boolean {
  if (typeof document === 'undefined') return true;
  return document.documentElement.dataset.numberCountup !== '0';
}

function getGlobalCountupSpeed(): NumberCountupSpeed {
  if (typeof document === 'undefined') return 'fast';
  const raw = document.documentElement.dataset.countupSpeed;
  if (raw === 'normal' || raw === 'cinematic') return raw;
  return 'fast';
}

/**
 * Reusable fast-forward numeric counter component.
 * Counts smoothly from 0 up to `value` when visible in the viewport.
 */
export function AnimatedNumber({
  value,
  prefix = '',
  suffix = '',
  decimals = 0,
  useGrouping = false,
  isIndianGrouping = false,
  durationMs,
  speed,
  className = '',
}: AnimatedNumberProps) {
  const spanRef = useRef<HTMLSpanElement | null>(null);
  const [display, setDisplay] = useState<string>(() => {
    const safeTarget = Number.isFinite(value) ? value : 0;
    if (prefersReducedMotion() || !isGlobalCountupEnabled() || safeTarget <= 0) {
      return `${prefix}${formatNumericSegment(safeTarget, { decimals, useGrouping, isIndianGrouping })}${suffix}`;
    }
    return `${prefix}${formatNumericSegment(0, { decimals, useGrouping, isIndianGrouping })}${suffix}`;
  });

  useEffect(() => {
    const safeTarget = Number.isFinite(value) ? value : 0;
    const finalText = `${prefix}${formatNumericSegment(safeTarget, {
      decimals,
      useGrouping,
      isIndianGrouping,
    })}${suffix}`;

    if (prefersReducedMotion() || !isGlobalCountupEnabled() || safeTarget <= 0) {
      setDisplay(finalText);
      return;
    }

    let rafId = 0;
    let started = false;
    const effectiveSpeed = speed || getGlobalCountupSpeed();
    const duration = durationMs ?? computeFastForwardDuration(safeTarget, effectiveSpeed);

    const runAnimation = () => {
      if (started) return;
      started = true;
      const startTime = performance.now();

      const tick = (now: number) => {
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        if (progress >= 1) {
          setDisplay(finalText);
          return;
        }
        const current = safeTarget * easeFastForward(progress);
        setDisplay(
          `${prefix}${formatNumericSegment(current, {
            decimals,
            useGrouping,
            isIndianGrouping,
          })}${suffix}`
        );
        rafId = window.requestAnimationFrame(tick);
      };

      rafId = window.requestAnimationFrame(tick);
    };

    const el = spanRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      runAnimation();
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          runAnimation();
        }
      },
      { threshold: 0.1 }
    );
    observer.observe(el);

    return () => {
      observer.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [value, prefix, suffix, decimals, useGrouping, isIndianGrouping, durationMs, speed]);

  return (
    <span ref={spanRef} data-animated-number="true" className={`tabular-nums ${className}`}>
      {display}
    </span>
  );
}

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'INPUT',
  'TEXTAREA',
  'SELECT',
  'OPTION',
  'CODE',
  'PRE',
  'SVG',
  'TIME',
]);

function isEligibleTextNode(node: Text): boolean {
  const parent = node.parentElement;
  if (!parent) return false;
  if (SKIP_TAGS.has(parent.tagName)) return false;
  if (
    parent.closest(
      '[data-no-countup="true"], [data-animated-number="true"], input, textarea, select, code, pre, svg'
    )
  ) {
    return false;
  }
  const raw = node.nodeValue ?? '';
  if (!/\d/.test(raw)) return false;
  return parseFastForwardNumber(raw) !== null;
}

/**
 * Site-wide observer hook that animates countable numbers across ALL pages in
 * fast-forward mode whenever a page mounts, updates asynchronously, or scrolls into view.
 */
export function useGlobalFastForwardNumbers(
  containerRef: RefObject<HTMLElement | null>,
  routeKey: string,
  enabled = true,
  speed: NumberCountupSpeed = 'fast'
) {
  useEffect(() => {
    const root = containerRef.current;
    if (!enabled || !root || prefersReducedMotion()) return;

    const animatedState = new WeakMap<Text, { targetText: string; lastWritten: string; rafId?: number }>();
    const pendingByElement = new WeakMap<Element, Set<Text>>();
    const activeRafs = new Set<number>();

    const startNodeAnimation = (textNode: Text) => {
      const currentRaw = textNode.nodeValue ?? '';
      const prev = animatedState.get(textNode);
      if (prev && (prev.targetText === currentRaw || prev.lastWritten === currentRaw)) return;
      if (prev?.rafId) {
        window.cancelAnimationFrame(prev.rafId);
        activeRafs.delete(prev.rafId);
      }

      const parsed = parseFastForwardNumber(currentRaw);
      if (!parsed) return;

      const maxTarget = Math.max(...parsed.segments.map((s) => s.target));
      const duration = computeFastForwardDuration(maxTarget, speed);
      const startTime = performance.now();
      const record: { targetText: string; lastWritten: string; rafId?: number } = {
        targetText: currentRaw,
        lastWritten: currentRaw,
      };
      animatedState.set(textNode, record);

      const writeNode = (val: string) => {
        record.lastWritten = val;
        textNode.nodeValue = val;
      };

      writeNode(formatFastForwardFrame(parsed, 0));

      const step = (now: number) => {
        if (!textNode.isConnected) {
          if (record.rafId) activeRafs.delete(record.rafId);
          return;
        }
        const elapsed = now - startTime;
        const progress = Math.min(1, elapsed / duration);
        writeNode(formatFastForwardFrame(parsed, progress));
        if (progress < 1) {
          record.rafId = window.requestAnimationFrame(step);
          activeRafs.add(record.rafId);
        } else {
          if (record.rafId) activeRafs.delete(record.rafId);
          record.rafId = undefined;
        }
      };

      record.rafId = window.requestAnimationFrame(step);
      activeRafs.add(record.rafId);
    };

    const intersectionObserver =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              for (const entry of entries) {
                if (!entry.isIntersecting) continue;
                const nodes = pendingByElement.get(entry.target);
                if (nodes) {
                  for (const n of nodes) {
                    if (n.isConnected) startNodeAnimation(n);
                  }
                  pendingByElement.delete(entry.target);
                }
                intersectionObserver?.unobserve(entry.target);
              }
            },
            { threshold: 0.05, rootMargin: '40px 0px' }
          )
        : null;

    const scheduleTextNode = (textNode: Text) => {
      const currentRaw = textNode.nodeValue ?? '';
      const prev = animatedState.get(textNode);
      if (prev && (prev.targetText === currentRaw || prev.lastWritten === currentRaw)) return;
      if (!isEligibleTextNode(textNode)) return;

      const parent = textNode.parentElement;
      if (!parent) return;

      const rect = parent.getBoundingClientRect();
      const inViewport = rect.width > 0 && rect.height > 0 && rect.top < window.innerHeight + 60 && rect.bottom > -40;

      if (inViewport || !intersectionObserver) {
        startNodeAnimation(textNode);
      } else {
        let set = pendingByElement.get(parent);
        if (!set) {
          set = new Set<Text>();
          pendingByElement.set(parent, set);
        }
        set.add(textNode);
        intersectionObserver.observe(parent);
      }
    };

    const scanSubtree = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        scheduleTextNode(node as Text);
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (SKIP_TAGS.has(el.tagName)) return;

      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let current = walker.nextNode();
      while (current) {
        scheduleTextNode(current as Text);
        current = walker.nextNode();
      }
    };

    scanSubtree(root);

    const mutationObserver = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.type === 'characterData' && m.target.nodeType === Node.TEXT_NODE) {
          scheduleTextNode(m.target as Text);
        } else if (m.type === 'childList') {
          for (const added of m.addedNodes) {
            scanSubtree(added);
          }
        }
      }
    });

    mutationObserver.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      mutationObserver.disconnect();
      intersectionObserver?.disconnect();
      for (const id of activeRafs) {
        window.cancelAnimationFrame(id);
      }
      activeRafs.clear();
    };
  }, [containerRef, routeKey, enabled, speed]);
}
