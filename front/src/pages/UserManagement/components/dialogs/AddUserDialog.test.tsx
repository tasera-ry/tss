import { i18n } from '@lingui/core';
import { I18nProvider } from '@lingui/react';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from 'react-query';
import { describe, expect, it } from 'vitest';
import { AddUserDialog } from './AddUserDialog';

function renderAddUserDialog() {
  i18n.load('en', {});
  i18n.activate('en');

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <I18nProvider i18n={i18n}>
        <AddUserDialog associationList={[]} />
      </I18nProvider>
    </QueryClientProvider>,
  );
}

describe('AddUserDialog', () => {
  it('shows validation error when submitted with an empty username', async () => {
    renderAddUserDialog();

    fireEvent.click(screen.getByRole('button', { name: 'Create new user' }));
    fireEvent.click(screen.getByTestId('AddUserDialog-Save'));

    expect(await screen.findByText('Username is required')).toBeInTheDocument();
  });
});