import { expect, test } from '../fixtures/magnalia.fixture';

test.describe('Institutional authentication and session lifecycle', () => {
  test('redirects unauthenticated access on protected routes to login with session notice', async ({
    api,
    sectionsPage,
    loginPage,
  }) => {
    api.setAuthenticated(false);

    await sectionsPage.gotoList();

    await loginPage.expectRedirectedForMissingSession();
  });

  test('revokes active teacher session on logout and blocks subsequent navigation until sign-in', async ({
    api,
    sectionsPage,
    loginPage,
  }) => {
    const seeded = api.seedSection({ designation: 'Paralelo 1' });

    await sectionsPage.gotoSectionDetail(seeded.id);
    await expect(sectionsPage.elementsCounter).toBeVisible();

    await sectionsPage.logoutButton.click();
    await loginPage.expectRedirectedAfterSignOut();

    await sectionsPage.gotoSectionDetail(seeded.id);
    await loginPage.expectRedirectedForMissingSession();
  });

  test('hides academic data when logout confirmation fails and completes sign-out on retry', async ({
    api,
    sectionsPage,
    loginPage,
  }) => {
    api.seedSection({ designation: 'Paralelo 1' });
    api.simulateNextLogoutNetworkFailure();

    await sectionsPage.gotoList();
    await expect(sectionsPage.sectionsCounter).toBeVisible();

    await sectionsPage.logoutButton.click();

    await expect(loginPage.pendingLogoutAlert).toBeVisible();
    await expect(sectionsPage.sectionsCounter).toBeHidden();

    await loginPage.retryLogoutButton.click();
    await loginPage.expectRedirectedAfterSignOut();
  });
});
