import { expect, type Locator, type Page } from '@playwright/test';

export class BookletReviewPage {
  readonly waitingForRubricNotice: Locator;
  readonly headerEstimate: Locator;
  readonly receivedPages: Locator;
  readonly previewReportButton: Locator;
  readonly observationsTab: Locator;
  readonly transcriptionTab: Locator;

  constructor(private readonly page: Page) {
    this.waitingForRubricNotice = page.getByTestId('notice-waiting-rubric');
    this.headerEstimate = page.getByTestId('booklet-header-estimate');
    this.receivedPages = page.getByTestId('list-pages-received').getByRole('listitem', { includeHidden: true });
    this.previewReportButton = page.getByTestId('btn-preview-report');
    this.observationsTab = page.getByTestId('tab-booklet-observaciones');
    this.transcriptionTab = page.getByTestId('tab-booklet-transcripcion');
  }

  async expectWaitingForRubric(expectedPages: number): Promise<void> {
    await expect(this.waitingForRubricNotice).toBeVisible();
    await expect(this.receivedPages).toHaveCount(expectedPages);
  }

  async expectReadyWithEstimate(expectedText: string): Promise<void> {
    await expect(this.headerEstimate).toContainText(expectedText);
    await expect(this.previewReportButton).toBeEnabled();
  }

  async previewPdfReport(): Promise<void> {
    const dialog = this.page.getByRole('dialog', { name: 'Informe de la resolución' });
    await this.previewReportButton.click();
    await expect(dialog.getByRole('img', { name: /Página 1/ })).toBeVisible();
    await dialog.getByRole('button', { name: 'Ampliar' }).click();
    await expect(dialog.getByRole('button', { name: 'Ajustar al ancho' })).toHaveText('150 %');
    await this.page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(this.previewReportButton).toBeFocused();
  }
}
