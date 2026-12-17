// ═══════════════════════════════════════════════════════════════════════════════
// ╔══════════════════════════════════════════════════════════════════════════╗
// ║  🏷️  G H O S T   L A B E L   3 . 0  —  I N L I N E   F I E L D      ║
// ║  Spatial Glass Icon · Context-Adaptive · Smart Positioning            ║
// ║  Inline field indicator for individual input elements                 ║
// ╚══════════════════════════════════════════════════════════════════════════╝
// ═══════════════════════════════════════════════════════════════════════════════

// ─────────────────────────────────────────────────────────────────────────────
// §1  D E S I G N   T O K E N S   &   S T Y L E S
// ─────────────────────────────────────────────────────────────────────────────

import { classifyField, getFieldTooltip, FieldType } from '../../shared/fieldClassifier';
import { generateHostThemeStyles, initTheme } from '../../shared/theme';
import { setHTML } from '../../utils/sanitization.core';
import { evaluateFab } from '../fab';

const STYLES = `
${generateHostThemeStyles()}
:host {
  all: initial;
  display: block !important;
  position: absolute !important;
  z-index: 2147483646 !important;
  isolation: isolate;
  cursor: pointer;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', system-ui, sans-serif;
  font-size: 13px !important;
  line-height: 1.4 !important;
  direction: ltr !important;
  writing-mode: horizontal-tb !important;
  text-align: start !important;
  pointer-events: auto;
  box-sizing: content-box !important;
  width: 28px !important;
  height: 28px !important;
  padding: 8px !important;
  margin: -8px !important;
  border-radius: 14px;
  transition: opacity 160ms ease-out;
}
.ghost-icon-container {
  display: grid;
  place-items: center;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  border-radius: 10px;
  border: 1px solid var(--gf-glass-rim, var(--gf-glass-stroke));
  background: var(--gf-glass-solid);
  color: var(--gf-primary-text);
  box-shadow: var(--gf-glass-inner), var(--gf-shadow-sm);
  transition:
    transform 120ms ease-out,
    border-color 140ms ease-out,
    background-color 140ms ease-out;
}
.ghost-icon-container:active { transform: scale(0.96); }
:host(:focus-visible) { outline: 2px solid var(--gf-focus-ring-color, var(--gf-primary)); outline-offset: 2px; }
.ghost-svg { width: 15px; height: 15px; }
.gl-spinner {
  width: 14px;
  height: 14px;
  border: 1.5px solid var(--gf-glass-stroke);
  border-top-color: var(--gf-primary);
  border-radius: 50%;
  animation: glSpin 0.8s linear infinite;
}
@keyframes glSpin { to { transform: rotate(360deg); } }
.ghost-icon-container.gl-loading { cursor: wait; }
.ghost-icon-container.gl-success { color: var(--gf-mint-text); border-color: var(--gf-mint-text); }
.ghost-icon-container.gl-error { color: var(--gf-coral-text); border-color: var(--gf-coral-text); }
.ghost-icon-container.gl-otp-ready {
  color: var(--gf-primary-text);
  border-color: var(--gf-primary-text);
  box-shadow: 0 0 0 2px rgba(var(--gf-primary-rgb), 0.18), var(--gf-glass-inner);
}
.gl-tooltip {
  position: absolute;
  bottom: calc(100% + 8px);
  left: 50%;
  width: max-content;
  max-width: min(280px, calc(100vw - 24px));
  transform: translateX(calc(-50% + var(--gl-tooltip-shift, 0px))) translateY(3px);
  padding: 7px 10px;
  background: var(--gf-glass-solid);
  border: 1px solid var(--gf-glass-rim, var(--gf-glass-stroke));
  border-radius: 10px;
  color: var(--gf-ink);
  box-shadow: var(--gf-glass-shadow);
  font-size: 12px;
  font-weight: 550;
  line-height: 1.4;
  overflow-wrap: anywhere;
  text-align: center;
  pointer-events: none;
  opacity: 0;
  visibility: hidden;
  transition: opacity 120ms ease-out, transform 120ms ease-out, visibility 120ms;
}
:host(:focus-visible) .gl-tooltip:not(.gl-tooltip-dismissed) {
  opacity: 1;
  visibility: visible;
  transform: translateX(calc(-50% + var(--gl-tooltip-shift, 0px))) translateY(0);
}
@media (hover: hover) and (pointer: fine) {
  :host(:hover) .ghost-icon-container {
    background: var(--gf-glass-control-hover, var(--gf-surface-2));
    border-color: var(--gf-glass-rim, var(--gf-glass-border));
  }
  :host(:hover) .gl-tooltip:not(.gl-tooltip-dismissed) {
    opacity: 1;
    visibility: visible;
    transform: translateX(calc(-50% + var(--gl-tooltip-shift, 0px))) translateY(0);
  }
}
:host(.gl-entering), :host(.gl-exiting) { opacity: 0; }
:host(.gl-exiting) { pointer-events: none; }
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .ghost-icon-container { background: var(--gf-glass-control); -webkit-backdrop-filter: blur(4px) saturate(150%); backdrop-filter: blur(4px) saturate(150%); }
  .gl-tooltip { background: var(--gf-glass-elevated); -webkit-backdrop-filter: blur(24px) saturate(135%); backdrop-filter: blur(24px) saturate(135%); }
}
@media (prefers-reduced-motion: reduce) {
  :host, .ghost-icon-container, .gl-tooltip { transition: none; }
  .ghost-icon-container:active { transform: none; }
  .gl-spinner { animation-duration: 1.6s; }
  :host(.gl-entering) { opacity: 1; }
}
@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
  .ghost-icon-container, .gl-tooltip { background: var(--gf-glass-solid); border-color: var(--gf-line-2); -webkit-backdrop-filter: none; backdrop-filter: none; }
}
`;
let sharedStyleSheet: CSSStyleSheet | null = null;

