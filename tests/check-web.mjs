import {readdirSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join} from "node:path";
for (const folder of ["packages/web","packages/widget/renderer","tests"]) {
  for (const name of readdirSync(folder).filter(name=>/\.m?js$/.test(name))) {
    execFileSync(process.execPath,["--check",join(folder,name)],{stdio:"inherit"});
  }
}
console.log("Browser and test scripts parse OK");
