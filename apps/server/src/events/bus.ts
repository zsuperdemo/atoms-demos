import type { EventEnvelope } from "@atoms/shared";
import { logError } from "../lib/log.js";

/** 事件总线端口 (定案 4.2 EventBusPort): 生产者只依赖端口, 实现可替换。 */
export interface EventBusPort {
  publish(event: EventEnvelope): void;
  subscribe(projectId: string, fn: (event: EventEnvelope) => void): () => void;
}

/** 进程内总线: v3 事件通道 A/B 实验选型 (实验面 VERIFIED, 生产复测见 P1 E2E)。 */
export class InProcEventBus implements EventBusPort {
  private readonly subs = new Map<string, Set<(event: EventEnvelope) => void>>();

  publish(event: EventEnvelope): void {
    const set = this.subs.get(event.projectId);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(event);
      } catch (e) {
        // 订阅者故障不反噬生产者, 但必须留痕 (审查 F1b-10): 静默吞掉会让
        // SSE 写入失败等订阅侧故障长期不可见。
        logError("bus", `subscriber for project ${event.projectId} threw on ${event.type}`, e);
      }
    }
  }

  subscribe(projectId: string, fn: (event: EventEnvelope) => void): () => void {
    let set = this.subs.get(projectId);
    if (!set) {
      set = new Set();
      this.subs.set(projectId, set);
    }
    set.add(fn);
    let active = true;
    return () => {
      // 退订幂等 + 集合身份校验 (审查 F1b-1): 旧订阅的迟到/重复退订不得
      // 误删当前集合 — 旧实现闭包按捕获的旧 set 判空删 map, 会把后来者
      // 的整组订阅从 map 中摘掉, 使其静默收不到事件。
      if (!active) return;
      active = false;
      set.delete(fn);
      if (set.size === 0 && this.subs.get(projectId) === set) {
        this.subs.delete(projectId);
      }
    };
  }
}
