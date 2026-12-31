import { describe, expect, it } from 'vitest';
import { buildBackup, validateBackup } from '../../src/shared/logic/backup';
import { addCost, emptyCost, formatCost, readCost, wouldExceedLimit } from '../../src/shared/logic/cost';
import { guardCsvCell, toCsv } from '../../src/shared/logic/csv';

describe('csv', () => {
  it('guards spreadsheet formula injection', () => {
    expect(guardCsvCell('=1+1')).toBe("'=1+1");
    expect(guardCsvCell('+cmd')).toBe("'+cmd");
    expect(guardCsvCell('-2')).toBe("'-2");
    expect(guardCsvCell('@sum')).toBe("'@sum");
    expect(toCsv([['name', 'price'], ['=HYPERLINK("x")', '3']])).toContain("'=HYPERLINK");
  });
});

describe('cost', () => {
  it('reads a known cost and refuses to invent one', () => {
    expect(readCost({ cost: 0.012 }).known).toBe(true);
    expect(readCost({}).known).toBe(false);
    expect(formatCost(readCost(null))).toMatch(/not available/i);
    expect(readCost({ cost: 0 }).known).toBe(true);
    expect(formatCost(readCost({ cost: 0 }))).toBe('$0.00');
  });

  it('marks a total incomplete when any step lacks a cost', () => {
    const total = addCost(readCost({ cost: 0.1 }), readCost({}));
    expect(total.known).toBe(false);
    expect(wouldExceedLimit(readCost({ cost: 1.2 }), 1)).toBe(true);
    expect(wouldExceedLimit(readCost({}), 1)).toBe(false);
    expect(wouldExceedLimit(total, 0.05)).toBe(true);
  });

  it('does not treat a job that has not been billed as a zero cost', () => {
    expect(emptyCost().known).toBe(false);
    expect(addCost(emptyCost(), readCost({ cost: 0 }))).toEqual({ known: true, usd: 0, note: '' });
    expect(addCost(emptyCost(), readCost({ cost: 0.002 })).usd).toBe(0.002);
  });
});

describe('backup', () => {
  it('excludes the key and validates on load', () => {
    const backup = buildBackup({
      bookmarks: [],
      history: [],
      settings: { appearance: 'dark', apiKey: 'should-not-be-here' },
      jobs: [],
    });
    expect(JSON.stringify(backup)).not.toContain('should-not-be-here');
    expect(backup.note).toMatch(/does not include your OpenRouter key/);
    expect(validateBackup(backup).ok).toBe(true);
    expect(validateBackup({ format: 'nope' }).ok).toBe(false);
    expect(
      validateBackup({
        ...backup,
        settings: { apiKey: 'abc' },
      }).ok,
    ).toBe(false);
  });
});
