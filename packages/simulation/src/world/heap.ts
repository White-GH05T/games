/**
 * Binary min-heap of grid indices keyed by a float priority. Ties are broken by index so
 * that pop order — and therefore everything derived from it — is fully deterministic.
 */
export class IndexHeap {
  private items: number[] = [];

  constructor(private readonly priority: Float64Array | Float32Array) {}

  get size(): number {
    return this.items.length;
  }

  private less(a: number, b: number): boolean {
    const pa = this.priority[a] as number;
    const pb = this.priority[b] as number;
    return pa < pb || (pa === pb && a < b);
  }

  push(index: number): void {
    const items = this.items;
    items.push(index);
    let i = items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!this.less(items[i] as number, items[parent] as number)) break;
      [items[i], items[parent]] = [items[parent] as number, items[i] as number];
      i = parent;
    }
  }

  pop(): number {
    const items = this.items;
    const top = items[0];
    if (top === undefined) throw new RangeError('IndexHeap.pop on empty heap');
    const last = items.pop() as number;
    if (items.length > 0) {
      items[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let smallest = i;
        if (l < items.length && this.less(items[l] as number, items[smallest] as number))
          smallest = l;
        if (r < items.length && this.less(items[r] as number, items[smallest] as number))
          smallest = r;
        if (smallest === i) break;
        [items[i], items[smallest]] = [items[smallest] as number, items[i] as number];
        i = smallest;
      }
    }
    return top;
  }
}