class GhostLabelIcons {
  static readonly GHOST = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M12 3C8.13 3 5 6.13 5 10v10l2-1.8 2 1.8 3-2.2 3 2.2 2-1.8 2 1.8V10c0-3.87-3.13-7-7-7Z"/>
      <circle cx="9.5" cy="10.5" r="1" fill="currentColor" stroke="none"/>
      <circle cx="14.5" cy="10.5" r="1" fill="currentColor" stroke="none"/>
    </svg>`;

  static readonly EMAIL = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="2" y="4" width="20" height="16" rx="2.5"/>
      <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7"/>
    </svg>`;

  static readonly PASSWORD = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <rect x="3" y="10" width="18" height="11" rx="2.5"/>
      <path d="M7 10V7a5 5 0 0 1 10 0v3"/>
      <circle cx="12" cy="15.5" r="1" fill="currentColor" stroke="none"/>
    </svg>`;

  static readonly OTP = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <line x1="4" x2="20" y1="9" y2="9"/>
      <line x1="4" x2="20" y1="15" y2="15"/>
      <line x1="10" x2="8" y1="3" y2="21"/>
      <line x1="16" x2="14" y1="3" y2="21"/>
    </svg>`;

  static readonly USER = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <circle cx="12" cy="8" r="4.5"/>
      <path d="M20 20.5a8 8 0 0 0-16 0"/>
    </svg>`;

  static readonly SUCCESS = `
    <svg class="gl-success-icon ghost-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="var(--gf-success-fill)"/>
      <path d="M8 12.5l2.5 2.5 5-5" stroke="var(--gf-on-success)" stroke-width="2"
            stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  static readonly ERROR = `
    <svg class="ghost-svg" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="var(--gf-coral)"/>
      <path d="M15 9l-6 6M9 9l6 6" stroke="#ffffff" stroke-width="2"
            stroke-linecap="round"/>
    </svg>`;

  static readonly SPINNER = `<div class="gl-spinner" aria-hidden="true"></div>`;

