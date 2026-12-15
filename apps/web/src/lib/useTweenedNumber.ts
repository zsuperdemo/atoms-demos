import { useEffect, useRef, useState } from "react";

/**
 * C1 速度连续三次 Hermite 补间器 (Ola 动力学数学模型):
 * 以残差多项式 e(t) = a*t^3 + b*t^2 + c*t + d 满足边界条件:
 * e(0) = to - from, e'(0) = v0, e(T) = 0, e'(T) = 0。
 * 中途调用 set() 时实时匹配当前位置 x0 与瞬时速度 v0, 速度连续无折角, 落定零过冲。
 */
export interface Hermite1D {
  get(nowMs?: number): number;
  vel(nowMs?: number): number;
  set(next: number, nowMs?: number): void;
  snap(next: number, nowMs?: number): void;
  settled(nowMs?: number): boolean;
}

export function createHermite1D(initial: number, durationMs = 220): Hermite1D {
  const durMs = Math.max(50, durationMs);
  const T = durMs / 1000;
  let startMs = performance.now();
  let from = initial;
  let to = initial;
  let v0 = 0;

  function coeffs() {
    const x0 = to - from;
    const a = (v0 * T + 2 * x0) / (T * T * T);
    const b = -(2 * v0 * T + 3 * x0) / (T * T);
    return { a, b, x0 };
  }

  function evalPos(t: number): number {
    const { a, b, x0 } = coeffs();
    return to - (a * t * t * t + b * t * t + v0 * t + x0);
  }

  function evalErrVel(t: number): number {
    const { a, b } = coeffs();
    return 3 * a * t * t + 2 * b * t + v0;
  }

  function elapsedMs(nowMs?: number): number {
    return Math.max(0, (nowMs ?? performance.now()) - startMs);
  }

  return {
    get(nowMs?: number): number {
      const ms = elapsedMs(nowMs);
      return ms >= durMs ? to : evalPos(ms / 1000);
    },
    vel(nowMs?: number): number {
      const ms = elapsedMs(nowMs);
      return ms >= durMs ? 0 : -evalErrVel(ms / 1000);
    },
    set(next: number, nowMs?: number): void {
      const now = nowMs ?? performance.now();
      const ms = Math.max(0, now - startMs);
      const curPos = ms >= durMs ? to : evalPos(ms / 1000);
      const curErrVel = ms >= durMs ? 0 : evalErrVel(ms / 1000);
      from = curPos;
      v0 = curErrVel;
      startMs = now;
      to = next;
    },
    snap(next: number, nowMs?: number): void {
      startMs = (nowMs ?? performance.now()) - durMs;
      from = next;
      to = next;
      v0 = 0;
    },
    settled(nowMs?: number): boolean {
      return elapsedMs(nowMs) >= durMs;
    },
  };
}

/**
 * React 数值平滑补间钩子: 底层复用 createHermite1D。
 * rAF 惰性求值: 落定即停, 空闲 CPU 为 0; prefers-reduced-motion 时直接终值。
 */
export function useTweenedNumber(target: number, durationMs = 300): number {
  const [display, setDisplay] = useState(target);
  const hermiteRef = useRef<{ inst: Hermite1D; duration: number } | null>(null);
  const rafRef = useRef(0);

  if (!hermiteRef.current || hermiteRef.current.duration !== durationMs) {
    const seed = hermiteRef.current ? hermiteRef.current.inst.get() : target;
    hermiteRef.current = { inst: createHermite1D(seed, durationMs), duration: durationMs };
  }

  useEffect(() => {
    const h = hermiteRef.current!.inst;
    cancelAnimationFrame(rafRef.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      h.snap(target);
      setDisplay(target);
      return;
    }
    const now = performance.now();
    if (h.get(now) === target && h.settled(now)) {
      setDisplay(target);
      return;
    }
    h.set(target, now);
    const tick = () => {
      const tNow = performance.now();
      if (h.settled(tNow)) {
        setDisplay(target);
        return;
      }
      setDisplay(h.get(tNow));
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, durationMs]);

  return display;
}
