type Handler<T> = (payload: T) => void;

/** Tiny typed event emitter. */
export class Emitter<Events extends Record<string, unknown>> {
  private handlers = new Map<keyof Events, Set<Handler<any>>>();

  on<K extends keyof Events>(type: K, fn: Handler<Events[K]>): () => void {
    let set = this.handlers.get(type);
    if (!set) {
      set = new Set();
      this.handlers.set(type, set);
    }
    set.add(fn);
    return () => set!.delete(fn);
  }

  emit<K extends keyof Events>(type: K, payload: Events[K]) {
    const set = this.handlers.get(type);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[maginetic] handler for "${String(type)}" failed`, err);
      }
    }
  }
}

/** A queued call that can be called off (a dialog that closes must not preview afterwards). */
export type Queued<A extends unknown[] = []> = ((...a: A) => void) & { cancel(): void };

/** Runs fn at most once per animation frame. */
export function rafThrottle(fn: () => void): Queued {
  let queued = 0;
  const run = () => {
    if (queued) return;
    queued = requestAnimationFrame(() => {
      queued = 0;
      fn();
    });
  };
  return Object.assign(run, {
    cancel: () => {
      if (queued) cancelAnimationFrame(queued);
      queued = 0;
    },
  });
}

/** Delays fn until calls stop for `ms`. */
export function debounce<A extends unknown[]>(fn: (...a: A) => void, ms: number): Queued<A> {
  let t: number | undefined;
  const run = (...a: A) => {
    if (t !== undefined) clearTimeout(t);
    t = window.setTimeout(() => {
      t = undefined;
      fn(...a);
    }, ms);
  };
  return Object.assign(run, {
    cancel: () => {
      if (t !== undefined) clearTimeout(t);
      t = undefined;
    },
  });
}

let idCounter = 0;
export function uid(prefix = 'id'): string {
  idCounter += 1;
  return `${prefix}${Date.now().toString(36)}${idCounter.toString(36)}`;
}
