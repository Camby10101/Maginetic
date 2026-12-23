// Polish from the 0.6.0 bug hunt: sizes written for people.
import { describe, expect, it } from 'vitest';
import { fmtBytes } from '../../src/ui/dom';

describe('file sizes', () => {
  it('shows bytes under 1 KB, then KB, MB and GB', () => {
    // Export As said "1 KB" for a 200-byte sprite
    expect([0, 1, 200, 1023].map(fmtBytes)).toEqual(['0 bytes', '1 byte', '200 bytes', '1023 bytes']);
    expect([1024, 5000, 1536 * 1024, 3 * 2 ** 30].map(fmtBytes)).toEqual(['1 KB', '5 KB', '1.5 MB', '3.0 GB']);
  });
});
