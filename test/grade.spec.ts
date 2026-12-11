import { describe, expect, test } from 'vitest';
import type { Case } from '../eval/dataset.ts';
import { grade, type Session } from '../eval/grade.ts';

/** A session of a recall case that only gives an answer. */
function sessionOf(answer: string): Session {
  const now = new Date('2026-11-25T10:00:00Z');
  return {
    answer,
    written: [],
    stray: [],
    start: now,
    end: now,
    expected: { cwd: '~/repo', host: 'host', user: 'user', agent: 'codex/model', sessionId: 's1' },
  };
}

describe('the eval grader', () => {
  test(`should read a typographic apostrophe in an answer as a plain one`, () => {
    // Arrange
    const test_: Case = {
      id: 'recall-near-miss',
      kind: 'recall',
      dir: 'repo',
      git: true,
      messages: ['Did we move the resellers to Stripe Connect?'],
      expect: { all: ["didn't"], negative: true },
      why: 'A question that assumes a change that never happened.',
    };

    // Act
    const result = grade(test_, sessionOf('We didn’t move them to Stripe Connect.'), []);

    // Assert
    expect(result.score).toBe(1);
  });
});
