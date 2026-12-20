import type { Metadata } from "next";
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./globals.css";
import "./editorial.css";
import "./journal.css";
import "./writer-landing.css";
export const metadata: Metadata = {
  title: "CYWRITE — KSM Cyber Security UPNVJ",
  description:
    "Yuk, ikut berkarya bersama KSM Cyber Security UPNVJ. Mulai dari tulisanmu!",
  openGraph: { type: "website", locale: "id_ID", siteName: "CYWRITE", title: "CYWRITE — KSM Cyber Security UPNVJ", description: "Yuk, ikut berkarya bersama KSM Cyber Security UPNVJ. Mulai dari tulisanmu!" },
  twitter: { card: "summary", title: "CYWRITE — KSM Cyber Security UPNVJ", description: "Yuk, ikut berkarya bersama KSM Cyber Security UPNVJ. Mulai dari tulisanmu!" },
  robots: { index: false, follow: false },
  icons: {
    icon: [{ url: "/favicon-v2.png", type: "image/png" }],
    shortcut: "/favicon.ico",
  },
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="id" suppressHydrationWarning>
      <head><script dangerouslySetInnerHTML={{__html:`(function(){var theme=matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light';try{theme=localStorage.getItem('cw-theme')||theme}catch{}document.documentElement.dataset.theme=theme})()`}}/></head>
      <body>{children}</body>
    </html>
  );
}
