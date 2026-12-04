/**
 * Consolidated Sanitization Utilities - DEFENSE IN DEPTH
 * Safe for use in both Chrome MV3 Service Workers (regex-only fallback)
 * and DOM contexts (DOMPurify-powered).
 *
 * @security Always sanitize before rendering or processing untrusted content
 * @security Double sanitization for defense in depth
 */

import DOMPurify from 'dompurify';
import { createLogger } from './logger';

const log = createLogger('Sanitization');

// ═══════════════════════════════════════════════════════════════════
// TypeScript declarations for Trusted Types API
// ═══════════════════════════════════════════════════════════════════

declare global {
  interface TrustedTypePolicy {
    createHTML(input: string): string;
    createScript(input: string): string | null;
    createScriptURL(input: string): string;
  }

  interface TrustedTypePolicyFactory {
    createPolicy(
      name: string,
      policy: {
        createHTML?: (input: string) => string;
        createScript?: (input: string) => string | null;
        createScriptURL?: (input: string) => string;
      }
    ): TrustedTypePolicy;
  }
}

// ═══════════════════════════════════════════════════════════════════
// SECURITY: Trusted Types Policy (initialization)
// ═══════════════════════════════════════════════════════════════════

let trustedTypesPolicy: TrustedTypePolicy | null = null;
export type SanitizerConfig = Record<string, unknown>;

function initTrustedTypes(): void {
  if (typeof window !== 'undefined' && 'trustedTypes' in window) {
    try {
      const tt = (window as unknown as { trustedTypes: TrustedTypePolicyFactory }).trustedTypes;
      trustedTypesPolicy = tt.createPolicy('ghostfill', {
        createHTML: (input: string): string => {
          return input;
        },
        createScriptURL: (_input: string): string => {
          log.warn('TrustedTypes blocked script URL (redacted)');
          return 'about:blank';
        },
        createScript: (): null => {
          log.warn('TrustedTypes blocked inline script');
          return null;
        },
      });
    } catch (error) {
      log.warn('TrustedTypes: Failed to create policy', error);
    }
  }
}

// Initialize Trusted Types on module load (if in browser window)
if (typeof window !== 'undefined') {
  initTrustedTypes();
}

// ═══════════════════════════════════════════════════════════════════
// Plain-text / regex sanitizers (zero DOM dependency)
// ═══════════════════════════════════════════════════════════════════

const INVISIBLE_SMUGGLING_CHARS_RE =
  /(?:\u034F|\u200D|[\u00AD\u061C\u115F\u1160\u180E\u200B\u200C\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\u3164\uFEFF\uFFA0\u{E0000}-\u{E007F}])/gu;

/**
 * Strip invisible, zero-width, bidi-control, Hangul-filler, and Unicode Tag
 * characters used in ASCII/Unicode smuggling attacks while preserving normal
 * whitespace (ASCII spaces, tabs, newlines, NBSP) and real script characters.
 */
export function stripInvisibleSmugglingChars(text: string): string {
  if (!text || typeof text !== 'string') {
    return '';
  }
  return text.replace(INVISIBLE_SMUGGLING_CHARS_RE, '');
}

/**
 * Sanitize text content (strip all HTML)
 */
