import { expect, test } from '../fixtures/magnalia.fixture';
import { createMinimalPdfBuffer, createSolidPngBuffer } from '../support/binary-fixtures';

test.describe('Booklet local privacy gate, waiting for rubric, grading, and PDF preview', () => {
  test('prepares pages locally, enforces student and privacy confirmation, waits for rubric, and previews PDF report', async ({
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

    let downloads = 0;
    page.on('download', () => downloads++);
    await bookletReviewPage.previewPdfReport();
    expect(downloads).toBe(0);
  });

  test('limits uncertain detections to the editor and reuses the model for subsequent pages', async ({
    api,
    page,
    examWorkspacePage,
  }) => {
    const section = api.seedSection({
      elements: ['Funciones y límites'],
      roster: [['Estudiante Prueba Alfa', 'est.alfa@ucb.edu.bo']],
    });
    await examWorkspacePage.gotoSectionExams(section.id);
    await examWorkspacePage.registerExam({
      elementLabel: 'Funciones y límites',
      title: 'Control de privacidad',
      maximumScore: '21',
      statementBuffer: createMinimalPdfBuffer('Cálculo I'),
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
    const sheet = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 1600;
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 1200, 1600);
      ctx.fillStyle = 'black';
      ctx.font = 'bold 46px sans-serif';
      ctx.fillText('Persona Desconocida', 110, 145);
      ctx.fillText('1) f(x) = x + 1/x', 110, 360);
      return canvas.toDataURL().split(',')[1]!;
    });
    const requests: string[] = [];
    page.on('request', (request) => {
      if (request.url().includes('/local/vision/')) requests.push(request.url());
    });
    await examWorkspacePage.attachBookletImages(
      [1, 2].map((n) => ({
        name: 'hoja-' + n + '.png',
        mimeType: 'image/png',
        buffer: Buffer.from(sheet, 'base64'),
      })),
    );
    for (const n of [1, 2]) {
      const draft = page.getByTestId('draft-page-' + n);
      await expect(draft).toContainText('Lector local con detector');
      await expect(draft).toContainText('Sin zonas ocultas');
    }
    expect(requests.filter((url) => url.endsWith('detector-v6.onnx'))).toHaveLength(1);
    await expect(examWorkspacePage.privacyCheckbox).toBeDisabled();
    await page.getByRole('button', { name: 'Editar hoja 1' }).click();
    const editor = page.locator('app-page-review dialog');
    await expect(editor.locator('.suggestion').first()).toBeVisible();
    await expect(editor.locator('.mask')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(editor).toBeHidden();

    const reloadAndRead = async () => {
      requests.length = 0;
      await page.reload();
      await examWorkspacePage.attachBookletImages([
        { name: 'otra.png', mimeType: 'image/png', buffer: Buffer.from(sheet, 'base64') },
      ]);
      await expect(page.getByTestId('draft-page-1')).toContainText('Lector local con detector');
    };
    await reloadAndRead();
    expect(requests).toEqual([]);

    // A stale dictionary must not trigger a second download of either model.
    await page.evaluate(async () => {
      const cache = await caches.open('magnalia-vision-v1');
      await cache.put('/local/vision/latin-v5.json', new Response('[]'));
    });
    await reloadAndRead();
    expect(requests.map((url) => url.split('/').pop())).toEqual(['latin-v5.json']);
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
    await expect(page.getByText(/Composición/u).first()).toBeVisible();
    await page.getByRole('button', { name: 'Ejercicio 2', exact: true }).click();
    await expect(page.getByText(/Demostración/u).first()).toBeVisible();
    await expect(page.getByText(/Composición/u)).toHaveCount(0);
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);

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
    await expect(page.getByTestId('draft-page-1')).toContainText('Lector local por renglones');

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
    await page.getByRole('button', { name: 'Ejercicio 3c', exact: true }).click();
    await expect(page.locator('app-transcription-panel mtable')).toBeVisible();
    await page.getByRole('button', { name: 'Ejercicio 5', exact: true }).click();
    await expect(page.getByText(/①/u)).toBeVisible();
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);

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

  test('renders archived Round 3 matrices at 390px and desktop without overflow, preserves >600-char motivos, highlights rotated step regions, and revalidates edited steps selectively', async ({
    api,
    page,
    examWorkspacePage,
    bookletReviewPage,
  }) => {
    const seeded = api.seedLinearAlgebraReviewFixture();

    await page.setViewportSize({ width: 390, height: 844 });
    await examWorkspacePage.gotoExamDetail(seeded.sectionId, seeded.examId);
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);

    await page.goto(
      `/paralelos/${seeded.sectionId}/examenes/${seeded.examId}/cuadernillos/${seeded.bookletId}`,
    );
    await expect(page.getByText(seeded.controlMotivoClosing)).toBeVisible();
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);

    const firstItem = page.getByTestId('assessment-item').first();
    await expect(firstItem.getByText('Ver página original')).toHaveCount(0);
    const showSteps = firstItem.getByRole('button', { name: /Ver los pasos/ });
    await showSteps.click();
    const backToScore = page.getByRole('button', { name: /Volver a puntaje/ });
    await expect(backToScore).toBeInViewport({ ratio: 0.99 });
    await backToScore.click();
    await expect(showSteps).toBeFocused();

    await bookletReviewPage.transcriptionTab.click();
    await expect(page.getByText('No se pudo mostrar esta fórmula.')).toHaveCount(0);

    const layoutAt390 = await page.evaluate(() => {
      const firstLine = document.querySelector('.transcription-line')!;
      const expr = firstLine.querySelector('.expression')!;
      const editBtn = firstLine.querySelector('.edit-step')!;
      const exprRect = expr.getBoundingClientRect();
      const editRect = editBtn.getBoundingClientRect();
      const overlaps =
        exprRect.left < editRect.right &&
        exprRect.right > editRect.left &&
        exprRect.top < editRect.bottom &&
        exprRect.bottom > editRect.top;
      return {
        pageScrollWidth: document.documentElement.scrollWidth,
        overlaps,
      };
    });
    expect(layoutAt390.pageScrollWidth).toBeLessThanOrEqual(390);
    expect(layoutAt390.overlaps).toBe(false);

    await page.getByRole('button', { name: /Ver sección · Hoja 1 · 1a · Paso 2/u }).click();
    const viewer = page.getByTestId('viewer-photo');
    await expect(viewer).toBeVisible();
    const highlight = viewer.getByTestId('step-region-highlight');
    await expect(highlight).toBeVisible();
    await viewer.getByTestId('btn-rotate-sheet').click();
    await expect(highlight).toHaveAttribute('data-rotation', '90');
    await viewer.getByRole('button', { name: 'Ampliar' }).click();
    await viewer.getByTestId('close-photo').click();
    await expect(viewer).toBeHidden();

    // The marker must be visible inside the scrolling viewport, even below the fold.
    await page.getByRole('button', { name: /Ver sección · Hoja 1 · 1a · Paso 3/u }).click();
    await expect(highlight).toBeInViewport({ ratio: 0.95 });
    await viewer.getByRole('button', { name: 'Ampliar' }).click();
    await expect(viewer.getByRole('button', { name: 'Ajustar al ancho' })).toHaveText('150 %');
    await expect(highlight).toBeInViewport({ ratio: 0.8 });
    await viewer.getByTestId('close-photo').click();

    await page.setViewportSize({ width: 1280, height: 800 });
    const addExpressionButton = page.getByRole('button', { name: 'Editar 1a · Paso 2' });
    await expect(addExpressionButton).toHaveText('Añadir expresión');
    await addExpressionButton.click();
    const editor = page.locator('app-reading-editor dialog');
    await expect(editor).toBeVisible();
    await editor
      .locator('app-equation-editor textarea')
      .fill('\\left[\\begin{array}{cc|c}1&-2&3\\\\0&1&\\frac{1}{2}\\end{array}\\right]');
    await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(editor).toBeHidden();

    expect(api.lastReadingCorrectionPayload?.puntaje).toBeUndefined();
    expect(api.lastReadingCorrectionPayload?.lectura?.latex).toContain('\\begin{array}{cc|c}');
    await bookletReviewPage.expectReadyWithEstimate('10 de 10 puntos');
    await bookletReviewPage.transcriptionTab.click();
    await expect(page.getByTestId('step-original-reading')).toContainText(
      'Sin transcripción inicial (lectura dudosa)',
    );

    await page.getByTestId('tab-booklet-estimacion').click();
    await page.getByRole('button', { name: /Editar puntaje de .*1a/u }).click();
    await expect(editor).toBeVisible();
    await editor.locator('input[inputmode="decimal"]').fill('2,45');
    const comment = 'La eliminación es correcta. Falta justificar el último paso.';
    await editor.getByLabel('Comentario del docente (opcional)').fill(comment);
    await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(editor).toBeHidden();
    await bookletReviewPage.expectReadyWithEstimate('7,45 de 10 puntos');
    expect(api.lastReadingCorrectionPayload?.lectura).toBeUndefined();
    await page.getByTestId('tab-booklet-estimacion').click();
    await expect(firstItem).toContainText(comment);
    await expect(firstItem).toContainText('Corregido por docente');
    await expect(page.locator('aside app-score-summary')).toContainText('7,45 de 10 puntos');
    await expect(page.locator('aside #booklet-view-statement')).toBeVisible();
    await showSteps.click();
    await expect(page.locator('app-transcription-panel .exercise')).toHaveCount(1);
    await page.getByRole('button', { name: 'Editar 1a · Paso 2' }).click();
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: 'LaTeX' }).click();
    await editor
      .locator('app-equation-editor textarea')
      .fill('\\left[ \\begin{array}{cc|c} 1 & -2 & 3 \\\\ 0 & 1 & \\frac{1}{2} \\end{array} \\right]');
    await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
    await expect(editor).toBeHidden();
    expect(api.lastReadingCorrectionPayload?.puntaje).toBeUndefined();
    await bookletReviewPage.expectReadyWithEstimate('7,45 de 10 puntos');
  });

  test('filters the linked steps and accepts a tap just outside a math symbol', async ({
    api,
    page,
    bookletReviewPage,
  }, testInfo) => {
    const seeded = api.seedLinearAlgebraReviewFixture();
    await page.setViewportSize({ width: 360, height: 800 });
    await page.goto(
      `/paralelos/${seeded.sectionId}/examenes/${seeded.examId}/cuadernillos/${seeded.bookletId}`,
    );
    await page.getByRole('button', { name: /Ver los pasos · Ejercicio 1b/ }).click();
    const exercise = page.locator('app-transcription-panel .exercise');
    await expect(exercise).toHaveCount(1);
    await expect(exercise.locator('h3')).toHaveText('Ejercicio 1b');
    await expect(exercise.locator('.transcription-line')).toBeFocused();
    await page.getByRole('button', { name: 'Ejercicio 1a', exact: true }).click();
    await expect(exercise.locator('.transcription-line')).toHaveCount(3);
    await page.getByRole('button', { name: 'Ejercicio 1b', exact: true }).click();
    await expect(exercise.locator('.transcription-line')).toHaveCount(1);
    await exercise.getByRole('button', { name: /Ver sección/ }).click();
    await expect(page.getByTestId('step-region-status')).toContainText('Sin región delimitada');
    await expect(page.getByTestId('step-region-highlight')).toHaveCount(0);
    await page.getByTestId('close-photo').click();
    await exercise.getByRole('button', { name: /Editar 1b/ }).click();
    const editor = page.locator('app-equation-editor');
    const erase = editor.locator('.erase');
    await expect(erase).toBeVisible();
    await expect(erase).toBeDisabled();
    const seven = editor.locator('[data-fragment]').last();
    await expect(seven).toHaveText('7');
    const box = (await seven.boundingBox())!;
    const x = box.x + box.width + 8;
    const y = box.y + box.height / 2;
    if (testInfo.project.use.hasTouch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await expect(erase).toBeEnabled();
    await expect(editor.locator('strong')).toHaveText('Símbolo 7');
    await erase.click();
    await expect(editor.locator('textarea')).toHaveValue('y = ');
    await page.getByRole('button', { name: 'Cancelar', exact: true }).click();
    await expect(bookletReviewPage.transcriptionTab).toHaveAttribute('aria-selected', 'true');
    expect(api.lastReadingCorrectionPayload).toBeNull();
  });

  test('saves a linked expression and score together without losing earlier observations', async ({
    api,
    page,
    bookletReviewPage,
  }) => {
    const seeded = api.seedLinearAlgebraReviewFixture();
    await page.goto(
      `/paralelos/${seeded.sectionId}/examenes/${seeded.examId}/cuadernillos/${seeded.bookletId}`,
    );
    await bookletReviewPage.transcriptionTab.click();
    await page.getByRole('button', { name: 'Editar 1a · Paso 2' }).click();
    const editor = page.locator('app-reading-editor dialog');
    await editor.locator('app-equation-editor textarea').fill('x=5');
    await editor.locator('input[inputmode="decimal"]').fill('1,75');
    const response = page.waitForResponse((res) =>
      res.url().endsWith('/correcciones') && res.request().method() === 'POST',
    );
    await editor.getByRole('button', { name: 'Guardar', exact: true }).click();
    expect(await (await response).json()).toMatchObject({ estado: 'COMPARANDO' });
    expect(api.lastReadingCorrectionPayload).toMatchObject({
      lectura: { latex: 'x=5' },
      puntaje: { puntos: 1.75 },
    });
    await bookletReviewPage.expectReadyWithEstimate('6,75 de 10 puntos');
    await page.reload();
    await bookletReviewPage.expectReadyWithEstimate('6,75 de 10 puntos');
    await expect(page.getByText(seeded.controlMotivoClosing)).toBeVisible();
    await bookletReviewPage.observationsTab.click();
    await expect(page.locator('.observation__finding')).toHaveCount(1);
    await expect(page.locator('.observation__finding')).toContainText('primer coeficiente');
  });
});

