import * as fs from "node:fs";
import * as path from "node:path";

/** Writes `text` to `file`, creating the folders it is in. */
export const write = (file: string, text: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
