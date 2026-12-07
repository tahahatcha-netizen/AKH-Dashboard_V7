const fs = require("node:fs/promises");
const path = require("node:path");
const { build } = require("esbuild");

const root = path.resolve(__dirname, "..");
const output = path.join(root, "dist");
const rootBridge = path.join(root, "bridge", "bundleLoader.js");
const visualStateController = path.join(root, "src", "viewer", "visualStateController.js");

async function buildSite() {
  await fs.rm(output, { recursive: true, force: true });
  await fs.mkdir(path.join(output, "bridge"), { recursive: true });
  await fs.mkdir(path.join(output, "src", "viewer"), { recursive: true });
  await fs.mkdir(path.dirname(rootBridge), { recursive: true });
  await build({
    entryPoints: [path.join(root, "src", "bridge", "bundleLoader.ts")],
    outfile: rootBridge,
    bundle: true,
    platform: "browser",
    format: "esm",
    target: "es2022",
    external: [
      "@speckle/objectloader2",
      "@speckle/viewer",
      "hyparquet",
      "hyparquet-compressors"
    ]
  });
  await fs.copyFile(rootBridge, path.join(output, "bridge", "bundleLoader.js"));
  await fs.copyFile(
    visualStateController,
    path.join(output, "src", "viewer", "visualStateController.js")
  );
  await fs.copyFile(path.join(root, "index.html"), path.join(output, "index.html"));
  await fs.copyFile(path.join(root, "akh-logo.png"), path.join(output, "akh-logo.png"));
  await fs.cp(path.join(root, "data"), path.join(output, "data"), { recursive: true });
}

buildSite().catch((error) => {
  console.error(`Site build failed: ${error.message}`);
  process.exitCode = 1;
});
