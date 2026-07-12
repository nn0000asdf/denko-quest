import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "電工クエスト",
    short_name: "電工クエスト",
    description: "第二種電気工事士の50問CBT・弱点分析・個別復習アプリ",
    start_url: "/",
    display: "standalone",
    background_color: "#121820",
    theme_color: "#ff6b21",
    lang: "ja",
    icons: [
      { src: "/icon.png", sizes: "512x512", type: "image/png" },
      { src: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
