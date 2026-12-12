import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { defineConfig, transformWithOxc } from "vite";

function buildLabel() {
  const deployed = process.env.VERCEL_GIT_COMMIT_SHA;
  if (deployed && /^[a-f0-9]{7,64}$/i.test(deployed))
    return `Commit ${deployed.slice(0, 7)}`;

  try {
    const head = execFileSync("git", ["rev-parse", "--verify", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return `Commit ${head.slice(0, 7)}`;
  } catch {
    return "Local build";
  }
}

export default defineConfig({
  define: { "import.meta.env.VITE_BUILD_LABEL": JSON.stringify(buildLabel()) },
  plugins: [
    {
      name: "wildlands-offline",
      apply: "build",
      enforce: "post",
      async generateBundle(_, bundle) {
        const index = bundle["index.html"];
        if (index?.type !== "asset") this.error("Missing game HTML");
        const file = "worker/sw.ts";
        const { code } = await transformWithOxc(
          readFileSync(file, "utf8"),
          file,
        );
        const assets = Object.keys(bundle)
          .filter((name) => name.startsWith("assets/"))
          .sort()
          .map((name) => "/" + name);
        const shell = ["/"];
        const hash = createHash("sha256")
          .update(code)
          .update(index.source)
          .update(JSON.stringify(assets));
        for (const name of readdirSync("public").sort()) {
          shell.push("/" + name);
          hash.update(name).update(readFileSync("public/" + name));
        }
        const version = hash.digest("hex").slice(0, 16);
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source:
            "const build = " +
            JSON.stringify({ version, assets, shell }) +
            ";\n" +
            code,
        });
      },
    },
  ],
});
