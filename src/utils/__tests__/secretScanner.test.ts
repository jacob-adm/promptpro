import { describe, expect, it } from 'vitest';
import fixtures from '../../shared/secretFixtures.json';
import { scanForSecrets } from '../secretScanner';

const unwrap = (s: string) => s.replace(/<>/g, '');

describe('scanForSecrets (rules shared with the Rust detector)', () => {
  it.each(fixtures.secret.map(unwrap))('flags %j', (s) => {
    expect(scanForSecrets(s).length).toBeGreaterThan(0);
  });

  it.each(fixtures.clean.map(unwrap))('leaves %j alone', (s) => {
    expect(scanForSecrets(s)).toEqual([]);
  });
});