export function sanitizeText(dirty: string): string {
  if (!dirty || typeof dirty !== 'string') {
    return '';
  }

  return dirty
    .replace(/<[^>]*>?/gm, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Sanitize email subject line
 */
export function sanitizeEmailSubject(subject: string): string {
  const sanitized = sanitizeText(subject);
  return sanitized.substring(0, 500);
}

/**
 * Sanitize the "from" field of an email for safe display and domain matching. Preserves @.
 */
export function sanitizeEmailFrom(from: string): string {
  if (!from || typeof from !== 'string') {
    return '';
  }

  // Try to extract email address from "Name <email@domain>" format
  const angleMatch = from.match(/<([^>]+@[^>]+)>/);
  if (angleMatch?.[1]) {
    return angleMatch[1].trim().substring(0, 254);
  }

  const stripped = from
    .replace(
      /<\/?(?:script|style|div|span|p|br|a|b|i|em|strong|img|table|tr|td|th|ul|ol|li|h[1-6])[^>]*>/gi,
      ''
    )
    .trim();

  return stripped.substring(0, 254);
}

/**
 * Sanitize sender email address
 */
export function sanitizeEmail(email: string): string {
  if (!email || typeof email !== 'string') {
    return '';
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const sanitized = sanitizeText(email.trim());

  if (!emailRegex.test(sanitized)) {
    log.warn('Invalid email format (redacted for security)');
    return '';
  }

  return sanitized;
}

/**
 * Sanitize OTP code (alphanumeric only)
 */
export function sanitizeOTP(otp: string): string {
  if (!otp || typeof otp !== 'string') {
    return '';
  }

  return otp.replace(/[^a-zA-Z0-9]/g, '').substring(0, 16);
}

/**
 * Sanitize URL for links
 */
export function sanitizeUrl(url: string): string {
  if (!url || typeof url !== 'string') {
    return '';
  }

  try {
    const parsedUrl = new URL(url.trim());

    const allowedProtocols = ['http:', 'https:', 'mailto:'];
    if (!allowedProtocols.includes(parsedUrl.protocol)) {
      log.warn('Blocked unsafe protocol', parsedUrl.protocol);
      return '';
    }

    return parsedUrl.href;
  } catch {
    log.warn('Invalid URL (redacted for security)');
    return '';
  }
}

/**
 * Sanitize activation link
 */
export function sanitizeActivationLink(link: string): string {
  const sanitized = sanitizeUrl(link);

  if (!sanitized) {
    return '';
  }

  const dangerousPatterns = ['javascript:', 'data:', 'vbscript:', 'file:'];

  const lowerLink = sanitized.toLowerCase();
  for (const pattern of dangerousPatterns) {
    if (lowerLink.includes(pattern)) {
      log.warn('Blocked dangerous link pattern', pattern);
      return '';
    }
  }

  return sanitized;
}

// ═══════════════════════════════════════════════════════════════════
// HTML and DOM Context-aware Sanitizers
// ═══════════════════════════════════════════════════════════════════

function sanitizeHtmlInternal(dirty: string, options?: SanitizerConfig): string {
  if (!dirty || typeof dirty !== 'string') {
    return '';
  }

  const defaultOptions: SanitizerConfig = {
    ALLOWED_TAGS: [
      'p',
      'br',
      'strong',
      'em',
      'u',
      'b',
      'i',
      'a',
      'title',
      'ul',
      'ol',
      'li',
      'div',
      'span',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'pre',
      'code',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
    ],
    ALLOWED_ATTR: ['href', 'alt', 'title', 'target', 'rel'],
    ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto):|[^a-z]|[a-z+.-]+(?:[^a-z+.-:]|$))/i,
    ADD_ATTR: ['rel'],
    ADD_DATA_URI_TAGS: [],
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'input', 'button'],
    SANITIZE_DOM: true,
  };

  const config = { ...defaultOptions, ...options };

  try {
    let cleaned = DOMPurify.sanitize(dirty, config) as string;
    cleaned = cleaned.replace(/\bon[a-z]+\s*=\s*(['"])(?:(?!\1).)*?\1/gi, '');
    return cleaned;
  } catch {
    return dirty.replace(/<[^>]*>?/gm, '');
  }
}

/**
 * Unified sanitizeHtml: Uses DOMPurify in DOM contexts, and regex-only fallback in SW context.
 */
export function sanitizeHtml(dirty: string, options?: SanitizerConfig): string {
  if (!dirty || typeof dirty !== 'string') {
    return '';
  }

  // Use DOMPurify in DOM contexts (browser window, content scripts, popup)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    try {
      let basicClean = sanitizeHtmlInternal(dirty, options);
      basicClean = basicClean.replace(
        /href\s*=\s*(['"])javascript:(?:(?!\1).)*?\1/gi,
        `href=$1#$1`
      );
      if (trustedTypesPolicy) {
        return String(trustedTypesPolicy.createHTML(basicClean));
      }
      return basicClean;
    } catch (error) {
      log.error('DOMPurify failed, falling back to regex sanitizer', error);
    }
  }

  // Regex-only fallback for Service Worker environment
  let cleaned = dirty;
  cleaned = cleaned.replace(/<\s*script[\s>][\s\S]*?<\s*\/\s*script\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*iframe[\s>][\s\S]*?<\s*\/\s*iframe\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*object[\s>][\s\S]*?<\s*\/\s*object\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*embed[\s>][\s\S]*?<\s*\/\s*embed\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*form[\s>][\s\S]*?<\s*\/\s*form\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*style[\s>][\s\S]*?<\s*\/\s*style\s*>/gi, '');
  cleaned = cleaned.replace(/<\s*link\b[^>]*>/gi, '');
  cleaned = cleaned.replace(/<\s*meta\b[^>]*>/gi, '');
  cleaned = cleaned.replace(/<\s*svg[\s>][\s\S]*?<\s*\/\s*svg\s*>/gi, '');
  cleaned = cleaned.replace(
    /<\s*(script|iframe|object|embed|form|style|link|meta|svg)\b[^>]*\/?>/gi,
    ''
  );
  cleaned = cleaned.replace(/\bon[a-z]+\s*=\s*(['"])(?:(?!\1).)*?\1/gi, '');
  cleaned = cleaned.replace(/\bon[a-z]+\s*=\s*[^\s>]*/gi, '');
  cleaned = cleaned.replace(/href\s*=\s*(['"])javascript:(?:(?!\1).)*?\1/gi, `href=$1#$1`);
  cleaned = cleaned.replace(/src\s*=\s*(['"])javascript:(?:(?!\1).)*?\1/gi, `src=$1#$1`);
  cleaned = cleaned.replace(/href\s*=\s*(['"])vbscript:(?:(?!\1).)*?\1/gi, `href=$1#$1`);
  return cleaned;
}

export function sanitizeEmailBody(
  htmlBody: string,
  textBody?: string,
  options?: { allowStyleTag?: boolean; allowRemoteImages?: boolean }
): string {
  if (htmlBody) {
    const allowedTags = [
      'html',
      'head',
      'body',
      'meta',
      'title',
      'p',
      'br',
      'strong',
      'em',
      'u',
      'b',
      'i',
      'a',
      'ul',
      'ol',
      'li',
      'div',
      'span',
      'h1',
      'h2',
      'h3',
      'h4',
      'h5',
      'h6',
      'blockquote',
      'pre',
      'code',
      'table',
      'thead',
      'tbody',
      'tfoot',
      'tr',
      'th',
      'td',
      'hr',
      'sub',
      'sup',
      'img',
      'center',
      'section',
      'header',
      'footer',
      'font',
      'small',
      'mark',
      'caption',
      'article',
      'aside',
      'figure',
      'figcaption',
      'picture',
      'source',
    ];
    if (options?.allowStyleTag) {
      allowedTags.push('style');
    }

    const sanitized = sanitizeHtml(htmlBody, {
      WHOLE_DOCUMENT: true,
      FORCE_BODY: false,
      ALLOWED_TAGS: allowedTags,
      ALLOWED_ATTR: [
        'href',
        'alt',
        'title',
        'target',
        'rel',
        'src',
        'style',
        'class',
        'id',
        'width',
        'height',
        'align',
        'valign',
        'bgcolor',
        'color',
        'border',
        'cellpadding',
        'cellspacing',
        'dir',
        'charset',
        'name',
        'content',
        'background',
        'srcset',
        'sizes',
        'role',
        'aria-label',
        'aria-hidden',
      ],
      ADD_ATTR: ['target', 'rel'],
    });

    return options?.allowRemoteImages ? sanitized : stripRemoteEmailAssets(sanitized);
  }

  return textBody ? sanitizeText(textBody) : '';
}

const REMOTE_ABSOLUTE_ASSET_URL = /https?:\/\//i;
const REMOTE_PROTOCOL_RELATIVE_ASSET_URL = /(?:^|,\s*)\/\//i;

function containsRemoteAssetUrl(value: string): boolean {
  return (
    REMOTE_ABSOLUTE_ASSET_URL.test(value) || REMOTE_PROTOCOL_RELATIVE_ASSET_URL.test(value.trim())
  );
}

function scrubRemoteCss(css: string): string {
  return css
    .replace(/@import\s+(?:url\()?\s*(['"]?)(?:https?:)?\/\/[^;)'"\s]+\1\s*\)?\s*;?/gi, '')
    .replace(/url\(\s*(['"]?)(?:https?:)?\/\/[^)'"\s]+\1\s*\)/gi, 'none');
}

/**
 * Remove network-backed visual assets from an email while retaining layout,
 * text, links, and embedded data/blob images. Loading arbitrary sender assets
 * would disclose the user's IP address and message-open event to tracking
 * pixels, so remote content is blocked by default.
 */
export function stripRemoteEmailAssets(html: string): string {
  if (!html) {
    return '';
  }

  if (typeof DOMParser !== 'undefined') {
    try {
      const documentRoot = new DOMParser().parseFromString(html, 'text/html');
      const assetAttributes = ['src', 'srcset', 'background'] as const;

      for (const element of Array.from(documentRoot.querySelectorAll<HTMLElement>('*'))) {
        for (const attribute of assetAttributes) {
          const value = element.getAttribute(attribute);
          if (value && containsRemoteAssetUrl(value)) {
            element.removeAttribute(attribute);
          }
        }

        const inlineStyle = element.getAttribute('style');
        if (inlineStyle) {
          const scrubbedStyle = scrubRemoteCss(inlineStyle).trim();
          if (scrubbedStyle === inlineStyle.trim()) {
            // Preserve benign inline presentation exactly as sanitized.
          } else if (scrubbedStyle) {
            element.setAttribute('style', scrubbedStyle);
          } else {
            element.removeAttribute('style');
          }
        }

        if (element.tagName === 'A') {
          element.setAttribute('target', '_blank');
          element.setAttribute('rel', 'noopener noreferrer');
        }
      }

      for (const styleElement of Array.from(documentRoot.querySelectorAll('style'))) {
        styleElement.textContent = scrubRemoteCss(styleElement.textContent ?? '');
      }

      return documentRoot.documentElement.outerHTML;
    } catch {
      // Fall through to the worker-safe string scrubber below.
    }
  }

  return html
    .replace(
      /\s(?:src|srcset|background)\s*=\s*(['"])(.*?)\1/gi,
      (attribute, _quote: string, value: string) => (containsRemoteAssetUrl(value) ? '' : attribute)
    )
    .replace(
      /(<style\b[^>]*>)([\s\S]*?)(<\/style>)/gi,
      (_match, open, css, close) => `${open}${scrubRemoteCss(css)}${close}`
    )
    .replace(/\sstyle\s*=\s*(['"])(.*?)\1/gi, (attribute, _quote: string, value: string) => {
      const scrubbedStyle = scrubRemoteCss(value).trim();
      if (scrubbedStyle === value.trim()) {
        return attribute;
      }
      return scrubbedStyle ? ` style="${scrubbedStyle.replace(/"/g, '&quot;')}"` : '';
    });
}

export function containsRemoteEmailAssets(html: string): boolean {
  if (!html) {
    return false;
  }

  if (typeof DOMParser !== 'undefined') {
    try {
      const documentRoot = new DOMParser().parseFromString(html, 'text/html');
      for (const element of Array.from(documentRoot.querySelectorAll<HTMLElement>('*'))) {
        for (const attribute of ['src', 'srcset', 'background'] as const) {
          const value = element.getAttribute(attribute);
          if (value && containsRemoteAssetUrl(value)) {
            return true;
          }
        }

        const inlineStyle = element.getAttribute('style');
        if (inlineStyle && scrubRemoteCss(inlineStyle) !== inlineStyle) {
          return true;
        }
      }

      return Array.from(documentRoot.querySelectorAll('style')).some((styleElement) => {
        const css = styleElement.textContent ?? '';
        return scrubRemoteCss(css) !== css;
      });
    } catch {
      // Fall through to the worker-safe checks below.
    }
  }

  const attributePattern = /\s(?:src|srcset|background)\s*=\s*(['"])(.*?)\1/gi;
  let attributeMatch: RegExpExecArray | null;
  while ((attributeMatch = attributePattern.exec(html))) {
    if (attributeMatch[2] && containsRemoteAssetUrl(attributeMatch[2])) {
      return true;
    }
  }

  return /(?:url\(|@import\s+)(?:\s*['"]?)(?:https?:)?\/\//i.test(html);
}

/**
 * Batch sanitize array of strings
 */
export function sanitizeBatch<T extends string>(
  items: T[],
  sanitizer: (item: T) => string
): string[] {
  if (!Array.isArray(items)) {
    return [];
  }
  return items.map((item) => sanitizer(item));
}

/**
 * Check if content appears to be sanitized (heuristic)
 */
export function isLikelySafe(content: string): boolean {
  if (!content || typeof content !== 'string') {
    return true;
  }

  const dangerousPatterns = [
    /<script/i,
    /javascript:/i,
    /on\w+\s*=/i,
    /<iframe/i,
    /<object/i,
    /<embed/i,
  ];

  for (const pattern of dangerousPatterns) {
    if (pattern.test(content)) {
      return false;
    }
  }

  return true;
}

// ─── Trusted Types default policy (web contexts) ─────────────────────────────
interface GlobalWithTrustedTypes {
  trustedTypes?: {
    createPolicy: (
      name: string,
      rules: {
        createHTML: (s: string) => string;
        createScriptURL: (s: string) => string;
        createScript: (s: string) => string;
      }
    ) => void;
  };
}

{
  const g = globalThis as typeof globalThis & GlobalWithTrustedTypes;
  if (typeof g.trustedTypes !== 'undefined') {
    try {
      g.trustedTypes.createPolicy('default', {
        createHTML: (s: string): string => s.replace(/</g, '&lt;').replace(/>/g, '&gt;'),
        createScriptURL: (s: string): string => {
          if (s.startsWith('chrome-extension://') || s.startsWith('/')) {
            return s;
          }
          log.warn('Blocked uncontrolled script URL');
          return '';
        },
        createScript: (s: string): string => {
          const safe = s.trim();
          if (safe === '' || safe === 'return this') {
            return s;
          }
          // Silent drop in production: this sink fires once per page
          // load from browser/library-internal code paths we cannot
          // attribute from outside Chrome, blocks nothing the app
          // needs (the popup is fully functional with it) and was
          // never actionable for users. debugMode-gated with a snippet
          // so anyone diagnosing can see what was dropped.
          log.debug('Blocked uncontrolled script string via Trusted Types', {
            snippet: safe.slice(0, 120),
          });
          return '';
        },
      });
    } catch {
      // Policy may already exist
    }
  }
}

/**
 * Parse `markup` as HTML and replace the children of `el` with the result.
 * Safe under Trusted Types — uses <template> parsing, not innerHTML.
 */
export function setHTML(el: Element, markup: string): void {
  const sanitized = DOMPurify.sanitize(markup, {
    FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'style', 'link', 'meta'],
    SANITIZE_DOM: true,
    RETURN_TRUSTED_TYPE: true,
  }) as unknown as string;

  const template = document.createElement('template');
  template.innerHTML = sanitized;
  el.replaceChildren(template.content.cloneNode(true));
}

/**
 * Remove all children from `el` without touching innerHTML.
 */
export function clearHTML(el: Element): void {
  el.replaceChildren();
}
