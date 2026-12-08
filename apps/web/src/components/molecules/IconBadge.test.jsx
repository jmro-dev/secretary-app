import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { IconBadge } from './IconBadge';

describe('IconBadge Molecule', () => {
    it('renders the glyph inside a decorative box by default', () => {
        const { container } = render(<IconBadge icon="WARNING" tone="warning" />);
        const root = container.firstChild;
        expect(root).toHaveAttribute('aria-hidden', 'true');
        expect(root.className).toMatch(/IconBadge__root--md/);
        expect(root.className).toMatch(/IconBadge__root--warning/);
        expect(root.className).toMatch(/IconBadge__root--circle/);
        expect(root.textContent).toBe('warning');
    });

    it('scales the inner icon with the box size', () => {
        const { container } = render(<IconBadge icon="CHECK" size="xl" shape="square" />);
        expect(container.firstChild.className).toMatch(/IconBadge__root--square/);
        expect(container.querySelector('[class*="Icon__root--hero"]')).not.toBeNull();
    });

    it('is announced as an image when labelled', () => {
        render(<IconBadge icon="CHECK" tone="success" label="Confirmado" />);
        expect(screen.getByRole('img', { name: 'Confirmado' })).toBeInTheDocument();
    });
});
