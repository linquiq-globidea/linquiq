import type { NextConfig } from "next";
import { ChildProcess } from "node:child_process";

const clerkFrame = "https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com";
const originalKill = ChildProcess.prototype.kill;

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "no-referrer" },
  { key: "X-Frame-Options", value: "SAMEORIGIN" },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: https://*.clerk.accounts.dev https://*.clerk.com https://challenges.cloudflare.com https://cdn.jsdelivr.net",
      "connect-src 'self' https://*.clerk.accounts.dev https://*.clerk.com https://api.clerk.com https://*.amazonaws.com https://*.vercel.app wss://*.clerk.accounts.dev https://huggingface.co https://*.huggingface.co https://*.hf.co https://cdn.jsdelivr.net https://*.client.protect.clerk.com",
      "img-src 'self' data: blob: https:",
      "media-src 'self' blob:",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' data: https://fonts.gstatic.com",
      `frame-src 'self' ${clerkFrame}`,
      "frame-ancestors 'self'",
      "base-uri 'self'",
      // Clerk Account Portal / email OTP may POST then redirect cross-origin;
      // Chrome enforces form-action on those redirects — allow Clerk hosts.
      "form-action 'self' https://*.clerk.accounts.dev https://*.clerk.com",
      "worker-src 'self' blob:",
    ].join("; "),
  },
];

ChildProcess.prototype.kill = function (signal?: NodeJS.Signals | number): boolean {
  const onError = (err: NodeJS.ErrnoException) => {
    if (err?.code === "EACCES" || err?.code === "EPERM") {
      if (this.connected) this.disconnect();
      this.unref();
      return;
    }
    throw err;
  };

  this.once("error", onError);
  try {
    return originalKill.call(this, signal);
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === "EACCES") {
      if (this.connected) this.disconnect();
      this.unref();
      return true;
    }
    throw err;
  } finally {
    this.removeListener("error", onError);
  }
};

const onnxIncludes = [
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/package.json",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/dist/**/*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/onnxruntime_binding.node",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime.so*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime_providers_shared.so",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-common/**/*",
  "./node_modules/onnxruntime-node/package.json",
  "./node_modules/onnxruntime-node/dist/**/*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/onnxruntime_binding.node",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime.so*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/libonnxruntime_providers_shared.so",
  "./node_modules/onnxruntime-common/**/*",
];

const onnxExcludes = [
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/*cuda*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/x64/*tensorrt*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/darwin/**/*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/win32/**/*",
  "./node_modules/@huggingface/transformers/node_modules/onnxruntime-node/bin/napi-v*/linux/arm64/**/*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/*cuda*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/x64/*tensorrt*",
  "./node_modules/onnxruntime-node/bin/napi-v*/darwin/**/*",
  "./node_modules/onnxruntime-node/bin/napi-v*/win32/**/*",
  "./node_modules/onnxruntime-node/bin/napi-v*/linux/arm64/**/*",
  "./node_modules/@huggingface/transformers/.cache/**/*",
];

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "arangojs",
    "undici",
    "@huggingface/transformers",
    "onnxruntime-node",
    "onnxruntime-common",
  ],
  outputFileTracingIncludes: {
    "/api/files/verify": onnxIncludes,
    "/api/files/ask": onnxIncludes,
    "/api/files/search": onnxIncludes,
    "/api/files/\\[file_id\\]": onnxIncludes,
  },
  outputFileTracingExcludes: {
    "/*": onnxExcludes,
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders,
      },
    ];
  },
  experimental: {
    webpackBuildWorker: false,
  },
};

export default nextConfig;