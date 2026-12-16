// Compile on the Windows build machine only. The restaurant PC runs the packaged binary.
if (process.platform === "win32") {
  const { execFileSync } = require("node:child_process");
  const { mkdirSync } = require("node:fs");
  const { join } = require("node:path");
  const compiler = join(process.env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  mkdirSync("build", { recursive: true });
  execFileSync(compiler, [
    "/nologo", "/target:winexe", "/platform:x64", "/optimize+", "/out:" + join("build", "HubUpdate.exe"),
    "/reference:System.Web.Extensions.dll", "/reference:System.Windows.Forms.dll", join("resources", "HubUpdate.cs")
  ], { stdio: "inherit" });
}
