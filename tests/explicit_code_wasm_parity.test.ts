import fs from 'node:fs';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  extractExplicitVerificationCode,
  isSubjectDomainToken,
} from '../src/services/extraction/explicitCode';
import {
  extract_explicit_verification_code,
  initSync,
  is_subject_domain_token,
  is_valid_explicit_code,
} from '../src/services/extraction/wasm/ghostnet_core';

/**
 * Locks the Rust/Wasm validation exports to the TypeScript originals in
 * `src/services/extraction/explicitCode.ts`. The Rust port is also gated with
 * rust-anything (`rust/explicitcode-rs`); this test proves the shipped Wasm
 * binary exposes the same behavior.
 */
describe('explicitCode TS/Wasm parity', () => {
  beforeAll(() => {
    const wasmBytes = fs.readFileSync(
      path.resolve(process.cwd(), 'src/services/extraction/wasm/ghostnet_core_bg.wasm')
    );
    initSync({ module: wasmBytes });
  });

  describe('extractExplicitVerificationCode', () => {
    const bodies: string[] = [
      '',
      'hello',
      'Your verification code is 482910',
      'Your code: 123456',
      'Your code is 482910.',
      'Verification code: 12345678',
      'Your security code is 6844',
      'Your login code is 4829',
      'Your sign-in code is 4829',
      'Your sign in code is 4829',
      'Your signin code is 4829',
      'Your one-time code is 4829',
      'Your one time code is 4829',
      'Your onetime code is 4829',
      'Your one-time password is 482910',
      'Your OTP is 482910',
      'Your OTP: 482910',
      'Your OTP - 482910',
      'Your OTP \u2013 482910',
      'Your OTP \u2014 482910',
      'Your passcode is 4829',
      'Your PIN is 4829',
      'Your code#482910',
      'Your code = 482910',
      'Use code 482910',
      'Verification code4829',
      'Yourcode 4829',
      'YOUR CODE IS 4829',
      'Your CoDe Is 4829',
      'your verification code is: 4829',
      'your code is 4829abc',
      'your code is 48dfg77',
      'your code is 48DFG77',
      'your code is K9X4B',
      'your code is ab12cd',
      'your code is abcd1',
      'your code is abcd1 your code is 123456',
      'your code is 1111',
      'your code is 00000',
      'your code is 1122',
      'your code is 1234',
      'your code is 12345',
      'your code is 0123',
      'your code is 4321',
      'your code is 9876',
      'your code is 2345',
      'your code is 23456',
      'your code is 345678',
      'your code is 2344',
      'your code is AAAA',
      'your code is AAAA1',
      'your code is 12345678901',
      'your code is 4829_1234',
      'your code is 4829-1234',
      'your code is 4829.1234',
      'Your verification code is 482910. Use promo code at checkout for 20% off',
      'Your code is 4829. Promotion applies',
      'Your code is 4829. Coupons available',
      'Your code is 4829. Discounts available',
      'Your code is 4829. Checkouts available',
      'Your code is 4829. Voucher valid',
      'Your code is 4829. Referral link',
      'Your code is 4829. Checkout',
      'Your code is 4829. 20% off',
      'Your code is 4829. 20%off',
      'Your code is 4829. 20 % off',
      'Your code is 4829. 20% discount',
      'Your code is 4829. 20% OFF',
      'Your code is 4829. 20% of',
      'Your code is 4829. xpromo y',
      'Your code is 4829. promo',
      'Your code is 4829 promotion',
      'Your code is 4829. promo-code',
      'Your code is 4829. promo_code',
      'Your code is 4829 coupon.',
      'xYour code is 4829',
      '_your code is 4829',
      '1your code is 4829',
      '\u00e9your code is 4829',
      '\u{1F600}your code is 4829',
      '-your code is 4829',
      'xverification code is 4829',
      '_verification code is 4829',
      '\u00e9verification code is 4829',
      'x your code is 4829',
      'your\u00a0verification\u00a0code\u00a0is\u00a0482910',
      'your\ncode\nis\n482910',
      'your\tcode\t:\t482910',
      'your code is\u20034829',
      'your code is \ufeff4829',
      'your code is \u20284829',
      'your code:4829',
      'your code=4829',
      'your code#4829',
      'your code-4829',
      'your code\u20134829',
      'your code\u20144829',
      'your code 4829',
      'your code is4829',
      'your code is : 4829',
      'your code is: 4829',
      'your code is=4829',
      'your code: is 4829',
      'your code4829',
      'your codeis 4829',
      'your codeis4829',
      'YOUR VERIFICATION CODE IS 4829',
      'Your Security Code: 6844',
      'Your Confirmation Code = 4829',
      'Your Authentication Code #4829',
      'Your Login Code: 4829',
      'Your One-Time Code: 4829',
      'Your One Time Code: 4829',
      'Your Onetime Code: 4829',
      'Verification code is 4829',
      'Security code: 6844',
      'Confirmation code 4829',
      'Authentication code: 4829',
      'Login code: 4829',
      'Sign-in code: 4829',
      'Sign in code: 4829',
      'Signin code: 4829',
      'One-time code: 4829',
      'One time code: 4829',
      'Onetime code: 4829',
      'Your verification code is 482910 and your login code is 123456',
      'Your code is 1234 and your code is 567890',
      'Your code is code 4829',
      'Your code is verification code 4829',
      'your code is 4829 and your code is 6844',
      'your verification code is 1234 verification code 4829',
      'Your code is 4829\r\nThanks',
      'Your code is 4829\u2028next line',
      'Your code is 4829\u2029next line',
      'Verification Code: A1B2C3D4E5',
      'Verification Code: a1b2c3d4e5',
      'Your code is A1B2C3D4E5F6',
      'Your code is a1b2',
      'Your code is 1a2B',
      'Your code is 1a2b',
      'Your code is 1a2b3c',
      'Your code is 12ab',
      'Your code is 12AB',
      'Your code is 12aB',
      'Your code is ab12',
      'Your code is AB12',
      'Your code is Ab12',
      'Your code is 123a',
      'Your code is 123A',
      'Your code is 1234a',
      'Your code is 1234A',
      'Your code is a123',
      'Your code is A123',
      'Your code is 9876a',
      'Your code is 9876A',
      'Your code is 6789',
      'Your code is 7890',
      'Your code is 3210',
      'Your code is 32100',
      'Your code is 0000',
      'Your code is 9999',
      'Your code is 1000',
      'Your code is 0111',
      'Your code is 4444a',
      'Your code is 01234',
      'Your code is 12340',
      'Your code is 56789',
      'Your code is 2468',
      '+4829',
      'Code: 4829',
      'Your code: 4829',
      'Please enter this code: 4829',
      'Your verification code is 4829!',
      'Your verification code is (4829)',
      'Your verification code is [4829]',
      'Your verification code is <4829>',
      'Your verification code is "4829"',
      'Your verification code is 4829, or use the link',
      'Your verification code is: 4829',
      'Your verification code is = 4829',
      'Your verification code is # 4829',
      'Your verification code is - 4829',
      'Your verification code is \u2013 4829',
      'Your verification code is \u2014 4829',
    ];

    // Promo keywords at and around the +/-50 UTF-16 window edge.
    const label = 'your code is 4829';
    for (const gap of [48, 49, 50, 51, 52]) {
      bodies.push(`${label}${' '.repeat(gap - 1)} promo`);
      bodies.push(`promo${' '.repeat(gap - 1)}${label}`);
    }
    bodies.push(`xxpromo${' '.repeat(44)}${label}`);
    bodies.push(`xxpromo${' '.repeat(43)}${label}`);
    bodies.push(`xxpromo${' '.repeat(42)}${label}`);
    bodies.push(`${label}${' '.repeat(45)}promo`);
    bodies.push(`${label}${' '.repeat(46)}promo`);

    // 20,000 UTF-16 code unit slice boundary, including astral characters.
    for (const pad of [19960, 19980, 19990, 19995, 19999]) {
      bodies.push(`${'A'.repeat(pad)}your code is 482910`);
      bodies.push(`${'A'.repeat(pad)}your code is 482910${' '.repeat(20)}promo`);
    }
    bodies.push(`${'\u{1F600}'.repeat(9990)}your code is 482910`);
    bodies.push(`${'\u{1F600}'.repeat(9995)}your code is 482910`);
    bodies.push(`${'A'.repeat(19950)}${'\u{1F600}'.repeat(10)}your code is 482910`);
    bodies.push(`promo ${'x'.repeat(60)}your code is 1234 your code is 4829`);
    bodies.push(`promo ${'x'.repeat(35)}your code is 4829`);

    // JS non-Unicode /i case-folding and whitespace traps inside labels.
    for (const trap of ['\u017f', '\u0131', '\u212a', '\u00df', '\u1e9e', '\u0130', '\u200d']) {
      bodies.push(
        `your code i${trap} 4829`,
        `your ${trap}ode is 4829`,
        `${trap}your code is 4829`,
        `Your code is 4829 ${trap} promo`
      );
    }

    it('matches the TypeScript original for every case', () => {
      for (const body of bodies) {
        const expected = extractExplicitVerificationCode(body);
        const actual = extract_explicit_verification_code(body) ?? null;
        expect(actual, body).toBe(expected);
      }
    });
  });

  describe('isSubjectDomainToken', () => {
    const cases: Array<[string, string]> = [
      ['example', 'example.com'],
      ['example', 'myexample.com'],
      ['example', 'Example.COM'],
      ['example', 'example.co'],
      ['example', 'example.c'],
      ['example', 'example.com1'],
      ['example', 'example.company'],
      ['example', 'sub.example.co.uk'],
      ['example', 'example.com/path'],
      ['example', 'example.com_'],
      ['example', 'example.com\u00e9'],
      ['example', 'example.co\u00e9'],
      ['example', 'xexample.com'],
      ['example', 'nano.example.com'],
      ['ex.ample', 'ex.ample.com'],
      ['a+b', 'a+b.com'],
      ['+ab', '+ab.com'],
      ['+ab', 'x+ab.com'],
      ['-ab', 'x-ab.com'],
      ['-ab', '-ab.com'],
      ['\u0430\u0431\u0432', '\u0430\u0431\u0432.com'],
      ['ex\u00e4mple', 'ex\u00e4mple.com'],
      ['ex\u00e4mple', 'xex\u00e4mple.com'],
      ['kelvin', '\u212Aelvin.com'],
      ['sms', '\u017Fms.com'],
      ['inbox', '\u0131nbox.com'],
      ['inbox', '\u0130nbox.com'],
      ['a1', 'a1.com'],
      ['1a', '1a.com'],
      ['1a', 'x1a.com'],
      ['A', 'a.com'],
      ['A', 'a.co'],
      ['A', 'a.c'],
      ['a', 'a.com'],
      ['a', 'a.company'],
      ['a', 'a.com1'],
      ['example', 'examplE.com'],
      ['EXAMPLE', 'eXaMpLe.CoM'],
      ['e*x', 'e*x.com'],
      ['e*x', 'xe*x.com'],
      ['e(x', 'e(x.com'],
      ['x', 'x.io'],
      ['x', 'x.i'],
      ['x', 'x.io\nmore'],
      ['x', 'x.io_'],
      ['x', '_x.io'],
      ['x', '\u00e9x.io'],
      ['x', '\u{1F600}x.io'],
      ['x', 'x.io\u{1F600}'],
      ['x', 'x.io\u00e9'],
      ['x', 'x.iox'],
      ['x', 'x.co1m'],
      ['x', 'x.a1'],
      ['x', 'x.ab1'],
      ['x', 'x.ab-'],
      ['x', 'x.ab_c'],
      ['ab', 'ab.com'],
      ['ab', 'xab.com'],
      ['ab', '\u00e9ab.com'],
      ['', 'example.com'],
      ['example', ''],
      ['EXAMPLE', 'example.com'],
      ['\u0130', '\u0130.com'],
      [' a', ' a.com'],
      ['a ', 'a .com'],
      ['a|b', 'a|b.com'],
      ['a\\b', 'a\\b.com'],
      ['a$b', 'a$b.com'],
      ['a^b', 'a^b.com'],
      ['a[b', 'a[b.com'],
      ['a?b', 'a?b.com'],
      ['a{2}', 'a{2}.com'],
      ['\u00df', '\u00df.com'],
      ['a\u00df', 'A\u1E9E.com'],
      ['straSse', 'stra\u00dfe.com'],
      ['tax', 'tax.gov.au'],
      ['tax', 'xtax.gov'],
      ['tax', '_tax.gov'],
      ['tax', 'tax.gov_'],
      ['tax', 'tax.123'],
      ['tax', 'tax.g0v'],
      ['tax', 'tax.go-v'],
      ['tax', 'tax.go_v'],
      ['tax', 'tax.go.v'],
      ['tax', 'Tax.GOV'],
      ['php', 'php.net'],
      ['C++', 'C++.com'],
      ['c++', 'C++.com'],
      ['node.js', 'node.js.com'],
      ['node.js', 'mynode.js.com'],
      ['node.js', 'node.jsx.com'],
      ['example', 'xexample.com example.io'],
      ['a\nb', 'a\nb.com'],
      ['a', 'a.com\n'],
      ['a', 'a.comx1'],
      ['a\u03c3', 'A\u03c2.com'],
      ['\u03c3', '\u03c2.com'],
      ['a\u{10428}', 'A\u{10400}.com'],
    ];

    it('matches the TypeScript original for every case', () => {
      for (const [code, subject] of cases) {
        const expected = isSubjectDomainToken(code, subject);
        const actual = is_subject_domain_token(code, subject);
        expect(actual, `${code} / ${subject}`).toBe(expected);
      }
    });
  });

  describe('isValidExplicitCode (pre-sliced context)', () => {
    const cases: Array<[string, string, boolean]> = [
      ['4829', '', true],
      ['123', '', true],
      ['12', '', true],
      ['Ab1', '', true],
      ['ab12', '', true],
      ['1234a', '', true],
      ['11112', '', true],
      ['1111', '', false],
      ['1234ab', '', true],
      ['abcd1x2\n3', '', true],
      ['abcd1\n2', '', false],
      ['abcd1', '', false],
      ['4829', 'promo', false],
      ['4829', 'promo-code', false],
      ['4829', 'promotion', true],
      ['4829', '20% of', true],
      ['4829', '20% off', false],
      ['4829', '20% office', false],
      ['0000', '', false],
      ['01234', '', false],
      ['246813579', '', false],
      ['\u{1F600}\u{1F600}1234', '', true],
      ['\u{1F600}\u{1F600}\u{1F600}1234', '', false],
    ];

    it('keeps the Wasm export aligned with the TypeScript helper', () => {
      for (const [candidate, context, expected] of cases) {
        expect(is_valid_explicit_code(candidate, context), `${candidate} / ${context}`).toBe(
          expected
        );
      }
    });
  });
});
