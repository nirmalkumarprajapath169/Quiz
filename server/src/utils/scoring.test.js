import { describe, expect, it } from 'vitest';
const { evaluateAnswer } = require('./scoring');

describe('server scoring', () => {
  const question = { timeLimit: 20, marks: 1000, negativeMarks: 100 };
  it('awards more points for a fast correct answer', () => {
    expect(evaluateAnswer([1], [1], question, 1000, true, false).points).toBeGreaterThan(evaluateAnswer([1], [1], question, 15000, true, false).points);
  });
  it('requires exact selections for a multiple-select answer', () => {
    expect(evaluateAnswer([0, 1], [0, 1], question, 3000).correct).toBe(true);
    expect(evaluateAnswer([0], [0, 1], question, 3000).correct).toBe(false);
  });
  it('applies configured negative marking but never positive marks to an incorrect answer', () => {
    expect(evaluateAnswer([0], [1], question, 3000, true, false).points).toBe(0);
    expect(evaluateAnswer([0], [1], question, 3000, true, true).points).toBe(-100);
  });
});
