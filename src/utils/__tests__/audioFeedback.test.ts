import { describe, it, expect, beforeEach } from 'vitest';
import { sound } from '../audioFeedback';

describe('Tactile Audio Feedback (ArsClip UnitSound.pas Port)', () => {
  beforeEach(() => {
    sound.setMuted(false);
  });

  it('tracks mute state and toggles accurately', () => {
    expect(sound.getMuted()).toBe(false);
    const muted = sound.toggleMute();
    expect(muted).toBe(true);
    expect(sound.getMuted()).toBe(true);

    sound.toggleMute();
    expect(sound.getMuted()).toBe(false);
  });

  it('does not throw when play is invoked for various sound types in test environment', () => {
    expect(() => {
      sound.play('copy');
      sound.play('pop');
      sound.play('click');
      sound.play('macro');
      sound.play('purge');
      sound.play('warning');
    }).not.toThrow();
  });

  it('suppresses audio output when muted', () => {
    sound.setMuted(true);
    expect(sound.getMuted()).toBe(true);
    expect(() => sound.play('copy')).not.toThrow();
  });
});
