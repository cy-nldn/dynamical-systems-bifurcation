import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Logistic Map — 3D Bifurcation",
  description: "Interactive 3D bifurcation diagram for the logistic map x → r·x·(1−x)",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <div className="scanlines" />
        <div className="grain" />
        {children}
      </body>
    </html>
  );
}
