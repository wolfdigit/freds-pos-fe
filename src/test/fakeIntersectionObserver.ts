import { expect, vi } from 'vitest';

/** 可以手動觸發的 IntersectionObserver（jsdom 沒有）。測試捲到底自動載入用。 */
export class FakeIntersectionObserver {
  static instances: FakeIntersectionObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(
    private readonly callback: IntersectionObserverCallback,
    readonly options?: IntersectionObserverInit,
  ) {
    FakeIntersectionObserver.instances.push(this);
  }
  observe(target: Element) {
    this.observed.push(target);
  }
  unobserve() {}
  disconnect() {
    this.disconnected = true;
  }
  takeRecords() {
    return [];
  }
  /** 模擬哨兵進入（或離開）捲動容器可視範圍。 */
  fire(isIntersecting = true) {
    this.callback(
      this.observed.map((target) => ({ target, isIntersecting }) as IntersectionObserverEntry),
      this as unknown as IntersectionObserver,
    );
  }
}

/** 換成假的 IntersectionObserver；搭配 vi.unstubAllGlobals() 還原。 */
export function installFakeIntersectionObserver() {
  FakeIntersectionObserver.instances = [];
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
}

/** 目前在觀察自動載入哨兵的 observer（必須剛好一個）。 */
export function activeAutoLoadObserver(): FakeIntersectionObserver {
  const live = FakeIntersectionObserver.instances.filter(
    (observer) =>
      !observer.disconnected &&
      observer.observed.some((el) => el.getAttribute('data-testid') === 'auto-load-sentinel' && el.isConnected),
  );
  expect(live).toHaveLength(1);
  return live[0];
}

/** 沒有任何 observer 在觀察自動載入哨兵（已全部載入、載入中或失敗等待重試）。 */
export function noActiveAutoLoadObserver(): boolean {
  return !FakeIntersectionObserver.instances.some(
    (observer) =>
      !observer.disconnected &&
      observer.observed.some((el) => el.getAttribute('data-testid') === 'auto-load-sentinel' && el.isConnected),
  );
}
