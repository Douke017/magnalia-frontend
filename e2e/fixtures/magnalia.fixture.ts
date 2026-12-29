import { test as base } from '@playwright/test';
import { BookletReviewPage } from '../pages/booklet-review.page';
import { ExamWorkspacePage } from '../pages/exam-workspace.page';
import { LoginPage } from '../pages/login.page';
import { SectionsPage } from '../pages/sections.page';
import { MockMagnaliaApi } from '../support/mock-magnalia-api';

export interface MagnaliaFixtures {
  readonly api: MockMagnaliaApi;
  readonly loginPage: LoginPage;
  readonly sectionsPage: SectionsPage;
  readonly examWorkspacePage: ExamWorkspacePage;
  readonly bookletReviewPage: BookletReviewPage;
}

export const test = base.extend<MagnaliaFixtures>({
  api: async ({ page }, use) => {
    const api = new MockMagnaliaApi();
    await api.attach(page);
    await use(api);
  },
  loginPage: async ({ page }, use) => {
    await use(new LoginPage(page));
  },
  sectionsPage: async ({ page }, use) => {
    await use(new SectionsPage(page));
  },
  examWorkspacePage: async ({ page }, use) => {
    await use(new ExamWorkspacePage(page));
  },
  bookletReviewPage: async ({ page }, use) => {
    await use(new BookletReviewPage(page));
  },
});

export { expect } from '@playwright/test';
