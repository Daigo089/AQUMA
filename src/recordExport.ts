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
