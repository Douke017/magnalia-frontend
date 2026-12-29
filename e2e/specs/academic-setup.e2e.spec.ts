import { expect, test } from '../fixtures/magnalia.fixture';
import { createRosterCsvBuffer } from '../support/binary-fixtures';

test.describe('Academic offer, competency element limits, roster import, and subject rubric', () => {
  test('registers sections idempotently and enforces the 4-element competency cap', async ({
    api: _api,
    page,
    sectionsPage,
  }) => {
    await sectionsPage.gotoList();
    await expect(sectionsPage.emptyState).toBeVisible();

    await sectionsPage.registerSection({
      prefix: 'MAT',
      codeNumber: '101',
      baseName: 'Cálculo',
      level: 'I',
      sectionNumber: '1',
    });
    const firstSectionUrl = page.url();

    await sectionsPage.registerSection({
      prefix: 'MAT',
      codeNumber: '101',
      baseName: 'Cálculo',
      level: 'I',
      sectionNumber: '1',
    });
    expect(page.url()).toBe(firstSectionUrl);

    await sectionsPage.gotoList();
    await expect(sectionsPage.sectionsCounter).toContainText('1');

    await page.goto(firstSectionUrl);
    await sectionsPage.addCompetencyElement(1, 'Funciones');
    await sectionsPage.addCompetencyElement(2, 'Límites');
    await sectionsPage.addCompetencyElement(3, 'Derivadas');
    await sectionsPage.addCompetencyElement(4, 'Integrales');

    await expect(sectionsPage.elementsCounter).toContainText('4 / 4 elementos');
    await expect(sectionsPage.enableFourthElementButton).toBeHidden();
    await expect(page.getByTestId('slot-element-5')).toHaveCount(0);
  });

  test('imports valid roster CSV without duplicates and preserves existing roster on atomic 422 row error', async ({
    api,
    page,
    sectionsPage,
  }) => {
    const section = api.seedSection({ designation: 'Paralelo 1' });
    const validCsv = createRosterCsvBuffer([
      ['Estudiante Sintético Uno', 'est.uno@ucb.edu.bo'],
      ['Estudiante Sintético Dos', 'est.dos@ucb.edu.bo'],
    ]);

    await sectionsPage.gotoSectionDetail(section.id);
    await sectionsPage.importRosterFile({
      name: 'nomina-valida.csv',
      mimeType: 'text/csv',
      buffer: validCsv,
    });

    await expect(page.getByTestId('result-import')).toContainText('2 inscripciones nuevas');
    await expect(sectionsPage.rosterCounter).toContainText('2 estudiantes');

    await sectionsPage.importRosterFile({
      name: 'nomina-valida.csv',
      mimeType: 'text/csv',
      buffer: validCsv,
    });
    await expect(page.getByTestId('result-import')).toContainText('0 inscripciones nuevas');
    await expect(sectionsPage.rosterCounter).toContainText('2 estudiantes');

    api.rejectNextRosterImport([{ fila: 3, codigo: 'CORREO_INVALIDO' }]);
    await sectionsPage.importRosterFile({
      name: 'nomina-invalida.csv',
      mimeType: 'text/csv',
      buffer: createRosterCsvBuffer([
        ['Estudiante Sintético Uno Editado', 'est.uno@ucb.edu.bo'],
        ['Estudiante Sin Correo', ''],
      ]),
    });

    await expect(page.getByTestId('error-import-roster')).toBeVisible();
    await expect(page.getByTestId('list-errors-rows')).toContainText('Fila 3');
    await expect(page.getByTestId('list-errors-rows')).toContainText(
      'El correo electrónico no tiene un formato válido.',
    );
    await expect(page.getByTestId('list-roster')).toContainText('Estudiante Sintético Uno');
    await expect(page.getByTestId('list-roster')).not.toContainText('Editado');
  });

  test('shares confirmed subject rubric across sibling sections of the same subject', async ({
    api,
    sectionsPage,
  }) => {
    const primary = api.seedSection({ code: 'MAT-101', name: 'Cálculo I', designation: 'Paralelo 1' });
    const secondary = api.seedSection({ code: 'MAT-101', name: 'Cálculo I', designation: 'Paralelo 2' });

    await sectionsPage.gotoSectionDetail(primary.id);
    await expect(sectionsPage.rubricStatusBadge).toHaveText('Plantilla editable');
    await expect(sectionsPage.rubricActiveCounter).toContainText('3 / 3 activos');

    await sectionsPage.confirmSubjectRubric();

    await sectionsPage.gotoSectionDetail(secondary.id);
    await expect(sectionsPage.rubricStatusBadge).toHaveText('Confirmada');
  });

  test('restores past rubric criteria as a draft before confirmation', async ({ api, sectionsPage, page }) => {
    const section = api.seedSection({ code: 'MAT-101', name: 'Cálculo I', designation: 'Paralelo 1' });
    await sectionsPage.gotoSectionDetail(section.id);
    await sectionsPage.confirmSubjectRubric();
    const name = page.getByTestId('input-rubric-name-1');
    const publish = async () => {
      await page.getByTestId('btn-preview-rubric-impact').click();
      await page.getByTestId('btn-confirm-save-rubric').click();
      await expect(page.getByTestId('rubric-save-success')).toBeVisible();
    };
    await name.fill('Criterio B');
    await publish();
    const restore = async () => {
      await page.getByRole('button', { name: 'Versiones anteriores' }).click();
      await page.locator('.rubric-history summary').first().click();
      await page.getByRole('button', { name: 'Usar como borrador' }).click();
      await expect(name).toHaveValue('Métodos autorizados de Cálculo I');
    };
    await restore();
    await page.getByRole('button', { name: 'Descartar borrador' }).click();
    await expect(name).toHaveValue('Criterio B');
    await restore();
    await publish();
    await sectionsPage.gotoSectionDetail(section.id);
    await expect(name).toHaveValue('Métodos autorizados de Cálculo I');
    await page.getByRole('button', { name: 'Versiones anteriores' }).click();
    await expect(page.locator('.rubric-history summary')).toHaveCount(2);
  });
});
