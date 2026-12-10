const headers = ["日時", "水槽", "種類", "タイトル", "メモ", "水温", "pH", "アンモニア", "亜硝酸", "硝酸塩", "生体の様子"];

export async function createRecordsExcel(rows: string[][]) {
  const { default: writeExcelFile } = await import("write-excel-file/browser");
  return writeExcelFile(
    [
      headers.map((value) => ({ value, fontWeight: "bold" })),
      ...rows.map((row) => row.map((value) => ({ value, type: String, wrap: true }))),
    ],
    {
      sheet: "水槽記録",
      columns: [18, 22, 14, 24, 48, 12, 10, 15, 13, 13, 20].map((width) => ({ width })),
      stickyRowsCount: 1,
    },
  ).toBlob();
}

export async function createRecordsWord(rows: string[][], date: string) {
  const { Document, HeadingLevel, Packer, PageOrientation, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = await import("docx");
  const createRow = (values: string[], header = false) => new TableRow({
    tableHeader: header,
    children: values.map((value) => new TableCell({
      children: value.split(/\r\n|\r|\n/).map((line) => new Paragraph({
        children: [new TextRun({ text: line, size: 20, bold: header })],
      })),
    })),
  });

  return Packer.toBlob(new Document({
    sections: [{
      properties: {
        page: {
          size: { orientation: PageOrientation.LANDSCAPE },
          margin: { top: 720, bottom: 720, left: 720, right: 720 },
        },
      },
      children: [
        new Paragraph({ text: "AQUMA 水槽記録", heading: HeadingLevel.HEADING_1 }),
        new Paragraph(`出力日：${date} ／ ${rows.length}件`),
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: [createRow(headers, true), ...rows.map((row) => createRow(row))],
        }),
      ],
    }],
  }));
}
