import { afterEach, describe, expect, it, vi } from 'vitest';
import { GhostLabel } from '../src/content/ui/GhostLabel';
import { isCssVisuallyConcealed, isElementSafelyVisible } from '../src/shared/elementVisibility';

function mockBox(el: HTMLElement, rect: Partial<DOMRect>): void {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    x: rect.left ?? 20,
    y: rect.top ?? 20,
    left: rect.left ?? 20,
    top: rect.top ?? 20,
    right: rect.right ?? (rect.left ?? 20) + (rect.width ?? 220),
    bottom: rect.bottom ?? (rect.top ?? 20) + (rect.height ?? 36),
    width: rect.width ?? 220,
    height: rect.height ?? 36,
    toJSON: () => ({}),
  });
}

describe('Leaky Autofill CSS visual concealment guards', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('allows visibly rendered inputs including normally scrolled inputs above the fold', () => {
    const visible = document.createElement('input');
    visible.type = 'password';
    document.body.appendChild(visible);
    mockBox(visible, { left: 40, top: 120, width: 240, height: 38 });
    expect(isElementSafelyVisible(visible)).toBe(true);

    // A long signup page scrolled past the email field can place rect.top slightly negative.
    const scrolledPast = document.createElement('input');
    scrolledPast.type = 'email';
    document.body.appendChild(scrolledPast);
    mockBox(scrolledPast, { left: 40, top: -600, bottom: -560, width: 240, height: 40 });
    expect(isElementSafelyVisible(scrolledPast)).toBe(true);
  });

  it.each([
    ['clip-path inset(50%)', { clipPath: 'inset(50%)' }],
    ['clip-path circle(0)', { clipPath: 'circle(0px)' }],
    ['clip-path polygon(0 0)', { clipPath: 'polygon(0 0, 0 0, 0 0)' }],
    ['content-visibility hidden', { contentVisibility: 'hidden' }],
    ['clip rect(0, 0, 0, 0)', { clip: 'rect(0px, 0px, 0px, 0px)' }],
    ['filter opacity(0)', { filter: 'opacity(0)' }],
    ['visibility collapse', { visibility: 'collapse' }],
    ['opacity 0', { opacity: '0' }],
  ])('blocks direct CSS concealment technique: %s', (_label, styles) => {
    const input = document.createElement('input');
    input.type = 'password';
    Object.assign(input.style, styles);
    document.body.appendChild(input);
    mockBox(input, { width: 220, height: 36 });

    expect(isElementSafelyVisible(input)).toBe(false);
    expect(isCssVisuallyConcealed(window.getComputedStyle(input))).toBe(true);
  });

  it('blocks ancestor opacity:0, content-visibility:hidden, clip-path, inert, and collapsed overflow wrappers', () => {
    const traps: Array<(wrapper: HTMLElement) => void> = [
      (w) => {
        w.style.opacity = '0';
      },
      (w) => {
        w.style.contentVisibility = 'hidden';
      },
      (w) => {
        w.style.clipPath = 'inset(50%)';
      },
      (w) => {
        w.setAttribute('inert', '');
      },
      (w) => {
        w.style.overflow = 'hidden';
        w.style.maxHeight = '0px';
      },
    ];

    for (const applyTrap of traps) {
      const wrapper = document.createElement('div');
      applyTrap(wrapper);
      const input = document.createElement('input');
      input.type = 'email';
      wrapper.appendChild(input);
      document.body.appendChild(wrapper);
      mockBox(input, { width: 240, height: 38 });

      expect(isElementSafelyVisible(input)).toBe(false);
    }
  });

  it('blocks 1x1 .sr-only boxes, zero-size transform collapse, and -9999px offscreen honeypots', () => {
    const tiny = document.createElement('input');
    document.body.appendChild(tiny);
    mockBox(tiny, { width: 1, height: 1 });
    expect(isElementSafelyVisible(tiny)).toBe(false);

    const zero = document.createElement('input');
    document.body.appendChild(zero);
    mockBox(zero, { width: 0, height: 0 });
    expect(isElementSafelyVisible(zero)).toBe(false);

    const offscreen = document.createElement('input');
    document.body.appendChild(offscreen);
    mockBox(offscreen, { left: -9999, right: -9799, top: 20, bottom: 56, width: 200, height: 36 });
    expect(isElementSafelyVisible(offscreen)).toBe(false);
  });
});

describe('GhostLabel UI-spoofing and closed-shadow hardening', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('uses a closed ShadowRoot and ignores untrusted synthetic script clicks/keydowns', () => {
    const field = document.createElement('input');
    field.type = 'email';
    document.body.appendChild(field);
    mockBox(field, { left: 40, top: 40, width: 240, height: 40 });

    const onTrigger = vi.fn();
    const label = new GhostLabel();
    document.body.appendChild(label);
    label.attachToAttribute(field, onTrigger);

    // Closed Shadow DOM hides internal buttons/listeners from host-page scripts.
    expect(label.shadowRoot).toBeNull();

    // Untrusted synthetic DOM events emitted by page JS (e.isTrusted === false) must not trigger fill.
    label.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
    label.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    );
    expect(onTrigger).not.toHaveBeenCalled();

    label.remove();
  });
});