  static forFieldType(fieldType: FieldType): string {
    switch (fieldType) {
      case 'email':
        return this.EMAIL;
      case 'password':
        return this.PASSWORD;
      case 'otp':
        return this.OTP;
      case 'user':
        return this.USER;
      default:
        return this.GHOST;
    }
  }
}

// FieldIntelligence removed and unified into src/shared/fieldClassifier.ts

class PositionEngine {
  private static readonly ICON_SIZE = 28;
  private static readonly INSET = 6; // px from field's inner right edge
  private static readonly MIN_FIELD_W = 50; // don't show if field is too narrow

  /**
   * Calculate absolute page coordinates to position the GhostLabel
   * inside the input field, right-aligned, vertically centred.
   */
  static calculate(input: HTMLInputElement): { top: number; left: number; visible: boolean } {
    const rect = input.getBoundingClientRect();
    const style = window.getComputedStyle(input);

    // Visibility gate — do NOT check opacity so React Aria hidden inputs still work
    if (
      rect.width === 0 ||
      rect.height === 0 ||
      style.display === 'none' ||
      style.visibility === 'hidden'
    ) {
      return { top: 0, left: 0, visible: false };
    }

    const paddingLeft = parseFloat(style.paddingLeft) || 0;
    const paddingRight = parseFloat(style.paddingRight) || 0;
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const borderRight = parseFloat(style.borderRightWidth) || 0;
    const rightChrome = paddingRight + borderRight;
    const innerWidth = rect.width - rightChrome - paddingLeft - borderLeft;

    // Field too narrow (either outer width or usable inner width)
    if (rect.width < this.MIN_FIELD_W || innerWidth < this.MIN_FIELD_W) {
      return { top: 0, left: 0, visible: false };
    }

    // Off-screen check (visualViewport aware)
    const vv = window.visualViewport;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvTop = vv ? vv.offsetTop : 0;
    const vw = vv ? vv.width : window.innerWidth;
    const vh = vv ? vv.height : window.innerHeight;
    if (
      rect.bottom < vvTop ||
      rect.top > vvTop + vh ||
      rect.right < vvLeft ||
      rect.left > vvLeft + vw
    ) {
      return { top: 0, left: 0, visible: false };
    }

    const scrollX = window.scrollX || window.pageXOffset;
    const scrollY = window.scrollY || window.pageYOffset;

    // Place icon inside the field, inset from the inner right edge
    const left = rect.right + scrollX - this.ICON_SIZE - this.INSET - rightChrome;
    const top = rect.top + scrollY + (rect.height - this.ICON_SIZE) / 2;

    return { top, left, visible: true };
  }

