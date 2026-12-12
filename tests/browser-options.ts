export const browserOptions = process.env.V3D
  ? {
      executablePath: process.env.CHROMIUM_PATH,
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
  : {
      executablePath: process.env.CHROMIUM_PATH,
      args: ["--enable-unsafe-swiftshader"],
    };
