import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "電工クエスト｜第二種電気工事士 CBT学習",
  description: "50問CBT、丁寧な解説、弱点分析であと1問を取りにいく、自分専用の第二種電気工事士学習アプリ。",
  applicationName: "電工クエスト",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "電工クエスト",
  },
  formatDetection: { telephone: false },
  icons: {
    icon: "/icon.png",
    apple: "/apple-touch-icon.png",
  },
  openGraph: {
    title: "電工クエスト",
    description: "あと1問を、取りにいく。第二種電気工事士の自分専用CBT学習アプリ。",
    images: ["/og.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
  themeColor: "#121820",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ja">
      <body>{children}</body>
    </html>
  );
}
