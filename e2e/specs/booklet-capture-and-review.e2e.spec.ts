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

  test('verifies HD camera WYSIWYG capture, OCR auto-select and override, sliderless header privacy, MathML escapes, and T8 cancel dialog', async ({
    api,
    page,
    sectionsPage,
    examWorkspacePage,
    bookletReviewPage,
  }) => {
    await page.addInitScript(() => {
      interface CameraHarnessWindow {
        __cameraMode?: 'deny' | 'hd';
        __lastCameraConstraints?: MediaStreamConstraints;
      }
      const win = window as unknown as CameraHarnessWindow;
      win.__cameraMode = 'deny';

      const drawSyntheticExamSheet = (): MediaStream => {
        const canvas = document.createElement('canvas');
        canvas.width = 1200;
        canvas.height = 1600;
        const ctx = canvas.getContext('2d')!;
        const paintFrame = () => {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = '#111111';
          ctx.font = 'bold 46px sans-serif';
          ctx.fillText('Nombre: Estudiante Prueba Alfa', 110, 145);
          ctx.font = '38px serif';
          ctx.fillText('1) f(x) = x + 1/x', 110, 360);
        };
        paintFrame();
        const stream = canvas.captureStream(15);
        const pump = window.setInterval(paintFrame, 60);
        stream.getVideoTracks().forEach((track) => {
          const originalStop = track.stop.bind(track);
          track.stop = () => {
            window.clearInterval(pump);
            originalStop();
          };
        });
        return stream;
      };

      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: {
          getUserMedia: async (constraints: MediaStreamConstraints) => {
            win.__lastCameraConstraints = constraints;
            if (win.__cameraMode === 'deny') {
              throw new DOMException('Permission denied', 'NotAllowedError');
            }
            return drawSyntheticExamSheet();
          },
        },
      });
    });

    const section = api.seedSection({
      elements: ['Funciones y límites'],
      roster: [
        ['Estudiante Prueba Alfa', 'est.alfa@ucb.edu.bo'],
        ['Estudiante Prueba Beta', 'est.beta@ucb.edu.bo'],
      ],
    });
    await sectionsPage.gotoSectionDetail(section.id);
    await sectionsPage.confirmSubjectRubric();

    await examWorkspacePage.gotoSectionExams(section.id);
    const examId = await examWorkspacePage.registerExam({
      elementLabel: 'Funciones y límites',
      title: 'Primer Parcial Cálculo I',
      maximumScore: '21',
      statementBuffer: createMinimalPdfBuffer('Enunciado Calculo I'),
    });

    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);
    await expect(page.getByText(/Demostración/u).first()).toBeVisible();
    await expect(page.getByText(/Composición/u).first()).toBeVisible();

    await examWorkspacePage.assignAllWeightsSequentially([
      '4,2',
      '4,2',
      '1,4',
      '1,4',
      '1,4',
      '4,2',
      '4,2',
    ]);

    await examWorkspacePage.captureTab.click();
    await examWorkspacePage.takePhotoButton.click();
    await expect(examWorkspacePage.cameraDialog).toBeVisible();
    await expect(examWorkspacePage.cameraDialog.getByRole('alert')).toContainText(
      'El permiso de cámara fue denegado.',
    );
    await expect(
      examWorkspacePage.cameraDialog.getByRole('button', { name: 'Adjuntar fotos' }),
    ).toBeVisible();
    await examWorkspacePage.cameraDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(examWorkspacePage.cameraDialog).toBeHidden();

    await page.evaluate(() => {
      (window as unknown as { __cameraMode?: 'deny' | 'hd' }).__cameraMode = 'hd';
    });
    await examWorkspacePage.takePhotoButton.click();
    await expect(examWorkspacePage.cameraDialog).toBeVisible();

    const shutterButton = examWorkspacePage.cameraDialog.getByRole('button', { name: 'Tomar' });
    await expect(shutterButton).toBeVisible();
    await shutterButton.click();
    await examWorkspacePage.cameraDialog.getByRole('button', { name: 'Repetir' }).click();
    await expect(shutterButton).toBeVisible();
    await shutterButton.click();
    await examWorkspacePage.cameraDialog.getByRole('button', { name: 'Usar foto' }).click();

    await expect(examWorkspacePage.cameraDialog).toContainText('1 hoja aceptada', {
      timeout: 25_000,
    });
    await shutterButton.click();
    await examWorkspacePage.cameraDialog.getByRole('button', { name: 'Terminar' }).click();
    await expect(examWorkspacePage.cameraDialog).toBeHidden();

    const requestedVideoConstraints = await page.evaluate(
      () =>
        (window as unknown as { __lastCameraConstraints?: MediaStreamConstraints })
          .__lastCameraConstraints?.video,
    );
    expect(requestedVideoConstraints).toEqual({
      facingMode: { ideal: 'environment' },
      width: { ideal: 2560 },
      height: { ideal: 1920 },
    });

    await expect(page.getByTestId('local-page-count')).toContainText(
      'Hojas preparadas en este dispositivo: 1 de 1.',
    );
    await expect(examWorkspacePage.studentCombobox).toHaveValue('Estudiante Prueba Alfa');
    await expect(page.getByText(/Nombre leído en las hojas/u)).toBeVisible();
    await expect(page.getByTestId('draft-page-1')).toContainText('Zonas ocultas: 1');

    await examWorkspacePage.studentCombobox.fill('Beta');
    await page.getByRole('option', { name: /Estudiante Prueba Beta/u }).click();
    await expect(examWorkspacePage.studentCombobox).toHaveValue('Estudiante Prueba Beta');
    await expect(page.getByText(/Inscripción seleccionada/u)).toBeVisible();

    const blankSheet = createSolidPngBuffer(96, 128, 250);
    await page
      .getByTestId('input-gallery-booklet')
      .setInputFiles([{ name: 'hoja-2.png', mimeType: 'image/png', buffer: blankSheet }]);
    await expect(page.getByTestId('local-page-count')).toContainText(
      'Hojas preparadas en este dispositivo: 2 de 2.',
      { timeout: 25_000 },
    );

    await page.getByTestId('btn-move-page-down-1').click();
    await expect(page.getByTestId('draft-page-2')).toContainText('Zonas ocultas: 1');

    await page
      .getByTestId('draft-page-1')
      .locator('input[type="file"]')
      .setInputFiles({ name: 'hoja-sustituida.png', mimeType: 'image/png', buffer: blankSheet });
    await expect(page.getByTestId('local-page-count')).toContainText(
      'Hojas preparadas en este dispositivo: 2 de 2.',
      { timeout: 25_000 },
    );

    await expect(page.getByRole('button', { name: 'Revisar privacidad' })).toBeVisible();
    await expect(page.getByTestId('badge-pending-booklets')).toHaveText('2');
    await page.getByRole('button', { name: 'Editar hoja 1' }).click();
    const reviewDialog = page.locator('app-page-review dialog');
    await expect(reviewDialog).toBeVisible();
    await expect(reviewDialog.locator('input[type="range"]')).toHaveCount(0);
    await expect(reviewDialog.getByRole('button', { name: 'Quitar contraste' })).toHaveCount(0);
    await expect(reviewDialog.getByRole('button', { name: 'Encuadrar' })).toHaveCount(0);
    await expect(reviewDialog.getByRole('button', { name: 'Ocultar encabezado' })).toHaveCount(0);
    await reviewDialog.getByRole('button', { name: 'Recortar' }).click();
    const topCropEdge = reviewDialog.getByRole('button', { name: 'Recortar borde superior' });
    await expect(topCropEdge).toBeVisible();
    await topCropEdge.focus();
    await page.keyboard.press('ArrowDown');
    await reviewDialog.getByRole('button', { name: 'Aplicar recorte' }).click();
    await reviewDialog.getByRole('button', { name: 'Ver copia protegida' }).click();
    await reviewDialog.getByRole('button', { name: 'Guardar cambios' }).click();
    await expect(reviewDialog).toBeHidden();

    await examWorkspacePage.privacyCheckbox.check();
    await expect(examWorkspacePage.submitBookletButton).toBeEnabled();
    await examWorkspacePage.submitBookletButton.click();

    await bookletReviewPage.expectReadyWithEstimate('16,8 de 21 puntos');
    await bookletReviewPage.transcriptionTab.click();
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);
    await expect(page.getByText(/①/u)).toBeVisible();

    await examWorkspacePage.gotoExamDetail(section.id, examId);
    await expect(page.getByTestId('badge-pending-booklets')).toHaveText('1');
    await examWorkspacePage.bookletsTab.click();
    const deleteTrigger = page.getByRole('button', { name: 'Eliminar' });
    await expect(deleteTrigger).toBeVisible();
    await deleteTrigger.click();
    const removeDialog = page.locator('app-remove-action dialog');
    await expect(removeDialog).toBeVisible();
    await removeDialog.getByRole('button', { name: 'Cancelar' }).click();
    await expect(removeDialog).toBeHidden();
    expect(api.deleteBookletRequestsCount).toBe(0);
    await expect(page.getByTestId('list-booklets')).toContainText('Estudiante Prueba Beta');
  });
});
