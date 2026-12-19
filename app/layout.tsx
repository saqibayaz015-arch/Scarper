import type { Metadata } from 'next';
import { Plus_Jakarta_Sans, DM_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const plusJakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-plus-jakarta',
  display: 'swap',
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-jetbrains-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'LinkScope — Website & Social Contact Scraper',
  description:
    'Extract phone numbers, email addresses, website links, and social media contact profiles from any public website.',
  openGraph: {
    title: 'LinkScope — Website & Social Contact Scraper',
    description:
      'Extract phone numbers, email addresses, website links, and social media contact profiles from any public website.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'LinkScope — Website & Social Contact Scraper',
    description:
      'Extract phone numbers, email addresses, website links, and social media contact profiles from any public website.',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html
      lang="en"
      className={`${plusJakarta.variable} ${dmSans.variable} ${jetbrainsMono.variable}`}
    >
      <body suppressHydrationWarning className="min-h-screen bg-[#f7f8fa] text-slate-900">
        {children}
      </body>
    </html>
  );
}
