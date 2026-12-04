import { describe, expect, it } from 'vitest';
import { matchesAny, normalizeText } from '../src/intelligence/IntelligenceCore';
import { normalizeForExtraction } from '../src/services/extraction/domEngine';
import { compileEmailDocument } from '../src/services/extraction/emailDocument';
import { extractOtp } from '../src/services/extraction/otpEngine';
import { extractOTP } from '../src/services/extraction/otpExtractor';
import { prepareForParsing } from '../src/services/extraction/parseText';
import { decodeHtmlEntities } from '../src/services/utils/extraction.utils';
import { stripInvisibleSmugglingChars } from '../src/utils/sanitization.core';

describe('Unicode / ASCII Smuggling Defense', () => {
  describe('stripInvisibleSmugglingChars()', () => {
    it('strips all targeted smuggling characters across every required Unicode range', () => {
      const samples = [
        '\u00AD', // Soft hyphen
        '\u034F', // Combining grapheme joiner
        '\u061C', // Arabic letter mark
        '\u180E', // Mongolian vowel separator
        '\u200B', // ZWSP
        '\u200C', // ZWNJ
        '\u200D', // ZWJ
        '\u200E', // LRM
        '\u200F', // RLM
        '\u2060', // Word joiner
        '\u2061', // Function application
        '\u2062', // Invisible times
        '\u2063', // Invisible separator
        '\u2064', // Invisible plus
        '\uFEFF', // BOM / ZWNBSP
        '\u202A', // LRE
        '\u202B', // RLE
        '\u202C', // PDF
        '\u202D', // LRO
        '\u202E', // RLO
        '\u2066', // LRI
        '\u2067', // RLI
        '\u2068', // FSI
        '\u2069', // PDI
        '\u115F', // Hangul choseong filler
        '\u1160', // Hangul jungseong filler
        '\u3164', // Hangul filler
        '\uFFA0', // Halfwidth Hangul filler
        '\u{E0000}', // Tag start
        '\u{E0001}', // Language tag
        '\u{E0041}', // Tag Latin capital A
        '\u{E007F}', // Cancel tag
      ];

      const smuggled = `48${samples.join('')}2913`;
      expect(stripInvisibleSmugglingChars(smuggled)).toBe('482913');
    });

    it('preserves normal whitespace and real Latin, CJK, Hangul, Cyrillic, and Arabic scripts', () => {
      const intact =
        'Code:\t482 913\r\nNBSP:\u00A0ok | 验证码 | 認証 | 인증번호 한글 | код | رمز التحقق';
      expect(stripInvisibleSmugglingChars(intact)).toBe(intact);
    });

    it('handles empty and non-string inputs safely', () => {
      expect(stripInvisibleSmugglingChars('')).toBe('');
      expect(stripInvisibleSmugglingChars(null as unknown as string)).toBe('');
      expect(stripInvisibleSmugglingChars(undefined as unknown as string)).toBe('');
    });
  });

  describe('Extraction & normalization pipelines resist Unicode smuggling', () => {
    it('prepareForParsing + extractOtp recover codes split by Tag chars, Hangul fillers, MVS, CGJ, bidi, and entities', () => {
      const subject = 'Verify\u{E0041} code 73\u316492\u202E04';
      const html =
        '<p>Your verification code is <strong>73&#xE0041;92&#12644;04</strong>' +
        ' (\u180E\u034F\u061C\u115F\u1160\uFFA0\u2066\u200B\u00AD\uFEFF).</p>';
      const parsed = prepareForParsing(subject, '', html);

      expect(parsed.subject).toBe('Verify code 739204');
      expect(parsed.text).toContain('739204');
      expect(parsed.htmlDecoded).toContain('739204');

      const verdict = extractOtp(parsed, { intent: 'verification' });
      expect(verdict.code).toBe('739204');
      expect(verdict.action).toBe('autofill');
    });

    it('prepareForParsing strips smuggling chars in plain-text emails without mangling spaces/newlines', () => {
      const parsed = prepareForParsing(
        'Security\u2067 check',
        'Line 1\nYour code is 59\u{E0049}\uFFA0\u200D18\u00AD27.\nLine 3',
        ''
      );
      expect(parsed.text).toContain('Line 1\nYour code is 591827.\nLine 3');
      expect(extractOtp(parsed, { intent: 'verification' }).code).toBe('591827');
    });

    it('extractOTP recovers OTP when rawFullText and rawHtmlBody contain smuggling characters', () => {
      const rawText = 'Your verification code is 64\u{E005A}\u316482\u202E91';
      const rawHtml =
        '<p>Your verification code is <strong>64\u{E005A}\u316482\u180E91</strong></p>';
      const extracted = extractOTP(rawText, rawHtml);
      expect(extracted?.code).toBe('648291');
    });

    it('decodeHtmlEntities decodes astral tag entities without modulo-16-bit corruption and strips them', () => {
      // 0xE0041 must NOT become 'A' via String.fromCharCode truncation
      const html = 'Code: 48&#xE0041;29&#917569;13&zwnj;&lrm;&shy; (Marcaci&#243;n)';
      expect(decodeHtmlEntities(html)).toBe('Code: 482913 (Marcación)');
    });

    it('normalizeForExtraction strips smuggling chars while retaining NFKC and NBSP folding', () => {
      const input = 'Code\u00A0is\u2007４８\u{E0042}\u3164２９\u2068１３ 한글';
      expect(normalizeForExtraction(input)).toBe('Code is 482913 한글');
    });

    it('IntelligenceCore.normalizeText and matchesAny defeat smuggling evasion in field attributes', () => {
      expect(normalizeText('c\u{E0041}v\u3164v\u202E')).toBe('cvv');
      expect(matchesAny('Enter o\u{E004F}\u180Et\u034Fp code', 'otp')).toBe(true);
      expect(matchesAny('pass\u2066\uFFA0word', 'password')).toBe(true);
    });

    it('compileEmailDocument normalizes smuggled chars in subject, body, HTML, and candidates', () => {
      const doc = compileEmailDocument(
        'Code 81\u{E0041}\u316449\u206920',
        'Your verification code is 81\u115F\u116049\u061C20',
        '<p>Your verification code is <b>81&#xE0041;49&#x3164;20</b></p>',
        'auth@acme.com',
        ['acme.com']
      );

      expect(doc.subject).toBe('Code 814920');
      expect(doc.plainBody).toContain('814920');
      expect(doc.visibleText).toContain('814920');
      expect(doc.codeCandidates.some((c) => c.code === '814920')).toBe(true);
    });
  });

  describe('Modern CSS HTML-smuggling hidden decoy node defense in emailDocument', () => {
    it.each([
      ['content-visibility: hidden', 'content-visibility: hidden'],
      ['content-visibility: hidden !important', 'content-visibility: hidden !important'],
      ['clip-path: inset(50%)', 'clip-path: inset(50%)'],
      ['clip-path: inset(50% 50% 50% 50%)', 'clip-path: inset(50% 50% 50% 50%)'],
      ['clip-path: inset(100%)', 'clip-path: inset(100%)'],
      ['clip-path: inset(50% 0)', 'clip-path: inset(50% 0)'],
      ['clip-path: inset(0 50%)', 'clip-path: inset(0 50%)'],
      ['clip-path: inset(100% 0 0 0)', 'clip-path: inset(100% 0 0 0)'],
      ['-webkit-clip-path: inset(50%)', '-webkit-clip-path: inset(50%)'],
      ['clip-path: circle(0)', 'clip-path: circle(0)'],
      ['clip-path: circle(0px at 50% 50%)', 'clip-path: circle(0px at 50% 50%)'],
      ['clip-path: circle(0%)', 'clip-path: circle(0%)'],
      ['clip-path: ellipse(0 50%)', 'clip-path: ellipse(0 50%)'],
      ['clip-path: polygon(0 0)', 'clip-path: polygon(0 0)'],
      ['clip-path: polygon(0 0, 0 0, 0 0)', 'clip-path: polygon(0 0, 0 0, 0 0)'],
      ['clip-path: polygon(0 0, 100% 0, 0 0)', 'clip-path: polygon(0 0, 100% 0, 0 0)'],
      [
        'clip-path: polygon(0 0, 50% 50%, 100% 100%)',
        'clip-path: polygon(0 0, 50% 50%, 100% 100%)',
      ],
      ['clip: rect(0, 0, 0, 0)', 'clip: rect(0, 0, 0, 0)'],
      ['clip: rect(0px, 0px, 0px, 0px)', 'clip: rect(0px, 0px, 0px, 0px)'],
      ['clip: rect(0 0 0 0)', 'clip: rect(0 0 0 0)'],
      ['filter: opacity(0)', 'filter: opacity(0)'],
      ['filter: opacity(0%)', 'filter: opacity(0%)'],
      ['filter: opacity(0.0)', 'filter: opacity(0.0)'],
      ['filter: blur(2px) opacity(0)', 'filter: blur(2px) opacity(0)'],
      ['-webkit-filter: opacity(0)', '-webkit-filter: opacity(0)'],
    ])('flags %s as hasHiddenTrapNode and ignores decoy OTP', (_label, styleAttr) => {
      const html = `
        <div style="${styleAttr}">Your verification code is 999888</div>
        <p>Your verification code is <strong>482913</strong></p>
      `;
      const doc = compileEmailDocument('Verify', '', html, 'no-reply@acme.com', ['acme.com']);

      expect(doc.hasHiddenTrapNode).toBe(true);
      expect(doc.visibleText).not.toContain('999888');
      expect(doc.codeCandidates.some((c) => c.code === '999888')).toBe(false);
      expect(doc.codeCandidates.some((c) => c.code === '482913')).toBe(true);
    });

    it('does not leak hidden trap OTP when HTML has no visible nodes', () => {
      const html = `<div style="filter: opacity(0)">Your verification code is 999888</div>`;
      const doc = compileEmailDocument('Verify', '', html, 'no-reply@acme.com', ['acme.com']);

      expect(doc.hasHiddenTrapNode).toBe(true);
      expect(doc.visibleText).not.toContain('999888');
      expect(doc.codeCandidates.some((c) => c.code === '999888')).toBe(false);
    });

    it.each([
      ['content-visibility: auto', 'content-visibility: auto'],
      ['content-visibility: visible', 'content-visibility: visible'],
      ['clip-path: inset(0)', 'clip-path: inset(0)'],
      ['clip-path: inset(8px round 4px)', 'clip-path: inset(8px round 4px)'],
      ['clip-path: inset(10% 10%)', 'clip-path: inset(10% 10%)'],
      ['clip-path: circle(50%)', 'clip-path: circle(50%)'],
      ['clip-path: circle(0.5em)', 'clip-path: circle(0.5em)'],
      ['clip-path: circle(40px at center)', 'clip-path: circle(40px at center)'],
      [
        'clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%)',
        'clip-path: polygon(0 0, 100% 0, 100% 100%, 0 100%)',
      ],
      ['clip-path: polygon(0 0, 100% 50%, 0 100%)', 'clip-path: polygon(0 0, 100% 50%, 0 100%)'],
      [
        'clip-path: polygon(0 0, calc(100% - 8px) 0, 100% 100%, 0 100%)',
        'clip-path: polygon(0 0, calc(100% - 8px) 0, 100% 100%, 0 100%)',
      ],
      [
        'clip-path: polygon(0 0, min(100%, 200px) 0, 100% 100%, 0 100%)',
        'clip-path: polygon(0 0, min(100%, 200px) 0, 100% 100%, 0 100%)',
      ],
      ['clip-path: inset(calc(10% + 4px))', 'clip-path: inset(calc(10% + 4px))'],
      ['clip: rect(0, 200px, 80px, 0)', 'clip: rect(0, 200px, 80px, 0)'],
      ['clip: rect(0, auto, auto, 0)', 'clip: rect(0, auto, auto, 0)'],
      ['filter: opacity(1)', 'filter: opacity(1)'],
      ['filter: opacity(0.5)', 'filter: opacity(0.5)'],
      ['filter: opacity(80%)', 'filter: opacity(80%)'],
      ['filter: drop-shadow(0 0 0 black)', 'filter: drop-shadow(0 0 0 black)'],
    ])('does not break legitimate visible node styled with %s', (_label, styleAttr) => {
      const html = `<div style="${styleAttr}">Your verification code is <strong>482913</strong></div>`;
      const doc = compileEmailDocument('Verify', '', html, 'no-reply@acme.com', ['acme.com']);

      expect(doc.hasHiddenTrapNode).toBe(false);
      expect(doc.visibleText).toContain('482913');
      expect(doc.codeCandidates.some((c) => c.code === '482913')).toBe(true);
    });
  });
});
