import React from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { Toast } from '../src/frontend/ui';

describe('popup toast', () => {
  it('does not render an empty pill after its message clears', () => {
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);

    try {
      flushSync(() => {
        root.render(React.createElement(Toast, { message: null }));
      });
      expect(container.querySelector('.gf-toast')).toBeNull();

      flushSync(() => {
        root.render(React.createElement(Toast, { message: 'Copied' }));
      });
      expect(container.textContent).toContain('Copied');
    } finally {
      flushSync(() => {
        root.unmount();
      });
      container.remove();
    }
  });
});
