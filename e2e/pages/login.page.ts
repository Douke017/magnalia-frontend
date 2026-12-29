import { expect, type Locator, type Page } from '@playwright/test';

export class LoginPage {
  readonly heading: Locator;
  readonly notice: Locator;
  readonly signInButton: Locator;
  readonly pendingLogoutAlert: Locator;
  readonly retryLogoutButton: Locator;

  constructor(private readonly page: Page) {
    this.heading = page.getByRole('heading', { name: 'Plataforma de calificación docente' });
    this.notice = page.getByTestId('notice-login');
    this.signInButton = page.getByTestId('btn-sign-in-google');
    this.pendingLogoutAlert = page.getByTestId('state-error-logout');
    this.retryLogoutButton = page.getByTestId('btn-retry-logout');
  }

  async goto(): Promise<void> {
    await this.page.goto('/login');
  }

  async expectRedirectedForMissingSession(): Promise<void> {
    await expect(this.page).toHaveURL(/\/login\?motivo=sesion$/u);
    await expect(this.heading).toBeVisible();
    await expect(this.notice).toContainText('Inicia sesión con tu cuenta universitaria');
    await expect(this.signInButton).toBeVisible();
  }

  async expectRedirectedAfterSignOut(): Promise<void> {
    await expect(this.page).toHaveURL(/\/login\?motivo=cerrada$/u);
    await expect(this.heading).toBeVisible();
    await expect(this.signInButton).toBeVisible();
  }
}
