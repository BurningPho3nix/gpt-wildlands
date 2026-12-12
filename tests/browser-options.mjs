export const browserOptions = process.env.V3D
  ? {
      channel: "chromium",
      args: [
        "--enable-gpu",
        "--enable-gpu-compositing",
        "--enable-native-gpu-memory-buffers",
        "--use-gl=angle",
        "--use-angle=gles",
        "--ignore-gpu-blocklist",
        "--ozone-platform=x11",
      ],
    }
  : { args: ["--enable-unsafe-swiftshader"] };
