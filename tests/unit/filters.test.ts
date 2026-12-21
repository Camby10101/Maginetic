import { describe, expect, it } from 'vitest';
import { FILTER_GROUPS, FILTERS, filterById } from '../../src/core/filters';

describe('filter registry', () => {
  it('has unique ids in known groups', () => {
    const ids = new Set<string>();
    for (const f of FILTERS) {
      expect(ids.has(f.id), f.id).toBe(false);
      ids.add(f.id);
      expect(FILTER_GROUPS, f.id).toContain(f.group);
      expect(filterById(f.id)).toBe(f);
    }
  });

  it('filters with controls have defaults for every control', () => {
    for (const f of FILTERS) {
      if (!f.controls?.length) continue;
      expect(f.defaults, f.id).toBeTypeOf('function');
      const d = f.defaults!();
      for (const c of f.controls as { key?: string }[]) if (c.key) expect(d[c.key], `${f.id}.${c.key}`).not.toBeUndefined();
    }
  });
});
