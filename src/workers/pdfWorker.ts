/**
 * PDF Worker Thread
 * Runs in a separate thread to generate PDFs without blocking the event loop.
 * Communicates via workerData (input) and parentPort.postMessage (output).
 */
import { workerData, parentPort, isMainThread } from 'worker_threads';
import PDFDocument from 'pdfkit';

if (isMainThread) {
  throw new Error('pdfWorker.ts must be run as a worker thread, not directly.');
}

interface PdfWorkerInput {
  userId: string;
  documentId: string;
  batchId: string;
  type: 'CERFA' | 'CONVENTION';
  templateData: Record<string, string>;
}

interface PdfWorkerOutput {
  success: boolean;
  buffer?: Buffer;
  error?: string;
  processingTimeMs: number;
}

async function generatePdf(input: PdfWorkerInput): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];

    // Reuse compiled template (cached in module scope for worker lifespan)
    const doc = new PDFDocument({
      size: 'A4',
      margin: 40,
      compress: true,
      bufferPages: false, // stream pages immediately to save memory
    });

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    // ── Header ──────────────────────────────────────────────────────────────
    doc
      .fillColor('#1a3a6b')
      .fontSize(18)
      .font('Helvetica-Bold')
      .text(
        input.type === 'CERFA'
          ? 'FORMULAIRE CERFA N°12800*05'
          : 'CONVENTION DE FORMATION PROFESSIONNELLE',
        { align: 'center' }
      )
      .moveDown(0.5);

    doc
      .moveTo(40, doc.y)
      .lineTo(555, doc.y)
      .strokeColor('#1a3a6b')
      .lineWidth(2)
      .stroke()
      .moveDown(1);

    // ── Document info ────────────────────────────────────────────────────────
    doc.fillColor('#333333').fontSize(9).font('Helvetica');

    const infoFields: [string, string][] = [
      ['N° de document', input.documentId],
      ['Batch ID', input.batchId],
      ['Généré le', new Date().toLocaleDateString('fr-FR', {
        year: 'numeric', month: 'long', day: 'numeric',
        hour: '2-digit', minute: '2-digit',
      })],
    ];

    infoFields.forEach(([label, value]) => {
      doc
        .font('Helvetica-Bold').text(label + ' : ', { continued: true })
        .font('Helvetica').text(value);
    });

    doc.moveDown(1.5);

    // ── Section 1: Identification ────────────────────────────────────────────
    drawSectionHeader(doc, 'SECTION 1 – IDENTIFICATION DES PARTIES');

    const fields1: [string, string][] = [
      ['Identifiant bénéficiaire', input.userId],
      ['Nom', input.templateData['nom'] ?? 'Non renseigné'],
      ['Prénom', input.templateData['prenom'] ?? 'Non renseigné'],
      ['Date de naissance', input.templateData['dateNaissance'] ?? '01/01/1990'],
      ['N° de sécurité sociale', input.templateData['nss'] ?? '1 90 01 75 XXX XXX XX'],
    ];
    drawFieldTable(doc, fields1);

    // ── Section 2: Formation ─────────────────────────────────────────────────
    drawSectionHeader(doc, 'SECTION 2 – OBJET DE LA FORMATION');

    const fields2: [string, string][] = [
      ['Intitulé de la formation', input.templateData['formation'] ?? 'Formation professionnelle'],
      ['Organisme de formation', input.templateData['organisme'] ?? 'OF Certifié Qualiopi'],
      ['Durée (heures)', input.templateData['dureeH'] ?? '35'],
      ['Date de début', input.templateData['dateDebut'] ?? '01/01/2025'],
      ['Date de fin', input.templateData['dateFin'] ?? '31/03/2025'],
      ['Coût total (€)', input.templateData['cout'] ?? '2 500,00'],
    ];
    drawFieldTable(doc, fields2);

    // ── Section 3: Financement ───────────────────────────────────────────────
    drawSectionHeader(doc, 'SECTION 3 – FINANCEMENT');

    const fields3: [string, string][] = [
      ['OPCO', input.templateData['opco'] ?? 'AKTO'],
      ['Prise en charge', input.templateData['priseEnCharge'] ?? '100%'],
      ['CPF mobilisé', input.templateData['cpf'] ?? 'Non'],
      ['Reste à charge employeur', input.templateData['rac'] ?? '0,00 €'],
    ];
    drawFieldTable(doc, fields3);

    // ── Section 4: Signatures ────────────────────────────────────────────────
    doc.moveDown(2);
    drawSectionHeader(doc, 'SECTION 4 – SIGNATURES');
    doc.moveDown(0.5);

    const signY = doc.y;
    doc.fontSize(9).font('Helvetica');

    // Left signature block
    doc
      .rect(40, signY, 230, 60)
      .strokeColor('#aaaaaa')
      .lineWidth(1)
      .stroke();
    doc
      .text('Signature du bénéficiaire', 50, signY + 5)
      .text('(Précédée de la mention « Lu et approuvé »)', 50, signY + 18, { width: 210, fontSize: 7 });

    // Right signature block
    doc
      .rect(325, signY, 230, 60)
      .strokeColor('#aaaaaa')
      .stroke();
    doc
      .text("Signature de l'organisme de formation", 335, signY + 5)
      .text('(Cachet + signature du représentant légal)', 335, signY + 18, { width: 210, fontSize: 7 });

    // ── Footer ───────────────────────────────────────────────────────────────
    const pageHeight = doc.page.height;
    doc
      .moveTo(40, pageHeight - 50)
      .lineTo(555, pageHeight - 50)
      .strokeColor('#dddddd')
      .stroke();

    doc
      .fillColor('#888888')
      .fontSize(7)
      .text(
        `Document généré automatiquement • ${input.type} • ID: ${input.documentId} • Ne pas modifier`,
        40,
        pageHeight - 40,
        { align: 'center', width: 515 }
      );

    doc.end();
  });
}

