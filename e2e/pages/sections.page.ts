import { expect, type Locator, type Page } from '@playwright/test';

export interface CreateSectionFormInput {
  readonly prefix: string;
  readonly codeNumber: string;
  readonly baseName: string;
  readonly level?: 'I' | 'II' | 'III' | 'IV' | 'V' | '';
  readonly sectionNumber: '1' | '2' | '3' | '4' | '5' | '6' | '7';
}

export class SectionsPage {
  readonly emptyState: Locator;
  readonly sectionsCounter: Locator;
  readonly newSectionLink: Locator;
  readonly logoutButton: Locator;
  readonly elementsCounter: Locator;
  readonly enableFourthElementButton: Locator;
  readonly rubricStatusBadge: Locator;
  readonly rubricActiveCounter: Locator;
  readonly rosterCounter: Locator;

  constructor(private readonly page: Page) {
    this.emptyState = page.getByTestId('state-empty');
    this.sectionsCounter = page.getByTestId('count-sections');
    this.newSectionLink = page.getByTestId('btn-new-section');
    this.logoutButton = page.getByTestId('btn-close-session');
    this.elementsCounter = page.getByTestId('count-elements');
    this.enableFourthElementButton = page.getByTestId('btn-enable-fourth-element');
    this.rubricStatusBadge = page.getByTestId('rubric-status-badge');
    this.rubricActiveCounter = page.getByTestId('rubric-active-count');
    this.rosterCounter = page.getByTestId('count-roster');
  }

  async gotoList(): Promise<void> {
    await this.page.goto('/paralelos');
  }

  async gotoSectionDetail(sectionId: string): Promise<void> {
    await this.page.goto(`/paralelos/${sectionId}`);
  }

  async registerSection(input: CreateSectionFormInput): Promise<void> {
    await this.page.goto('/paralelos/nuevo');
    await this.page.getByTestId('input-subject-prefix').fill(input.prefix);
    await this.page.getByTestId('input-subject-number').fill(input.codeNumber);
    await this.page.getByTestId('input-subject-name').fill(input.baseName);
    if (input.level !== undefined) {
      await this.page.getByTestId('select-subject-level').selectOption(input.level);
    }
    await this.page.getByTestId('select-section-number').selectOption(input.sectionNumber);
    await this.page.getByTestId('btn-save-section').click();
    await expect(this.page).toHaveURL(/\/paralelos\/[0-9a-f-]{36}$/u);
  }

  async addCompetencyElement(slotNumber: number, name: string): Promise<void> {
    if (slotNumber === 4) {
      await this.enableFourthElementButton.click();
    }
    await this.page.getByTestId(`input-element-${slotNumber}`).fill(name);
    await this.page.getByTestId(`btn-add-element-${slotNumber}`).click();
    await expect(this.page.getByTestId('element-saved')).toContainText(name);
  }

  async importRosterFile(file: {
    readonly name: string;
    readonly mimeType: string;
    readonly buffer: Buffer;
  }): Promise<void> {
    const details = this.page.getByTestId('panel-roster').locator('details.roster-import');
    const isOpen = await details.evaluate((el) => (el as HTMLDetailsElement).open);
    if (!isOpen) {
      await details.locator('summary').click();
    }
    await this.page.getByTestId('input-file-roster').setInputFiles(file);
    await this.page.getByTestId('btn-import-roster').click();
  }

  async confirmSubjectRubric(): Promise<void> {
    await this.page.getByTestId('input-rubric-name-1').fill('Métodos autorizados de Cálculo I');
    await this.page.getByTestId('btn-preview-rubric-impact').click();
    await expect(this.page.getByTestId('rubric-impact-dialog')).toBeVisible();
    await this.page.getByTestId('btn-confirm-save-rubric').click();
    await expect(this.rubricStatusBadge).toHaveText('Confirmada');
  }
}
