import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { PageShell } from '../src/components/PageShell';
import { Landing } from '../src/pages/Landing';

describe("PageShell footer — Will's mandatory standing rule (docs/01 §7)", () => {
  it("renders 'Made with <3 by Wyliam' linking https://wyliam.dev", () => {
    render(
      <MemoryRouter>
        <PageShell>
          <div>content</div>
        </PageShell>
      </MemoryRouter>,
    );
    const link = screen.getByTestId('footer-credit');
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', 'https://wyliam.dev');
    expect(link).toHaveTextContent('Made with <3 by Wyliam');
  });

  it('lists the legal documents without changing the credit line', () => {
    render(
      <MemoryRouter>
        <PageShell>
          <div>content</div>
        </PageShell>
      </MemoryRouter>,
    );
    expect(screen.getByRole('link', { name: 'Legal notices' })).toHaveAttribute(
      'href',
      '/legal/mentions-legales',
    );
    expect(screen.getByRole('link', { name: 'Privacy' })).toHaveAttribute('href', '/legal/confidentialite');
    expect(screen.getByRole('link', { name: 'ToS' })).toHaveAttribute('href', '/legal/cgu');
  });

  it('a page (Landing) rendered via PageShell still carries the footer link', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Landing />
      </MemoryRouter>,
    );
    const link = screen.getByTestId('footer-credit');
    expect(link).toBeInTheDocument();
    expect(link).toHaveAttribute('href', 'https://wyliam.dev');
    // landing CTAs present (stub wiring check)
    expect(screen.getByRole('link', { name: 'Log in' })).toBeInTheDocument();
    expect(screen.getAllByText('Create a board').length).toBeGreaterThan(0);
  });
});