test('keeps the exercise index visible and isolates the selected statement, steps and score details', async ({
  api,
  page,
  examWorkspacePage,
  bookletReviewPage,
}) => {
  const { sectionId, examId, bookletId } = api.seedLinearAlgebraReviewFixture();
  await examWorkspacePage.gotoSectionExams(sectionId);
  await expect(page.getByTestId('panel-list-exams')).toContainText('Parcial Álgebra Lineal');
  await page.getByRole('button', { name: /Nuevo enunciado/ }).click();
  await expect(page.locator('#new-statement')).toBeFocused();

  const viewport = page.viewportSize()!;
  const selectSecondExercise = async () => {
    const filter = page.locator('app-exercise-filter:visible');
    await expect(filter).toBeVisible();
    await page.setViewportSize({ width: viewport.width, height: 390 });
    await filter.evaluate((el) => window.scrollBy(0, el.getBoundingClientRect().top + 10));
    await expect.poll(() => filter.evaluate((el) =>
      Math.abs(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).top))
    )).toBeLessThan(2);
    const second = filter.getByRole('button', { name: 'Ejercicio 1b' });
    await second.click();
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    await page.setViewportSize(viewport);
  };

  await examWorkspacePage.gotoExamDetail(sectionId, examId);
  const reference = page.getByTestId('block-reference');
  await expect(reference.locator('.statement')).toContainText('Resuelve el sistema');
  await expect(reference.locator('.maximum')).toContainText('5 puntos');
  await expect(page.getByTestId('weight-total')).toContainText('10 de 10 puntos');
  await selectSecondExercise();
  await expect(reference.locator('article.exercise')).toHaveCount(1);
  await expect(reference.locator('.statement')).toContainText('Determina el valor');
  await expect(reference.locator('.expected')).toBeVisible();

  await page.goto(`/paralelos/${sectionId}/examenes/${examId}/cuadernillos/${bookletId}`);
  await expect(bookletReviewPage.transcriptionTab).toBeVisible();
  const pages = page.getByTestId('tab-booklet-paginas');
  if (await pages.isVisible()) await pages.click();
  const summary = page.locator('app-score-summary');
  await expect(summary.locator('.ring')).toHaveText('50%');
  await expect(summary).toContainText('Subtotal · Corrección pendiente');
  await expect(summary.locator('ul')).toBeHidden();
  await summary.getByText('Ver detalle de puntaje').click();
  await expect(summary.locator('li')).toHaveCount(2);
  await expect(summary.locator('ul')).toBeVisible();
  await bookletReviewPage.transcriptionTab.click();
  await selectSecondExercise();
  const exercise = page.locator('app-transcription-panel .exercise');
  await expect(exercise).toHaveCount(1);
  await expect(exercise.locator('h3')).toHaveText('Ejercicio 1b');
  await expect(exercise.locator('.transcription-line')).toHaveCount(1);
});
