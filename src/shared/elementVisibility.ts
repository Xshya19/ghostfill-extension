/**
 * Unified DOM element & CSS visual-concealment guard.
 *
 * Addresses visual hiding attacks cataloged in "Leaky Autofill"
 * (clip-path, content-visibility: hidden, CSS clip rect(0), filter: opacity(0),
 * zero/1px .sr-only boxes, extreme negative offscreen placement, inert subtrees,
 * and ancestor opacity/visibility/overflow hiding) across all detectors and
 * autofill execution paths.
 */

import { safeGetComputedStyle } from './safeStyles';

export interface CssConcealmentOptions {
  /** Minimum opacity threshold (default `0.05`). */
  opacityMin?: number;
  /** Skip the leaf `opacity` check (used for custom-styled accessible wrappers). */
  allowZeroOpacity?: boolean;
  /** Check collapsed zero-size `overflow: hidden` boxes (for ancestor wrappers). */
  checkOverflowZeroBox?: boolean;
}

export interface ElementVisibilityOptions {
  /** Minimum bounding-box width in CSS pixels (default `2`, blocks 1x1 traps). */
  minWidth?: number;
  /** Minimum bounding-box height in CSS pixels (default `2`, blocks 1x1 traps). */
  minHeight?: number;
  /** Maximum ancestor hops to inspect for inherited CSS hiding (default `12`). */
  maxDepth?: number;
  /** Minimum opacity threshold across element and ancestors (default `0.05`). */
  opacityMin?: number;
  /** Require `el.isConnected` (default `true`). */
  requireConnected?: boolean;
  /** Reject extreme negative off-viewport coordinates (default `true`). */
  checkOffscreen?: boolean;
  /** Optional style lookup cache (e.g. LayoutCache). */
  getStyle?: (el: HTMLElement) => CSSStyleDeclaration;
  /** Optional rect lookup cache (e.g. LayoutCache). */
  getRect?: (el: Element) => DOMRect;
}

const CLIP_PATH_HIDDEN_RE =
  /^(?:inset\(\s*(?:50%|100%)(?:\s*,\s*|\s|$|\))|circle\(\s*0+(?:\.0+)?(?:px|%)?(?:\s|$|\))|ellipse\(\s*0+(?:\.0+)?(?:px|%)?[\s,]+0+(?:\.0+)?(?:px|%)?(?:\s|$|\))|polygon\(\s*0+(?:\.0+)?(?:px|%)?\s+0+(?:\.0+)?(?:px|%)?(?:\s*,\s*0+(?:\.0+)?(?:px|%)?\s+0+(?:\.0+)?(?:px|%)?)*\s*\)|path\(\s*["']?["']?\s*\))$/i;

const CLIP_ZERO_RECT_RE =
  /^rect\(\s*0+(?:\.0+)?(?:px)?[\s,]+0+(?:\.0+)?(?:px)?[\s,]+0+(?:\.0+)?(?:px)?[\s,]+0+(?:\.0+)?(?:px)?\s*\)$/i;

const FILTER_ZERO_OPACITY_RE = /\bopacity\s*\(\s*0+(?:\.0+)?%?\s*\)/i;

function readStyleProp(
  style: CSSStyleDeclaration,
  camelKey: keyof CSSStyleDeclaration,
  cssName: string
): string {
  const direct = style[camelKey];
  if (typeof direct === 'string' && direct.length > 0) {
    return direct;
  }
  if (typeof style.getPropertyValue === 'function') {
    return style.getPropertyValue(cssName) || '';
  }
  return '';
}

/**
 * Returns `true` when computed styles visually conceal an element via display,
 * visibility, opacity, `content-visibility: hidden`, `clip-path`, `clip: rect(0)`,
 * `filter: opacity(0)`, or collapsed `overflow: hidden` dimensions.
 */
export function isCssVisuallyConcealed(
  style: CSSStyleDeclaration,
  options: CssConcealmentOptions = {}
): boolean {
  const opacityMin = options.opacityMin ?? 0.05;

  if (style.display === 'none') {
    return true;
  }
  if (style.visibility === 'hidden' || style.visibility === 'collapse') {
    return true;
  }

  if (!options.allowZeroOpacity) {
    const opacity = parseFloat(style.opacity || '1');
    if (Number.isFinite(opacity) && opacity < opacityMin) {
      return true;
    }
  }

  const contentVisibility = readStyleProp(style, 'contentVisibility', 'content-visibility')
    .trim()
    .toLowerCase();
  if (contentVisibility === 'hidden') {
    return true;
  }

  const clipPath = readStyleProp(style, 'clipPath', 'clip-path').trim();
  if (clipPath && CLIP_PATH_HIDDEN_RE.test(clipPath)) {
    return true;
  }

  const clip = (style.clip || '').trim();
  if (clip && CLIP_ZERO_RECT_RE.test(clip)) {
    return true;
  }

  const filter = (style.filter || '').trim();
  if (filter && FILTER_ZERO_OPACITY_RE.test(filter)) {
    return true;
  }

  if (options.checkOverflowZeroBox) {
    const overflowsHidden =
      style.overflow === 'hidden' || style.overflowX === 'hidden' || style.overflowY === 'hidden';
    if (
      overflowsHidden &&
      (style.width === '0px' ||
        style.height === '0px' ||
        style.maxWidth === '0px' ||
        style.maxHeight === '0px')
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Verifies an element and its ancestor chain are genuinely visible to the user
 * before classification, icon anchoring, or credential autofill.
 */
export function isElementSafelyVisible(
  el: HTMLElement,
  options: ElementVisibilityOptions = {}
): boolean {
  const requireConnected = options.requireConnected ?? true;
  if (requireConnected && !el.isConnected) {
    return false;
  }

  const inputLike = el as HTMLInputElement;
  if (inputLike.type === 'hidden' || el.hidden || (el as HTMLElement & { inert?: boolean }).inert) {
    return false;
  }
  if (typeof el.closest === 'function' && el.closest('[inert]')) {
    return false;
  }

  const minWidth = options.minWidth ?? 2;
  const minHeight = options.minHeight ?? 2;

  let rect: DOMRect;
  try {
    rect = options.getRect ? options.getRect(el) : el.getBoundingClientRect();
  } catch {
    return false;
  }

  if (rect.width < minWidth || rect.height < minHeight) {
    return false;
  }

  if (options.checkOffscreen !== false) {
    // Reject classic off-viewport hiding (-9999px) without flagging normal scrolled forms.
    if (rect.right < -4000 || rect.left < -4000 || rect.top < -9000 || rect.bottom < -9000) {
      return false;
    }
  }

  const maxDepth = options.maxDepth ?? 12;
  const opacityMin = options.opacityMin ?? 0.05;
  const readStyle = options.getStyle ?? safeGetComputedStyle;

  let current: HTMLElement | null = el;
  let depth = 0;
  while (current && depth < maxDepth) {
    if (depth > 0 && current.hidden) {
      return false;
    }
    let style: CSSStyleDeclaration;
    try {
      style = readStyle(current);
    } catch {
      return false;
    }
    if (
      isCssVisuallyConcealed(style, {
        opacityMin,
        checkOverflowZeroBox: depth > 0,
      })
    ) {
      return false;
    }
    current = current.parentElement;
    depth++;
  }

  return true;
}
