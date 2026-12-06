import type { Metadata } from "next";
import "./globals.css";

const siteUrl = "https://lumvik-leads.vercel.app";
const title = "Lumvik Leads | Simple CRM & Sales Pipeline for Small Businesses";
const description =
  "Manage leads, track your sales pipeline, organize follow-ups and collaborate with your team in one simple CRM. Lumvik Leads helps small businesses stay on top of every opportunity.";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: title, template: "%s | Lumvik Leads" },
  description,
  applicationName: "Lumvik Leads",
  category: "Business Software",
  keywords: [
    "Lumvik Leads", "lead management software", "CRM for small businesses",
    "sales pipeline management", "lead tracking", "customer follow-up software",
    "small business CRM", "sales team workspace", "lead management India",
  ],
  alternates: { canonical: "/" },
  openGraph: {
    type: "website", url: siteUrl, siteName: "Lumvik Leads",
    title, description, locale: "en_IN",
  },
  twitter: { card: "summary", title, description },
  robots: {
    index: true, follow: true,
    googleBot: {
      index: true, follow: true,
      "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1,
    },
  },
};

const structuredData = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Lumvik Leads",
  applicationCategory: "BusinessApplication",
  operatingSystem: "Web",
  url: siteUrl,
  description,
  featureList: [
    "Lead and contact management", "Visual sales pipeline",
    "Follow-up reminders", "Sales analytics",
    "Team workspace and invitations",
    "Gmail and WhatsApp Business integration support",
  ],
  publisher: { "@type": "Organization", name: "Lumvik", url: "https://lumvikportfolio.vercel.app/" },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-IN">
      <head>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
