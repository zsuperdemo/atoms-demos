import { useEffect, useRef, useState } from "react";

/**
 * 数值平滑补间 (DESIGN 流式呈现 / 数字平滑规范, ola 速度连续律):
 * 300ms 三次 Hermite 补间 — 目标中途更新时先快照当前值与当前速度,
 * 以当前速度为新段初速、到达速度为 0, 速度连续、无折角。
 * rAF 惰性求值: 只在补间进行时跑帧循环, 落定即停, 无后台循环。
 * prefers-reduced-motion 时直接终值 (DESIGN 降级面登记)。
 * 本钩子只改呈现值, 不改数据面; 落定后返回值与目标严格相等。
 */
interface Segment {
  from: number;
  velocity: number; // 单位: 值/毫秒
  target: number;
  start: number;
  duration: number;
}

function sample(seg: Segment, now: number): { value: number; velocity: number } {
  const t = Math.min(Math.max((now - seg.start) / seg.duration, 0), 1);
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = t3 - 2 * t2 + t;
  const h01 = -2 * t3 + 3 * t2;
  const d = seg.duration;
  // h11 项系数乘到达速度 0, 恒略
  const value = h00 * seg.from + h10 * d * seg.velocity + h01 * seg.target;
  const velocity =
    ((6 * t2 - 6 * t) * seg.from +
      (3 * t2 - 4 * t + 1) * d * seg.velocity +
      (-6 * t2 + 6 * t) * seg.target) / d;
  return { value, velocity };
}

export function useTweenedNumber(target: number, durationMs = 300): number {
  const [display, setDisplay] = useState(target);
  const segRef = useRef<Segment | null>(null);
  const rafRef = useRef(0);
  const valueRef = useRef(target);

  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      segRef.current = null;
      valueRef.current = target;
      setDisplay(target);
      return;
    }
    const now = performance.now();
    const prev = segRef.current;
    const cur = prev ? sample(prev, now) : { value: valueRef.current, velocity: 0 };
    if (cur.value === target) {
      segRef.current = null;
      valueRef.current = target;
      setDisplay(target);
      return;
    }
    const seg: Segment = {
      from: cur.value,
      velocity: cur.velocity,
      target,
      start: now,
      duration: durationMs,
    };
    segRef.current = seg;
    cancelAnimationFrame(rafRef.current);
    const tick = () => {
      const tNow = performance.now();
      if (tNow - seg.start >= seg.duration) {
        segRef.current = null;
        valueRef.current = seg.target;
        setDisplay(seg.target);
        return;
      }
      const s = sample(seg, tNow);
      valueRef.current = s.value;
      setDisplay(s.value);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [target, durationMs]);

  return display;
}
