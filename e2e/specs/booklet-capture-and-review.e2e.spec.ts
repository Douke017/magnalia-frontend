import { expect, test } from '../fixtures/magnalia.fixture';
import { createMinimalPdfBuffer, createSolidPngBuffer } from '../support/binary-fixtures';

test.describe('Booklet local privacy gate, waiting for rubric, grading, and PDF download', () => {
  test('prepares pages locally, enforces student and privacy confirmation, waits for rubric, and downloads PDF report', async ({
    api,
    page,
    sectionsPage,
    examWorkspacePage,
    bookletReviewPage,
  }) => {
    const section = api.seedSection({
      elements: ['Funciones y límites'],
      roster: [
        ['Estudiante Prueba Alfa', 'est.alfa@ucb.edu.bo'],
        ['Estudiante Prueba Beta', 'est.beta@ucb.edu.bo'],
      ],
    });

    await examWorkspacePage.gotoSectionExams(section.id);
    const examId = await examWorkspacePage.registerExam({
      elementLabel: 'Funciones y límites',
      title: 'Primer Parcial Cálculo I',
      maximumScore: '21',
      statementBuffer: createMinimalPdfBuffer('Enunciado Calculo I'),
    });

    await examWorkspacePage.assignAllWeightsSequentially([
      '4,2',
      '4,2',
      '1,4',
      '1,4',
      '1,4',
      '4,2',
      '4,2',
    ]);

    const blankSheet = createSolidPngBuffer(96, 128, 250);
    await examWorkspacePage.attachBookletImages([
      { name: 'hoja-1.png', mimeType: 'image/png', buffer: blankSheet },
      { name: 'hoja-2.png', mimeType: 'image/png', buffer: blankSheet },
      { name: 'hoja-3.png', mimeType: 'image/png', buffer: blankSheet },
    ]);

    await expect(examWorkspacePage.privacyCheckbox).toBeDisabled();
    await expect(examWorkspacePage.submitBookletButton).toBeDisabled();

    await examWorkspacePage.studentCombobox.fill('Apellido Inexistente');
    await expect(page.getByText('No hay coincidencias en este paralelo.')).toBeVisible();

    await examWorkspacePage.studentCombobox.fill('Alfa');
    await page.getByRole('option', { name: /Estudiante Prueba Alfa/u }).click();

    await expect(examWorkspacePage.privacyCheckbox).toBeEnabled();
    await expect(examWorkspacePage.submitBookletButton).toBeDisabled();

    await examWorkspacePage.privacyCheckbox.check();
    await expect(examWorkspacePage.submitBookletButton).toBeEnabled();
    await examWorkspacePage.submitBookletButton.click();

    await expect(page).toHaveURL(
      /\/paralelos\/[0-9a-f-]{36}\/examenes\/[0-9a-f-]{36}\/cuadernillos\/([0-9a-f-]{36})$/u,
    );
    const bookletId = /\/cuadernillos\/([0-9a-f-]{36})$/u.exec(page.url())?.[1] ?? '';

    await bookletReviewPage.expectWaitingForRubric(3);

    await sectionsPage.gotoSectionDetail(section.id);
    await sectionsPage.confirmSubjectRubric();
    api.completeBookletEvaluation(section.id, examId, bookletId);

    await page.goto(`/paralelos/${section.id}/examenes/${examId}/cuadernillos/${bookletId}`);
    await bookletReviewPage.expectReadyWithEstimate('16,8 de 21 puntos');

    const download = await bookletReviewPage.downloadPdfReport();
    expect(download.suggestedFilename()).toMatch(/\.pdf$/u);
  });
});
