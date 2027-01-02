import { expect, type Locator, type Page } from '@playwright/test';

export class ExamWorkspacePage {
  readonly referenceTab: Locator;
  readonly captureTab: Locator;
  readonly bookletsTab: Locator;
  readonly missingWeightsBanner: Locator;
  readonly weightsMismatchWarning: Locator;
  readonly captureWeightsBlockedAlert: Locator;
  readonly studentCombobox: Locator;
  readonly privacyCheckbox: Locator;
  readonly submitBookletButton: Locator;
  readonly takePhotoButton: Locator;
  readonly cameraDialog: Locator;

  constructor(private readonly page: Page) {
    this.referenceTab = page.getByTestId('tab-exam-referencia');
    this.captureTab = page.getByTestId('tab-exam-captura');
    this.bookletsTab = page.getByTestId('tab-exam-cuadernillos');
    this.missingWeightsBanner = page.getByTestId('missing-weights-prompt');
    this.weightsMismatchWarning = page.getByTestId('weights-mismatch-warning');
    this.captureWeightsBlockedAlert = page.getByTestId('capture-weights-blocked');
    this.studentCombobox = page.getByTestId('select-student-booklet');
    this.privacyCheckbox = page.getByTestId('privacy-review');
    this.submitBookletButton = page.getByTestId('btn-submit-booklet');
    this.takePhotoButton = page.getByTestId('btn-take-photo');
    this.cameraDialog = page.locator('dialog.camera');
  }

  async gotoSectionExams(sectionId: string): Promise<void> {
    await this.page.goto(`/paralelos/${sectionId}/examenes`);
  }

  async gotoExamDetail(sectionId: string, examId: string): Promise<void> {
    await this.page.goto(`/paralelos/${sectionId}/examenes/${examId}`);
  }

  async registerExam(input: {
    readonly elementLabel: string;
    readonly title: string;
    readonly maximumScore: string;
    readonly statementBuffer: Buffer;
  }): Promise<string> {
    await this.page.getByTestId('select-element-exam').selectOption({ label: input.elementLabel });
    await this.page.getByTestId('input-title-exam').fill(input.title);
    await this.page.getByTestId('input-score-exam').fill(input.maximumScore);
    await this.page.getByTestId('input-file-exam-statement').setInputFiles({
      name: 'enunciado-calculo-i.pdf',
      mimeType: 'application/pdf',
      buffer: input.statementBuffer,
    });
    await this.page.getByTestId('btn-register-exam').click();
    await expect(this.page).toHaveURL(/\/paralelos\/[0-9a-f-]{36}\/examenes\/([0-9a-f-]{36})$/u);
    const match = /\/examenes\/([0-9a-f-]{36})$/u.exec(this.page.url());
    return match?.[1] ?? '';
  }

  async assignAllWeightsSequentially(weights: readonly string[]): Promise<void> {
    await this.page.getByRole('button', { name: /^Ponderar /u }).first().click();
    for (let index = 0; index < weights.length; index += 1) {
      const editor = this.page.locator('section.editor');
      await expect(editor).toBeVisible();
      await editor.getByLabel('Puntos').fill(weights[index]!);
      const submitButton = editor.locator('button[type="submit"]');
      await expect(submitButton).toBeEnabled();
      await submitButton.click();
    }
    await expect(
      this.page.getByText('Todas las ponderaciones por ejercicio quedaron completas.'),
    ).toBeVisible();
  }

  async editSingleExerciseWeight(exerciseLabel: string, points: string): Promise<void> {
    await this.page.getByRole('button', { name: exerciseLabel, exact: true }).click();
    await this.page
      .getByRole('button', { name: `Asignar puntaje de ${exerciseLabel}` })
      .click();
    const editor = this.page.locator('section.editor');
    await expect(editor).toBeVisible();
    await editor.getByLabel('Puntos').fill(points);
    const submitButton = editor.locator('button[type="submit"]');
    await expect(submitButton).toBeEnabled();
    await submitButton.click();
    await expect(editor).toBeHidden();
  }

  async attachBookletImages(
    files: ReadonlyArray<{ readonly name: string; readonly mimeType: string; readonly buffer: Buffer }>,
  ): Promise<void> {
    await this.captureTab.click();
    await this.page.getByTestId('input-gallery-booklet').setInputFiles([...files]);
    await expect(this.page.getByTestId('local-page-count')).toContainText(
      `Hojas preparadas en este dispositivo: ${files.length} de ${files.length}.`,
      { timeout: 25_000 },
    );
  }
}
