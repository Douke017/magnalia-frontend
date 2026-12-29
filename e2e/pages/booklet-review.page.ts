import { expect, type Download, type Locator, type Page } from '@playwright/test';

export class BookletReviewPage {
  readonly waitingForRubricNotice: Locator;
  readonly headerEstimate: Locator;
  readonly receiptSummary: Locator;
  readonly downloadReportButton: Locator;
  readonly observationsTab: Locator;
  readonly transcriptionTab: Locator;

  constructor(private readonly page: Page) {
    this.waitingForRubricNotice = page.getByTestId('notice-waiting-rubric');
    this.headerEstimate = page.getByTestId('booklet-header-estimate');
    this.receiptSummary = page.getByTestId('booklet-receipt');
    this.downloadReportButton = page.getByTestId('btn-download-report');
    this.observationsTab = page.getByTestId('tab-booklet-observaciones');
    this.transcriptionTab = page.getByTestId('tab-booklet-transcripcion');
  }

  async expectWaitingForRubric(expectedPages: number): Promise<void> {
    await expect(this.waitingForRubricNotice).toBeVisible();
    await expect(this.receiptSummary).toContainText(`${expectedPages} páginas guardadas`);
  }

  async expectReadyWithEstimate(expectedText: string): Promise<void> {
    await expect(this.headerEstimate).toContainText(expectedText);
    await expect(this.downloadReportButton).toBeEnabled();
  }

  async downloadPdfReport(): Promise<Download> {
    const downloadPromise = this.page.waitForEvent('download');
    await this.downloadReportButton.click();
    return downloadPromise;
  }
}
