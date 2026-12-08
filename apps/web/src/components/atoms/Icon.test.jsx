/* eslint-disable local/icon-recipe -- estos tests cubren a propósito la API legada */
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { Icon } from './Icon';

describe('Icon Atom', () => {
    it('resolves semantic ICONS keys to glyphs', () => {
        const { container } = render(<Icon name="CLOSE" />);
        expect(container.textContent).toBe('close');
    });

    it('keeps raw glyph names working (legacy)', () => {
        const { container } = render(<Icon name="payments" />);
        expect(container.textContent).toBe('payments');
    });

    it('applies scale size and tone as classes, without inline styles', () => {
        const { container } = render(<Icon name="WARNING" size="md" tone="warning" />);
        const el = container.firstChild;
        expect(el.className).toMatch(/Icon__root--md/);
        expect(el.className).toMatch(/Icon__root--warning/);
        expect(el.getAttribute('style')).toBeFalsy();
    });

    it('keeps legacy CSS lengths and color working inline', () => {
        const { container } = render(<Icon name="ADD" size="1.1rem" color="red" />);
        const el = container.firstChild;
        expect(el.style.fontSize).toBe('1.1rem');
        expect(el.style.color).toBe('red');
    });

    it('is hidden from assistive tech', () => {
        const { container } = render(<Icon name="ADD" />);
        expect(container.firstChild).toHaveAttribute('aria-hidden', 'true');
    });

    it('renders a button with legacy onIconClick', () => {
        const handleIconClick = vi.fn();
        render(<Icon name="CLOSE" onIconClick={handleIconClick} />);
        fireEvent.click(screen.getByRole('button', { name: 'close' }));
        expect(handleIconClick).toHaveBeenCalledTimes(1);
    });
});