function drawSectionHeader(doc: PDFKit.PDFDocument, title: string): void {
  doc
    .fillColor('#ffffff')
    .rect(40, doc.y, 515, 18)
    .fill('#1a3a6b');
  doc
    .fillColor('#ffffff')
    .fontSize(9)
    .font('Helvetica-Bold')
    .text(title, 45, doc.y - 14)
    .moveDown(0.3);
}

function drawFieldTable(doc: PDFKit.PDFDocument, fields: [string, string][]): void {
  const startY = doc.y + 4;
  const col1W = 200;
  const col2W = 315;
  const rowH = 18;

  fields.forEach(([label, value], i) => {
    const y = startY + i * rowH;
    const bg = i % 2 === 0 ? '#f5f7fa' : '#ffffff';

    doc.rect(40, y, col1W, rowH).fillColor(bg).fill();
    doc.rect(40 + col1W, y, col2W, rowH).fillColor(bg).fill();
    doc.rect(40, y, col1W + col2W, rowH).strokeColor('#dddddd').lineWidth(0.5).stroke();

    doc
      .fillColor('#555555')
      .fontSize(8.5)
      .font('Helvetica-Bold')
      .text(label, 45, y + 5, { width: col1W - 10 });

    doc
      .fillColor('#222222')
      .font('Helvetica')
      .text(value, 40 + col1W + 5, y + 5, { width: col2W - 10 });
  });

  doc.y = startY + fields.length * rowH + 8;
}

// ── Main execution ───────────────────────────────────────────────────────────

const start = Date.now();

generatePdf(workerData as PdfWorkerInput)
  .then((buffer) => {
    const output: PdfWorkerOutput = {
      success: true,
      buffer,
      processingTimeMs: Date.now() - start,
    };
    parentPort!.postMessage(output, [buffer.buffer]);
  })
  .catch((err: Error) => {
    const output: PdfWorkerOutput = {
      success: false,
      error: err.message,
      processingTimeMs: Date.now() - start,
    };
    parentPort!.postMessage(output);
  });
