import { expect, test } from '../fixtures/magnalia.fixture';
import { createMinimalPdfBuffer } from '../support/binary-fixtures';

test.describe('Exam statement upload, SSE reference notification, and 21-point scale validation', () => {
  test('surfaces in-app notification when reference finishes while browsing another route', async ({
    api,
    page,
    examWorkspacePage,
  }) => {
    const section = api.seedSection({
      elements: ['Funciones y límites'],
    });
    api.keepNextExamReferenceProcessing();

    await examWorkspacePage.gotoSectionExams(section.id);
    const examId = await examWorkspacePage.registerExam({
      elementLabel: 'Funciones y límites',
      title: 'Primer Parcial Cálculo I',
      maximumScore: '21',
      statementBuffer: createMinimalPdfBuffer('Enunciado Calculo I'),
    });

    await expect(page.getByTestId('state-reference-badge')).toContainText('Preparando solucionario');

    await page.getByRole('link', { name: 'Magnalia · Mis asignaturas' }).click();
    await expect(page).toHaveURL(/\/paralelos$/u);
    api.completeExamReference(section.id, examId);

    const toast = page.getByText('Solucionario del enunciado listo.');
    await expect(toast).toBeVisible({ timeout: 25_000 });
    await page.getByRole('link', { name: 'Ver' }).click();
    await expect(page).toHaveURL(new RegExp(`/examenes/${examId}$`, 'u'));
    await expect(page.getByTestId('state-reference-badge')).toContainText('Solucionario del enunciado listo');
  });

  test('rejects 3-decimal weights, blocks capture on scale mismatch, and unlocks capture at exact 21 points', async ({
    api,
    page,
    examWorkspacePage,
  }) => {
    const section = api.seedSection({
      elements: ['Funciones y límites'],
      roster: [['Estudiante Prueba A', 'est.a@ucb.edu.bo']],
    });

    await examWorkspacePage.gotoSectionExams(section.id);
    await examWorkspacePage.registerExam({
      elementLabel: 'Funciones y límites',
      title: 'Primer Parcial Cálculo I',
      maximumScore: '21',
      statementBuffer: createMinimalPdfBuffer('Enunciado Calculo I'),
    });

    await expect(examWorkspacePage.missingWeightsBanner).toContainText(
      'Faltan ponderaciones por ejercicio (7 de 7 ejercicios sin puntaje máximo)',
    );
    await examWorkspacePage.captureTab.click();
    await expect(examWorkspacePage.captureWeightsBlockedAlert).toBeVisible();

    await examWorkspacePage.referenceTab.click();
    await page.getByRole('button', { name: /^Ponderar /u }).first().click();
    const editor = page.locator('section.editor');
    await editor.getByLabel('Puntos').fill('4,205');
    await expect(page.locator('#criterion-maximum-error')).toContainText('hasta dos decimales');
    await expect(editor.locator('button[type="submit"]')).toBeDisabled();
    await editor.getByRole('button', { name: 'Cancelar' }).click();

    await examWorkspacePage.assignAllWeightsSequentially([
      '4,2',
      '4,2',
      '1,4',
      '1,4',
      '1,4',
      '4,2',
      '10',
    ]);
    await expect(examWorkspacePage.weightsMismatchWarning).toContainText('26,8 pts');
    await examWorkspacePage.captureTab.click();
    await expect(examWorkspacePage.captureWeightsBlockedAlert).toContainText('26,8 pts');

    await examWorkspacePage.referenceTab.click();
    await examWorkspacePage.editSingleExerciseWeight('Ejercicio 5', '4,2');
    await expect(examWorkspacePage.weightsMismatchWarning).toBeHidden();

    await page.reload();
    await examWorkspacePage.captureTab.click();
    await expect(examWorkspacePage.captureWeightsBlockedAlert).toBeHidden();
    await expect(page.getByTestId('btn-attach-photos')).toBeEnabled();
  });
});
