import './globals.css';
import type { Metadata } from 'next';
import { TopBar } from '@/components/top-bar';

export const metadata: Metadata = { title: 'Score Calculator' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="dark">
      <body><TopBar />{children}</body>
    </html>
  );
}
