import { render, screen } from '@testing-library/react';
import Main from './Main';

test('renders Google Drive login button', () => {
  render(<Main />);
  const loginButton = screen.getByRole('button', { name: /google drive login/i });
  expect(loginButton).toBeInTheDocument();
});
