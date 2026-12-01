import ExcelJS from 'exceljs';

const paymentLabels = {
  pendiente: 'Pendiente', cobrada: 'Cobrado', anulada: 'Anulado', historica: 'Histórico',
  reembolso_pendiente: 'Reembolso pendiente', reembolsada: 'Reembolsado',
};

export async function historyExcel({ from, to, rows, summary }) {
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Historial');
  sheet.columns = [
    { width: 23 }, { width: 18 }, { width: 32 }, { width: 20 },
    { width: 23 }, { width: 18 }, { width: 18 }, { width: 18 },
  ];
  sheet.addRow(['PARADISE RESORT · Historial de operaciones']);
  sheet.addRow(['Fecha de entrada o actividad', from, to]);
  sheet.addRow(['Reservas', summary.count, 'Cobrado (Bs)', summary.received]);
  sheet.addRow(['Por cobrar (Bs)', summary.pending, 'Reembolsado (Bs)', summary.refunded]);
  sheet.addRow(['Por reembolsar (Bs)', summary.pendingRefund, 'Neto registrado (Bs)', summary.received - summary.refunded]);
  sheet.addRow(['El neto no incluye gastos. Los pagos históricos no se cuentan como cobros verificados.']);
  sheet.addRow([]);
  sheet.addRow(['Código', 'Fecha', 'Alojamiento o actividad', 'Estado de reserva', 'Estado de pago', 'Método', 'Cuenta', 'Importe (Bs)']);
  for (const row of rows) {
    sheet.addRow([row.code, row.day, row.item, row.booking_status, paymentLabels[row.status], row.method, row.user_id, row.amount]);
  }
  sheet.getRow(1).font = { bold: true, size: 15 };
  sheet.getRow(8).font = { bold: true, color: { argb: 'FFFFFFFF' } };
  sheet.getRow(8).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF12372E' } };
  sheet.views = [{ state: 'frozen', ySplit: 8 }];
  sheet.autoFilter = { from: 'A8', to: 'H8' };
  return workbook.xlsx.writeBuffer();
}
