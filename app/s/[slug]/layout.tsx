'use client';
import { use } from 'react';
import { ReportProvider } from '@/components/report-context';

export default function SubLayout({ children, params }: { children: React.ReactNode; params: Promise<{ slug: string }> }) {
  const { slug } = use(params);
  return <ReportProvider slug={slug}><div className="wrap">{children}</div></ReportProvider>;
}
