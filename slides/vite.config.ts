import { defineConfig } from "vite";

// base "./" để bản build mở được ở bất kỳ thư mục nào trên máy chủ tĩnh.
export default defineConfig({
  base: "./",
  server: { port: 5180, fs: { allow: [".."] } },
  preview: { port: 4180 },
  build: { target: "es2022", assetsInlineLimit: 2048, chunkSizeWarningLimit: 1200 },
});
