import { readFileSync } from 'node:fs';
import path from 'node:path';

/** 測試用：把 __fixtures__ 裡的 Excel 範例檔讀成 File。 */
export function fixtureFile(name: string): File {
  const buffer = readFileSync(path.join(__dirname, name));
  return new File([buffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}
