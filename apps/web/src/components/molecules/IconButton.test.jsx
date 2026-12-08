import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { IconButton } from './IconButton';

describe('IconButton Molecule', () => {
    it('renders an accessible button with label as name and tooltip', () => {
        render(<IconButton icon="CLOSE" label="Cerrar" onClick={() => {}} />);
        const btn = screen.getByRole('button', { name: 'Cerrar' });
        expect(btn).toHaveAttribute('type', 'button');
        expect(btn).toHaveAttribute('title', 'Cerrar');
        expect(btn.textContent).toBe('close');
    });

    it('applies size, tone and variant classes', () => {
        render(<IconButton icon="DELETE" label="Borrar" size="sm" tone="danger" variant="soft" />);
        const cls = screen.getByRole('button').className;
        expect(cls).toMatch(/IconButton__root--sm/);
        expect(cls).toMatch(/IconButton__root--danger/);
        expect(cls).toMatch(/IconButton__root--soft/);
    });

    it('calls onClick, and not when disabled', () => {
        const handleDeleteRow = vi.fn();
        const { rerender } = render(<IconButton icon="DELETE" label="Borrar" onClick={handleDeleteRow} />);
        fireEvent.click(screen.getByRole('button'));
        expect(handleDeleteRow).toHaveBeenCalledTimes(1);

        rerender(<IconButton icon="DELETE" label="Borrar" onClick={handleDeleteRow} disabled />);
        fireEvent.click(screen.getByRole('button'));
        expect(handleDeleteRow).toHaveBeenCalledTimes(1);
    });
});
