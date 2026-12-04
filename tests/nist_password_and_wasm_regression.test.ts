import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  calculate_password_strength_fast,
  char_3gram_buckets,
  extract_code_morph_char_ids,
  fnv1a_hash,
  initSync,
  shannon_entropy,
} from '../src/services/extraction/wasm/ghostnet_core';
import { passwordService } from '../src/services/passwordService';

function evalWasmStrength(password: string): {
  entropy: number;
  score: number;
  isStrong: boolean;
} {
  const res = calculate_password_strength_fast(password);
  try {
    return {
      entropy: res.entropy,
      score: res.score,
      isStrong: res.is_strong,
    };
  } finally {
    res.free();
  }
}

describe('NIST SP 800-63B Rev. 4 Password & Rust/Wasm Security Regression', () => {
  beforeAll(() => {
    const wasmBytes = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/extraction/wasm/ghostnet_core_bg.wasm')
    );
    initSync({ module: wasmBytes });
  });

  describe('NIST SP 800-63B Rev. 4 PasswordService rules', () => {
    it('demotes common breached passwords and keyboard walks with remediation advice', () => {
      const breachedSamples = [
        'password',
        '123456',
        'qwerty',
        'asdf',
        'admin',
        'letmein',
        'welcome',
        'passw0rd',
        'iloveyou',
        'changeme',
        'Password123456!',
        'Qwerty!2025_Secure',
        'Admin@123456789',
        'zxcvbnm12345678',
      ];

      for (const sample of breachedSamples) {
        const tsRes = passwordService.calculateStrength(sample);
        const wasmRes = evalWasmStrength(sample);

        expect(tsRes.score).toBeLessThanOrEqual(35);
        expect(['weak', 'fair']).toContain(tsRes.level);
        expect(tsRes.suggestions).toContain('Avoid common breached words or keyboard patterns');

        expect(wasmRes.score).toBeLessThanOrEqual(35);
        expect(wasmRes.isStrong).toBe(false);
      }
    });

    it('recommends at least 15 characters for short passwords', () => {
      const short = passwordService.calculateStrength('Xk9!mP2@qR7#');
      expect(short.suggestions).toContain('Use at least 15 characters');
    });

    it('accepts >= 15 char diverse passphrases without forced composition nagging', () => {
      const passphrases = [
        'correct horse battery staple',
        'timber-velvet-quartz-maple',
        'timberfalconqua',
        'purplemonkeydishwasher',
      ];

      const forcedCompositionHints = [
        'Add uppercase letters',
        'Add lowercase letters',
        'Add numbers',
        'Add special characters',
      ];

      for (const phrase of passphrases) {
        const tsRes = passwordService.calculateStrength(phrase);
        const wasmRes = evalWasmStrength(phrase);

        expect(tsRes.score).toBeGreaterThanOrEqual(60);
        expect(['good', 'strong', 'very-strong']).toContain(tsRes.level);
        expect(tsRes.suggestions).not.toContain('Use at least 15 characters');
        for (const hint of forcedCompositionHints) {
          expect(tsRes.suggestions).not.toContain(hint);
        }

        expect(wasmRes.isStrong).toBe(true);
        expect(wasmRes.score).toBeGreaterThanOrEqual(60);
      }
    });

    it('does not exempt long repetitive or sequential strings from penalties', () => {
      const repeated = passwordService.calculateStrength('aaaaaaaaaaaaaaa');
      expect(repeated.score).toBeLessThan(20);
      expect(repeated.level).toBe('weak');
      expect(repeated.suggestions.length).toBeGreaterThan(0);

      const alternating = passwordService.calculateStrength('abababababababa');
      expect(alternating.score).toBeLessThan(40);
      expect(evalWasmStrength('abababababababa').isStrong).toBe(false);

      const sequential = passwordService.calculateStrength('abcdefghijklmno');
      expect(sequential.score).toBeLessThan(60);
      expect(evalWasmStrength('abcdefghijklmno').isStrong).toBe(false);
    });

    it('preserves high rating for complex mixed passwords like MyStr0ng!P@ssw0rd', () => {
      const weak = passwordService.calculateStrength('aa');
      const strong = passwordService.calculateStrength('MyStr0ng!P@ssw0rd');
      expect(strong.score).toBeGreaterThan(weak.score);
      expect(strong.score).toBeGreaterThanOrEqual(80);
      expect(strong.level).toBe('very-strong');
    });
  });

  describe('Rust/Wasm Unicode passphrase safety and parity', () => {
    it('evaluates multi-byte UTF-8 and astral emoji passphrases without overflow panics', () => {
      const uniqueEmojiPhrase = '🔐🚀🎯🔥💎🌟⚡🎨🎭🎪🎫🎬🏆🎉🔑';
      const maxScalarPhrase = '🔐\u{10FFFF}🚀\u{10FFFE}🎯🔥💎🌟⚡🎨🎭🎪🎫🎬🏆';
      const repeatedEmoji = '🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐🔐';

      const tsUnique = passwordService.calculateStrength(uniqueEmojiPhrase);
      const wasmUnique = evalWasmStrength(uniqueEmojiPhrase);
      expect(tsUnique.score).toBeGreaterThanOrEqual(60);
      expect(tsUnique.suggestions).toEqual([]);
      expect(wasmUnique.isStrong).toBe(true);
      expect(Math.abs(tsUnique.entropy - wasmUnique.entropy)).toBeLessThan(0.2);

      const tsMaxScalar = passwordService.calculateStrength(maxScalarPhrase);
      const wasmMaxScalar = evalWasmStrength(maxScalarPhrase);
      expect(wasmMaxScalar.isStrong).toBe(true);
      expect(tsMaxScalar.score).toBeGreaterThanOrEqual(60);

      const tsRepeated = passwordService.calculateStrength(repeatedEmoji);
      const wasmRepeated = evalWasmStrength(repeatedEmoji);
      expect(tsRepeated.score).toBeLessThan(40);
      expect(wasmRepeated.isStrong).toBe(false);
      expect(wasmRepeated.score).toBeLessThan(wasmUnique.score);
    });
  });

  describe('Rust/Wasm Unicode smuggling normalization', () => {
    it('strips Unicode Tags, Hangul Fillers, zero-width, and bidi chars before hashing/bucketing', () => {
      const smuggledVerify = 'veri\u{E0069}\u{200B}fy';
      expect(fnv1a_hash(smuggledVerify, null)).toBe(fnv1a_hash('verify', null));
      expect(Array.from(char_3gram_buckets(smuggledVerify))).toEqual(
        Array.from(char_3gram_buckets('verify'))
      );
      expect(Array.from(extract_code_morph_char_ids(smuggledVerify))).toEqual(
        Array.from(extract_code_morph_char_ids('verify'))
      );
      expect(shannon_entropy(smuggledVerify)).toBe(shannon_entropy('verify'));

      const smuggledVerfy = 'ver\u{E0069}\u{200B}fy';
      expect(fnv1a_hash(smuggledVerfy, null)).toBe(fnv1a_hash('verfy', null));
      expect(Array.from(char_3gram_buckets(smuggledVerfy))).toEqual(
        Array.from(char_3gram_buckets('verfy'))
      );

      const smuggledOtp =
        '48\u{00AD}\u{034F}\u{061C}\u{115F}\u{1160}\u{180E}\u{200B}\u{200F}\u{202A}\u{202E}\u{2060}\u{2064}\u{2066}\u{2069}\u{3164}\u{FEFF}\u{FFA0}\u{E0000}\u{E007F}2910';
      expect(fnv1a_hash(smuggledOtp, null)).toBe(fnv1a_hash('482910', null));
      expect(Array.from(char_3gram_buckets(smuggledOtp))).toEqual(
        Array.from(char_3gram_buckets('482910'))
      );
      expect(Array.from(extract_code_morph_char_ids(smuggledOtp))).toEqual(
        Array.from(extract_code_morph_char_ids('482910'))
      );
      expect(shannon_entropy(smuggledOtp)).toBe(shannon_entropy('482910'));
    });
  });
});
