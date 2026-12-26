import type { Metadata } from "next";
// Served from this app: a stylesheet on fonts.googleapis.com blocked the first paint until Google answered.
import "@fontsource-variable/onest";
import "@fontsource-variable/jetbrains-mono";
import "./theme.css";
import "./reader.css";
import "./roadmaps.css";
import "./manager.css";
import "./design.css";
import "./workspace.css";
import "./learning.css";

export const metadata: Metadata = {
  title: "DevLibrary — личное пространство обучения",
  description: "Курсы, проекты, достижения и время обучения. Продолжай с того места, где остановился.",
  icons: {
    icon: "/favicon.svg",
    shortcut: "/favicon.svg",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{ __html: `try{var savedTheme=localStorage.getItem('devlibrary.theme.v1');document.documentElement.dataset.theme=savedTheme==='dark'||savedTheme==='light'?savedTheme:matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'}catch{}` }} /></head>
      <body className="antialiased">{children}</body>
    </html>
  );
}