  /**
   * Check if the input's value is obscuring where the icon would sit.
   * If text is long enough to reach under the icon, nudge opacity.
   */
  static isTextOverlapping(input: HTMLInputElement): boolean {
    if (!input.value) {
      return false;
    }
    if (input.type === 'password') {
      return false;
    } // password dots are narrow

    const style = window.getComputedStyle(input);
    const fontSize = parseFloat(style.fontSize) || 14;
    const fieldWidth = input.getBoundingClientRect().width;
    const paddingLeft = parseFloat(style.paddingLeft) || 0;
    const paddingRight = parseFloat(style.paddingRight) || 0;
    const borderLeft = parseFloat(style.borderLeftWidth) || 0;
    const borderRight = parseFloat(style.borderRightWidth) || 0;
    const innerWidth = Math.max(
      0,
      fieldWidth - paddingLeft - paddingRight - borderLeft - borderRight
    );
    const approxCharWidth = fontSize * 0.6;
    const maxCharsBeforeOverlap = Math.floor(
      (innerWidth - this.ICON_SIZE - this.INSET * 2) / approxCharWidth
    );

    return input.value.length > maxCharsBeforeOverlap;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// §5  G H O S T   L A B E L   W E B   C O M P O N E N T
// ─────────────────────────────────────────────────────────────────────────────

type LabelState = 'idle' | 'loading' | 'success' | 'error' | 'otp-ready';
const ghostLabelObserveMap = new WeakMap<Element, () => void>();
let sharedResizeObserver: ResizeObserver | null = null;

// Export the interface so autoFiller.ts can type-check
export interface GhostLabelElement extends HTMLElement {
  attachToAttribute(input: HTMLInputElement, onClick: () => void): void;
  setState(state: LabelState, autoResetMs?: number): void;
  getFieldType(): FieldType;
  animateExit(): void;
}

export class GhostLabel extends HTMLElement implements GhostLabelElement {
  // ── DOM ──────────────────────────────────────────────────
  private root: ShadowRoot;
  private container: HTMLElement | null = null;
  private tooltipEl: HTMLElement | null = null;

  // ── State ────────────────────────────────────────────────
  private inputElement: HTMLInputElement | null = null;
  private fieldType: FieldType = 'generic';
  private currentState: LabelState = 'idle';
  private isAttached = false;
  private ariaLiveEl: HTMLElement | null = null;
  private unsubscribeTheme: (() => void) | null = null;

  // ── Observers & timers ───────────────────────────────────
  private resizeObserver: ResizeObserver | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private inputObserver: MutationObserver | null = null;
  private positionRafId: number | null = null;
  private stateResetTimer: ReturnType<typeof setTimeout> | null = null;
  private _scrollTimeout: ReturnType<typeof setTimeout> | null = null;
  private _inputChangeTimeout: ReturnType<typeof setTimeout> | null = null;
  private _enterRafId: number | null = null;
  private _exitTimeout: ReturnType<typeof setTimeout> | null = null;
  private _onClickAction: ((e: MouseEvent) => void) | null = null;
  private _onKeyDownAction: ((e: KeyboardEvent) => void) | null = null;
  private _onMouseEnter: () => void;
  private _onMouseLeave: () => void;
  private _onFocus: () => void;
  private _onBlur: () => void;

  // ── Bound methods ────────────────────────────────────────
  private _onScroll: () => void;
  private _onResize: () => void;
  private _onInputChange: () => void;
  private _onDocKeyDown: (e: KeyboardEvent) => void;

  constructor() {
    super();
    // Closed Shadow DOM prevents host-page scripts from mutating internal DOM/listeners.
    this.root = this.attachShadow({ mode: 'closed' });
    this._onMouseEnter = () => {
      this.tooltipEl?.classList.remove('gl-tooltip-dismissed');
      this.positionTooltip();
    };
    this._onMouseLeave = () => {
      this.tooltipEl?.classList.remove('gl-tooltip-dismissed');
    };
    this._onFocus = () => {
      this.tooltipEl?.classList.remove('gl-tooltip-dismissed');
      this.positionTooltip();
    };
    this._onBlur = () => {
      this.tooltipEl?.classList.remove('gl-tooltip-dismissed');
    };

    // Pre-bind for efficient listener add/remove
    this._onScroll = this.schedulePositionUpdateThrottled.bind(this);
    this._onResize = this.schedulePositionUpdateThrottled.bind(this);
    this._onInputChange = this.handleInputValueChange.bind(this);
    this._onDocKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || !this.tooltipEl) {
        return;
      }
      if (!this.tooltipEl.classList.contains('gl-tooltip-dismissed') && this.isTooltipActive()) {
        this.tooltipEl.classList.add('gl-tooltip-dismissed');
        e.preventDefault();
      }
    };
  }

  // ═══════════════════════════════════════════════════════════
  //  LIFECYCLE
  // ═══════════════════════════════════════════════════════════

  connectedCallback(): void {
    this.render();
    this.unsubscribeTheme = initTheme(this);
    this.removeEventListener('mouseenter', this._onMouseEnter);
    this.removeEventListener('mouseleave', this._onMouseLeave);
    this.removeEventListener('focus', this._onFocus);
    this.removeEventListener('blur', this._onBlur);
    this.addEventListener('mouseenter', this._onMouseEnter);
    this.addEventListener('mouseleave', this._onMouseLeave);
    this.addEventListener('focus', this._onFocus);
    this.addEventListener('blur', this._onBlur);

    // Entry animation
    this.classList.add('gl-entering');
    this._enterRafId = requestAnimationFrame(() => {
      this._enterRafId = null;
      this.classList.remove('gl-entering');
    });

    this.updatePosition();
  }

