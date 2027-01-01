import esbuild from "esbuild";
import process from "process";

const prod = process.argv[2] === "production";

const mainOpts = {
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "codemirror", "@codemirror/commands", "@codemirror/language", "@codemirror/lint", "@codemirror/search", "@codemirror/state", "@codemirror/view", "@lezer/common", "@lezer/highlight", "@lezer/lr"],
  format: "cjs",
  target: "es2020",
  logLevel: "info",
  treeShaking: true,
  outfile: "main.js",
  minify: prod,
  sourcemap: prod ? false : "inline",
};

// 纯逻辑模块打包给 node 单测
await esbuild.build({
  entryPoints: ["test/entry.ts"],
  bundle: true,
  format: "cjs",
  target: "node20",
  platform: "node",
  outfile: "test/bundle.cjs",
});

if (prod) {
  await esbuild.build(mainOpts);
} else {
  const ctx = await esbuild.context(mainOpts);
  await ctx.watch();
  console.log("watching src ...");
}
