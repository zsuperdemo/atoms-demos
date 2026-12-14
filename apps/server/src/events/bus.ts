import type { EventEnvelope } from "@atoms/shared";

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
      } catch {
        // 订阅者故障不反噬生产者; SSE 侧断开由其自身清理订阅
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
    return () => {
      set.delete(fn);
      if (set.size === 0) this.subs.delete(projectId);
    };
  }
}