  disconnectedCallback(): void {
    this.cleanup();
  }

  // ═══════════════════════════════════════════════════════════
  //  PUBLIC API
  // ═══════════════════════════════════════════════════════════

  /**
   * Attach this label to an input element with a click handler.
   */
  attachToAttribute(input: HTMLInputElement, onClick: () => void): void {
    if (this.isAttached) {
      return;
    }
    if (evaluateFab(input).presence !== 'active') {
      this.remove();
      return;
    }
    this.isAttached = true;
    this.classList.add('gl-attached');
    this.inputElement = input;
    this.fieldType = classifyField(input);

    // Set appropriate icon based on field type
    this.updateIcon();
    this.updateTooltip();

    // ── Click handler (require genuine user activation) ───
    this._onClickAction = (e: MouseEvent) => {
      e.stopPropagation();
      e.preventDefault();
      if (!e.isTrusted || this.currentState === 'loading') {
        return;
      }
      onClick();
    };
    this.addEventListener('click', this._onClickAction);

    // Keyboard support
    this.setAttribute('tabindex', '0');
    this.setAttribute('role', 'button');
    this.setAttribute('aria-label', getFieldTooltip(this.fieldType));

    this._onKeyDownAction = (e: KeyboardEvent) => {
      if (!e.isTrusted) {
        return;
      }
      if (
        e.key === 'Escape' &&
        this.tooltipEl &&
        !this.tooltipEl.classList.contains('gl-tooltip-dismissed')
      ) {
        this.tooltipEl.classList.add('gl-tooltip-dismissed');
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        if (this.currentState !== 'loading') {
          onClick();
        }
      }
    };
    this.addEventListener('keydown', this._onKeyDownAction);

    // ── Observers ─────────────────────────────────────────

    // Resize observer on the input (Shared)
    if (typeof ResizeObserver !== 'undefined') {
      if (!sharedResizeObserver) {
        sharedResizeObserver = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const updateFn = ghostLabelObserveMap.get(entry.target);
            if (updateFn) {
              updateFn();
            }
          }
        });
      }
      ghostLabelObserveMap.set(input, () => this.schedulePositionUpdate());
      sharedResizeObserver.observe(input);
    }

    // Intersection observer — only update when input is visible in viewport
    if (typeof IntersectionObserver !== 'undefined') {
      this.intersectionObserver = new IntersectionObserver(
        (entries) => {
          const entry = entries[0];
          const visible = entry?.isIntersecting ?? true;
          if (visible) {
            this.style.setProperty('display', 'block', 'important');
            this.schedulePositionUpdate();
          } else {
            this.style.setProperty('display', 'none', 'important');
          }
        },
        { threshold: 0.1 }
      );
      this.intersectionObserver.observe(input);
    }

    // Mutation observer on the input — detect type/disabled/style changes
    this.inputObserver = new MutationObserver(() => {
      if (!input.isConnected || evaluateFab(input).presence !== 'active') {
        this.animateExit();
      } else {
        const newType = classifyField(input);
        if (newType !== this.fieldType) {
          this.fieldType = newType;
          this.updateIcon();
          this.updateTooltip();
        }
        this.schedulePositionUpdate();
      }
    });
    this.inputObserver.observe(input, {
      attributes: true,
      attributeFilter: [
        'type',
        'disabled',
        'readonly',
        'style',
        'class',
        'hidden',
        'data-ghostfill-fab-active',
      ],
    });

    // Listen for value changes to adjust opacity
    input.addEventListener('input', this._onInputChange);

    // Window & visualViewport listeners
    window.addEventListener('scroll', this._onScroll, { capture: true, passive: true });
    window.addEventListener('resize', this._onResize, { passive: true });
    window.visualViewport?.addEventListener('resize', this._onResize);
    window.visualViewport?.addEventListener('scroll', this._onScroll);
    document.addEventListener('keydown', this._onDocKeyDown);

    // Initial position
    this.updatePosition();
  }

  /**
   * Set visual state (loading / success / error / otp-ready / idle).
   */
  setState(state: LabelState, autoResetMs?: number): void {
    if (this.currentState === state) {
      return;
    }
    this.currentState = state;

    if (this.stateResetTimer) {
      clearTimeout(this.stateResetTimer);
      this.stateResetTimer = null;
    }

    if (!this.container) {
      return;
    }

    // Clear previous state classes
    this.container.classList.remove('gl-loading', 'gl-success', 'gl-error', 'gl-otp-ready');

    switch (state) {
      case 'loading':
        this.container.classList.add('gl-loading');
        setHTML(this.container, GhostLabelIcons.SPINNER);
        break;

      case 'success':
        this.container.classList.add('gl-success');
        setHTML(this.container, GhostLabelIcons.SUCCESS);
        break;

      case 'error':
        this.container.classList.add('gl-error');
        setHTML(this.container, GhostLabelIcons.ERROR);
        break;

      case 'otp-ready':
        this.container.classList.add('gl-otp-ready');
        setHTML(this.container, GhostLabelIcons.OTP);
        break;

      case 'idle':
      default:
        this.updateIcon();
        break;
    }

    const fieldName: Record<FieldType, string> = {
      email: 'email address',
      password: 'password',
      otp: 'verification code',
      user: 'name',
      generic: 'field',
    };
    const target = fieldName[this.fieldType];
    const stateLabel: Record<Exclude<LabelState, 'idle'>, string> = {
      loading: `Filling ${target}…`,
      success: `${target[0]?.toUpperCase() ?? ''}${target.slice(1)} filled`,
      error: `Couldn’t fill ${target}. Try again`,
      'otp-ready': 'Verification code ready. Activate to fill',
    };
    const label = state === 'idle' ? getFieldTooltip(this.fieldType) : stateLabel[state];
    this.setAttribute('aria-label', label);
    this.toggleAttribute('aria-busy', state === 'loading');
    if (this.tooltipEl) {
      this.tooltipEl.textContent = label;
    }
    if (this.ariaLiveEl) {
      this.ariaLiveEl.textContent = state === 'idle' || state === 'loading' ? '' : label;
    }

    // Auto-reset to idle
    if (autoResetMs && state !== 'idle') {
      this.stateResetTimer = setTimeout(() => {
        this.setState('idle');
      }, autoResetMs);
    }
  }

  /**
   * Get the detected field type.
   */
  getFieldType(): FieldType {
    return this.fieldType;
  }

  /**
   * Trigger graceful exit animation then remove from DOM.
   */
  animateExit(): void {
    this.classList.add('gl-exiting');
    if (this._exitTimeout) {
      clearTimeout(this._exitTimeout);
    }
    this._exitTimeout = setTimeout(() => {
      this._exitTimeout = null;
      this.remove();
    }, 200);
  }

  // ═══════════════════════════════════════════════════════════
  //  RENDERING
  // ═══════════════════════════════════════════════════════════

  private render(): void {
    this.root.replaceChildren();
    // Apply styles via adoptedStyleSheets where possible (CSP-safe)
    if (
      typeof CSSStyleSheet !== 'undefined' &&
      'replaceSync' in CSSStyleSheet.prototype &&
      'adoptedStyleSheets' in this.root
    ) {
      if (!sharedStyleSheet) {
        sharedStyleSheet = new CSSStyleSheet();
        sharedStyleSheet.replaceSync(STYLES);
      }
      this.root.adoptedStyleSheets = [sharedStyleSheet];
    } else {
      const style = document.createElement('style');
      style.textContent = STYLES;
      this.root.appendChild(style);
    }

    // Container
    this.container = document.createElement('div');
    this.container.className = 'ghost-icon-container';
    setHTML(this.container, GhostLabelIcons.GHOST);
    this.root.appendChild(this.container);

    // Tooltip
    this.tooltipEl = document.createElement('div');
    this.tooltipEl.className = 'gl-tooltip';
    this.tooltipEl.setAttribute('role', 'tooltip');
    this.tooltipEl.textContent = 'GhostFill';
    this.root.appendChild(this.tooltipEl);

    // Aria Live Region
    this.ariaLiveEl = document.createElement('div');
    this.ariaLiveEl.className = 'gl-aria-live';
    this.ariaLiveEl.setAttribute('aria-live', 'polite');
    this.ariaLiveEl.setAttribute('role', 'status');
    this.ariaLiveEl.style.cssText =
      'position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); border: 0;';
    this.root.appendChild(this.ariaLiveEl);
  }

  private updateIcon(): void {
    if (!this.container || this.currentState !== 'idle') {
      return;
    }
    setHTML(this.container, GhostLabelIcons.forFieldType(this.fieldType));
  }

  private updateTooltip(): void {
    if (!this.tooltipEl) {
      return;
    }
    this.tooltipEl.textContent = getFieldTooltip(this.fieldType);
    this.setAttribute('aria-label', getFieldTooltip(this.fieldType));
  }

  private isTooltipActive(): boolean {
    if (this.style.display === 'none') {
      return false;
    }
    try {
      return (
        this.matches(':hover') || this.matches(':focus-visible') || document.activeElement === this
      );
    } catch {
      return document.activeElement === this;
    }
  }

  private positionTooltip(): void {
    if (!this.tooltipEl) {
      return;
    }
    this.tooltipEl.style.setProperty('--gl-tooltip-shift', '0px');
    this.tooltipEl.style.top = '';
    this.tooltipEl.style.bottom = '';
    const rect = this.tooltipEl.getBoundingClientRect();
    const vv = window.visualViewport;
    const vvLeft = vv ? vv.offsetLeft : 0;
    const vvTop = vv ? vv.offsetTop : 0;
    const vvRight = vv ? vv.offsetLeft + vv.width : window.innerWidth;
    const shift = Math.max(vvLeft + 8 - rect.left, Math.min(0, vvRight - 8 - rect.right));
    this.tooltipEl.style.setProperty('--gl-tooltip-shift', `${shift}px`);
    if (rect.top < vvTop + 8) {
      this.tooltipEl.style.top = 'calc(100% + 8px)';
      this.tooltipEl.style.bottom = 'auto';
    }
  }

  // ═══════════════════════════════════════════════════════════
  //  POSITIONING
  // ═══════════════════════════════════════════════════════════

  private schedulePositionUpdate(): void {
    if (this.positionRafId) {
      return;
    }
    this.positionRafId = window.requestAnimationFrame(() => {
      this.positionRafId = null;
      this.updatePosition();
    });
  }

  private schedulePositionUpdateThrottled(): void {
    if (this._scrollTimeout) {
      return;
    }
    this._scrollTimeout = setTimeout(() => {
      this._scrollTimeout = null;
      this.schedulePositionUpdate();
    }, 50);
  }

  private updatePosition(): void {
    if (!this.inputElement) {
      return;
    }

    if (!this.inputElement.isConnected || evaluateFab(this.inputElement).presence !== 'active') {
      this.animateExit();
      return;
    }

    // The focused floating control owns this field; keep its inline fallback out of the way.
    if (this.inputElement.hasAttribute('data-ghostfill-fab-active')) {
      this.style.setProperty('display', 'none', 'important');
      return;
    }

    const pos = PositionEngine.calculate(this.inputElement);

    if (!pos.visible) {
      this.style.setProperty('display', 'none', 'important');
      return;
    }

    this.style.setProperty('display', 'block', 'important');
    this.style.setProperty('position', 'absolute', 'important');
    this.style.setProperty('z-index', '2147483646', 'important');
    this.style.setProperty('top', `${pos.top}px`, 'important');
    this.style.setProperty('left', `${pos.left}px`, 'important');

    // Adjust opacity if user's text would overlap the icon
    if (this.container && this.currentState === 'idle') {
      const overlapping = PositionEngine.isTextOverlapping(this.inputElement);
      this.container.style.opacity = overlapping ? '0.25' : '';
    }
  }

  private handleInputValueChange(): void {
    if (this._inputChangeTimeout) {
      clearTimeout(this._inputChangeTimeout);
    }
    this._inputChangeTimeout = setTimeout(() => {
      this._inputChangeTimeout = null;
      if (!this.inputElement || !this.container || this.currentState !== 'idle') {
        return;
      }
      const overlapping = PositionEngine.isTextOverlapping(this.inputElement);
      this.container.style.opacity = overlapping ? '0.25' : '';
    }, 150);
  }

  // ═══════════════════════════════════════════════════════════
  //  CLEANUP
  // ═══════════════════════════════════════════════════════════

  private cleanup(): void {
    this.unsubscribeTheme?.();
    this.unsubscribeTheme = null;
    if (this.inputElement && sharedResizeObserver) {
      sharedResizeObserver.unobserve(this.inputElement);
      ghostLabelObserveMap.delete(this.inputElement);
    }

    if (this.intersectionObserver) {
      this.intersectionObserver.disconnect();
      this.intersectionObserver = null;
    }

    if (this.inputObserver) {
      this.inputObserver.disconnect();
      this.inputObserver = null;
    }

    if (this.positionRafId) {
      cancelAnimationFrame(this.positionRafId);
      this.positionRafId = null;
    }

    if (this._enterRafId !== null) {
      cancelAnimationFrame(this._enterRafId);
      this._enterRafId = null;
    }

    if (this._exitTimeout) {
      clearTimeout(this._exitTimeout);
      this._exitTimeout = null;
    }

    if (this.stateResetTimer) {
      clearTimeout(this.stateResetTimer);
      this.stateResetTimer = null;
    }

    if (this._inputChangeTimeout) {
      clearTimeout(this._inputChangeTimeout);
      this._inputChangeTimeout = null;
    }

    if (this._scrollTimeout) {
      clearTimeout(this._scrollTimeout);
      this._scrollTimeout = null;
    }

    if (this._onClickAction) {
      this.removeEventListener('click', this._onClickAction);
      this._onClickAction = null;
    }

    if (this._onKeyDownAction) {
      this.removeEventListener('keydown', this._onKeyDownAction);
      this._onKeyDownAction = null;
    }

    this.removeEventListener('mouseenter', this._onMouseEnter);
    this.removeEventListener('mouseleave', this._onMouseLeave);
    this.removeEventListener('focus', this._onFocus);
    this.removeEventListener('blur', this._onBlur);

    if (this.inputElement) {
      this.inputElement.removeEventListener('input', this._onInputChange);
    }

    window.removeEventListener('scroll', this._onScroll, true);
    window.removeEventListener('resize', this._onResize);
    window.visualViewport?.removeEventListener('resize', this._onResize);
    window.visualViewport?.removeEventListener('scroll', this._onScroll);
    document.removeEventListener('keydown', this._onDocKeyDown);

    this.inputElement = null;
    this.container = null;
    this.tooltipEl = null;
    this.isAttached = false;
    this.classList.remove('gl-attached');
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// §6  C U S T O M   E L E M E N T   R E G I S T R A T I O N
// ─────────────────────────────────────────────────────────────────────────────

if (typeof customElements !== 'undefined' && customElements && !customElements.get('ghost-label')) {
  try {
    if (!customElements.get('ghost-label')) {
      customElements.define('ghost-label', GhostLabel);
    }
  } catch (e) {
    // Silently ignore if already defined in another context

    console.debug('[GhostFill] GhostLabel registration skipped:', e);
  }
}
