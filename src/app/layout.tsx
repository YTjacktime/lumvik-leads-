import type { Metadata } from "next";
import "./globals.css";
export const metadata: Metadata = { title: "LUMVIK LEADS — Lead management, made clear", description: "A calmer, smarter workspace for managing enquiries, customers and follow-ups." };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
