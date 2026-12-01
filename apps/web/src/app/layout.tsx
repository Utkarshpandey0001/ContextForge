import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Grounded RAG",
  description: "Private workspace document retrieval and grounded answers",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <nav className="nav">
            <strong>Grounded RAG</strong>
            <Link href="/dashboard">Dashboard</Link>
            <Link href="/documents">Documents</Link>
            <Link href="/chat">Chat</Link>
          </nav>
          {children}
        </div>
      </body>
    </html>
  );
}
