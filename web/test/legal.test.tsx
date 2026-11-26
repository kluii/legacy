import { render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setLocale } from '../src/lib/i18n';
import { Cgu } from '../src/pages/legal/Cgu';
import { Confidentialite } from '../src/pages/legal/Confidentialite';
import { LegalIndex } from '../src/pages/legal/LegalIndex';
import { MentionsLegales } from '../src/pages/legal/MentionsLegales';

function renderAt(path: string, element: ReactElement) {
  return render(<MemoryRouter initialEntries={[path]}>{element}</MemoryRouter>);
}

function expectNoPlaceholders(container: HTMLElement) {
  expect(container.textContent).not.toMatch(/\{\{|\}\}/);
}

beforeEach(() => setLocale('en'));
afterEach(() => setLocale('en'));

describe('legal pages (FR compliance layer)', () => {
  it('renders the legal index with the three documents', () => {
    const { container } = renderAt('/legal', <LegalIndex />);
    const main = within(screen.getByRole('main'));

    expect(screen.getByRole('heading', { level: 1, name: 'Legal' })).toBeInTheDocument();
    expect(main.getByRole('link', { name: /Legal notices/ })).toHaveAttribute(
      'href',
      '/legal/mentions-legales',
    );
    expect(main.getByRole('link', { name: /Privacy/ })).toHaveAttribute('href', '/legal/confidentialite');
    expect(main.getByRole('link', { name: /Terms of service/ })).toHaveAttribute('href', '/legal/cgu');
    expectNoPlaceholders(container);
  });

  it('renders the legal notices with an Éditeur section in French', () => {
    setLocale('fr');
    const { container } = renderAt('/legal/mentions-legales', <MentionsLegales />);

    expect(screen.getByRole('heading', { level: 1, name: 'Mentions légales' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Éditeur' })).toBeInTheDocument();
    expect(
      within(screen.getByRole('region', { name: 'Éditeur' })).getByText(/L'exploitant de cette instance/),
    ).toBeInTheDocument();
    expectNoPlaceholders(container);
  });

  it('renders the privacy page with the no-tracker statement', () => {
    const { container } = renderAt('/legal/confidentialite', <Confidentialite />);

    expect(screen.getByRole('heading', { level: 1, name: 'Privacy' })).toBeInTheDocument();
    expect(screen.getByText(/no advertising cookies, no analytics, no trackers/i)).toBeInTheDocument();
    expectNoPlaceholders(container);
  });

  it('renders the terms with the template disclaimer', () => {
    const { container } = renderAt('/legal/cgu', <Cgu />);

    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeInTheDocument();
    expect(screen.getByText(/template, not legal advice/i)).toBeInTheDocument();
    expectNoPlaceholders(container);
  });
});
